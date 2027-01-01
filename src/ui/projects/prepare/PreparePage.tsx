/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A floor plan sheet the tool cannot read as it is, made ready by a person.
 *
 * A drawing printed through another program has its lines but in other pens:
 * the tool groups them by style and shape and says what each group most
 * likely is, and the person corrects it, a group at a time or line by line,
 * with what the tool reads each as shown in colour. A scan has only its
 * picture: its text is read first, on this computer, for the scale and the
 * rooms' labels it suggests; the person sets the scale, by that or by a
 * dimension they know, the tool finds the walls, and the person corrects them
 * with a brush and marks the doors, windows and rooms. Either way, a trial
 * traces the rooms to show whether they close, before the page is used.
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Brush,
  Check,
  DoorOpen,
  Eraser,
  Hand,
  Loader2,
  MousePointer2,
  PanelTop,
  Ruler,
  ScanText,
  Square,
  SquareDashed,
  Tag,
  Wand2,
  X,
} from 'lucide-react';
import {
  FixtureType,
  LineGroup,
  LineRole,
  Marks,
  PageReading,
  Prepared,
  PreparedPage,
  Pt,
  ReaderId,
  ReaderInfo,
  ScanChoices,
  TrialResult,
  VectorChoices,
} from '../../../types/planDocuments';
import {PageCanvas} from './PageCanvas';
import {emptyMarks, FIXTURE_NAMES, MarkForm, MarksList, MarksOverlay, Selection, Tool, useMarking} from './marks';
import {planDocumentsBridge, planPictureUrl} from '../../../app/planDocumentsBridge';
import {crossOriginFor} from '../../crossOriginFor';

interface Props {
  documentId: string;
  documentName: string;
  page: number;
  prepared: Prepared;
  /** Where it was left, if it was prepared before. */
  earlier?: PreparedPage | null;
  onDone: (page: PreparedPage) => void;
  onCancel: () => void;
}

const ROLE_LABELS: Record<LineRole, string> = {
  wall: 'Wall outline',
  frame: 'Window or door frame',
  door: 'Door swing',
  dimension: 'Dimension line',
  tick: 'Dimension tick',
  concrete: 'Concrete fill',
  white: 'White fill (fittings, terrace floor)',
  other: 'Something else',
};
const ROLE_COLOURS: Record<LineRole, string> = {
  wall: '#dc2626',
  frame: '#2563eb',
  door: '#c026d3',
  dimension: '#16a34a',
  tick: '#15803d',
  concrete: '#78716c',
  white: '#0891b2',
  other: '#94a3b8',
};
const SHAPE_LABELS: Record<LineGroup['shape'], string> = {
  line: 'straight lines',
  curve: 'curves',
  rect: 'rectangles',
  mixed: 'mixed paths',
  tick: 'short heavy strokes',
  dimline: 'lines through dimension ticks',
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const m2 = (value: number | null | undefined) => (typeof value === 'number' ? `${value.toFixed(2).replace('.', ',')} m²` : '—');

/** A flat code to start from: one in the document's name, as "KX5B512" has B512, or A01. */
function flatFromName(name: string): string {
  const found = name.match(/[A-Z]\d{3}/g);
  return found ? found[found.length - 1] : 'A01';
}

const cm = (mPerPx: number) => (mPerPx * 100).toFixed(2).replace('.', ',');

/** Where a scale read off a scan comes from, and how far to trust it. */
function scaleWhy(s: PageReading['scale']): string {
  const paper = s.paper ? `the title block's 1:${s.paper.scale}, on a page scanned at ${s.paper.dpi} dpi` : '';
  const pairs = s.dimensions?.mPerPx ? `${s.dimensions.agreeing} pairs of dimension figures` : '';
  const check = 'Check it by measuring a dimension.';
  switch (s.how) {
    case 'agree':
      return `From ${paper}; ${pairs} agree with it.`;
    case 'paper':
      return `From ${paper}. ${check}`;
    case 'dimensions':
      return `From ${pairs}, which agree with each other. ${check}`;
    case 'disagree':
      return `From ${pairs}, which agree with each other. ${paper.charAt(0).toUpperCase()}${paper.slice(1)} gives ${cm(s.paper!.mPerPx)} cm instead: perhaps it was not printed or scanned at 100%. ${check}`;
    default:
      return '';
  }
}

/** Whether a point is inside a polygon, by the crossings of a ray from it. */
function inside(p: Pt, polygon: Pt[]): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

function groupLabel(g: LineGroup): string {
  const colour = g.fill && g.type !== 's' ? `fill ${g.fill}` : g.stroke ?? 'no stroke';
  return `${colour} · ${g.type === 'f' ? 'fill' : `${g.width.toFixed(2).replace('.', ',')} pt`} · ${SHAPE_LABELS[g.shape]}`;
}

export const PreparePage: React.FC<Props> = ({documentId, documentName, page, prepared, earlier, onDone, onCancel}) => {
  const bridge = planDocumentsBridge();
  const isVector = prepared.kind === 'vector';
  const vector = isVector ? (prepared) : null;
  const scan = !isVector ? (prepared) : null;
  const pxPerPt = vector?.image.pxPerPt ?? 1;
  const imageWidth = vector ? Math.round(vector.page.width * pxPerPt) : scan!.image.width;
  const imageHeight = vector ? Math.round(vector.page.height * pxPerPt) : scan!.image.height;

  const earlierChoices = earlier?.prepId === prepared.prepId ? earlier.choices : null;
  // Marks are kept in the picture's pixels; a drawing's go to the tool in its points.
  const toPx = (p: Pt): Pt => [p[0] * pxPerPt, p[1] * pxPerPt];
  const [marks, setMarksRaw] = useState<Marks>(() => {
    if (!earlierChoices) return emptyMarks();
    const m = earlierChoices as Marks;
    if (!isVector) return {doors: m.doors, windows: m.windows, rooms: m.rooms, terraces: m.terraces, fixtures: m.fixtures};
    return {
      doors: m.doors.map((d) => ({...d, hinge: toPx(d.hinge), jamb: toPx(d.jamb)})),
      windows: m.windows.map((w) => ({...w, a: toPx(w.a), b: toPx(w.b)})),
      rooms: m.rooms.map((r) => ({...r, at: toPx(r.at)})),
      terraces: m.terraces.map((t) => ({...t, points: t.points.map(toPx), at: t.at ? toPx(t.at) : undefined})),
      fixtures: m.fixtures.map((f) => ({...f, a: toPx(f.a), b: toPx(f.b)})),
    };
  });
  const [dirty, setDirty] = useState(!earlier);
  const setMarks = (update: (marks: Marks) => Marks) => {
    setMarksRaw(update);
    setDirty(true);
  };
  const [selected, select] = useState<Selection>(null);
  const [tool, setTool] = useState<Tool>(isVector ? 'select' : 'measure');
  const [fixtureType, setFixtureType] = useState<FixtureType>('bathtub');
  const shortCodes = vector?.labels.short.map((l) => l.code) ?? [];
  const sheetFlats = Object.keys(vector?.labels.flats ?? {});
  const [flat, setFlatRaw] = useState(earlier?.flat ?? (sheetFlats.length === 1 ? sheetFlats[0] : flatFromName(documentName)));
  // Once typed, or chosen before, the flat is the person's: a reading no longer sets it.
  const flatTouched = useRef(Boolean(earlier));
  const setFlat = (value: string) => {
    setFlatRaw(value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20));
    flatTouched.current = true;
    setDirty(true);
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trial, setTrial] = useState<TrialResult | null>(earlier && earlier.prepId === prepared.prepId ? {flat: earlier.flat, rooms: earlier.rooms, doors: 0, pictures: {}} : null);
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const zoomRef = useRef(1);

  // ---- a drawing: what its lines are -------------------------------------------
  const [roles, setRolesRaw] = useState<Record<string, LineRole>>(() => (earlierChoices as VectorChoices | null)?.roles ?? Object.fromEntries((vector?.groups ?? []).map((g) => [g.key, g.role])));
  const [overrides, setOverridesRaw] = useState<Record<string, LineRole>>((earlierChoices as VectorChoices | null)?.overrides ?? {});
  const [scale, setScaleRaw] = useState<number>((earlierChoices as VectorChoices | null)?.scale ?? vector?.scale ?? 50);
  const [hoverGroup, setHoverGroup] = useState<string | null>(null);
  const [pickedPath, setPickedPath] = useState<number | null>(null);
  const [showRoles, setShowRoles] = useState(true);
  const setRole = (key: string, role: LineRole) => {
    setRolesRaw((r) => ({...r, [key]: role}));
    setDirty(true);
  };
  const setOverride = (path: number, role: LineRole | null) => {
    setOverridesRaw((o) => {
      const next = {...o};
      if (role) next[path] = role;
      else delete next[path];
      return next;
    });
    setDirty(true);
  };
  const roleOf = (path: number): LineRole => overrides[path] ?? roles[vector!.pathOf[path]] ?? 'other';
  // Every line in the colour of what it is taken as, one path per role.
  const roleDrawing = useMemo(() => {
    if (!vector) return {} as Record<LineRole, string>;
    const parts: Partial<Record<LineRole, string[]>> = {};
    for (const [path, x1, y1, x2, y2] of vector.segments) {
      const role = overrides[path] ?? roles[vector.pathOf[path]] ?? 'other';
      if (role === 'other') continue;
      (parts[role] ??= []).push(`M${(x1 * pxPerPt).toFixed(1)} ${(y1 * pxPerPt).toFixed(1)}L${(x2 * pxPerPt).toFixed(1)} ${(y2 * pxPerPt).toFixed(1)}`);
    }
    return Object.fromEntries(Object.entries(parts).map(([role, d]) => [role, d.join('')])) as Record<LineRole, string>;
  }, [vector, roles, overrides, pxPerPt]);
  const pathDrawing = (test: (path: number) => boolean) =>
    vector!.segments
      .filter(([path]) => test(path))
      .map(([, x1, y1, x2, y2]) => `M${(x1 * pxPerPt).toFixed(1)} ${(y1 * pxPerPt).toFixed(1)}L${(x2 * pxPerPt).toFixed(1)} ${(y2 * pxPerPt).toFixed(1)}`)
      .join('');
  const pickLine = (p: Pt) => {
    if (!vector) return;
    const reach = 8 / zoomRef.current;
    let best: [number, number] | null = null;
    for (const [path, x1, y1, x2, y2] of vector.segments) {
      const ax = x1 * pxPerPt, ay = y1 * pxPerPt, bx = x2 * pxPerPt, by = y2 * pxPerPt;
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / l2));
      const d = Math.hypot(p[0] - (ax + t * (bx - ax)), p[1] - (ay + t * (by - ay)));
      if (d <= reach && (!best || d < best[1])) best = [path, d];
    }
    setPickedPath(best ? best[0] : null);
  };

  // ---- a scan: its scale and its walls -------------------------------------------
  const scanChoices = earlierChoices as ScanChoices | null;
  const [mPerPx, setMPerPx] = useState<number | null>(scanChoices?.mPerPx ?? null);
  const [measure, setMeasure] = useState<[Pt, Pt] | null>(null);
  const [measureText, setMeasureText] = useState('');
  const mask = useRef<HTMLCanvasElement>(null);
  const [wallsShown, setWallsShown] = useState(true);
  const [hasWalls, setHasWalls] = useState(false);
  const [brushCm, setBrushCm] = useState(12);
  const painting = useRef<Pt | null>(null);
  const maskEdited = useRef(false);

  const loadMask = async (url: string) => {
    const picture = new Image();
    // Read back below (getImageData): from another origin (the hosted page and the local service) it needs CORS, or the canvas is tainted. Set before src; never assigned undefined, which would make it 'undefined', read as anonymous.
    const crossOrigin = crossOriginFor(url);
    if (crossOrigin) picture.crossOrigin = crossOrigin;
    picture.src = url;
    await picture.decode();
    const canvas = mask.current!;
    const ctx = canvas.getContext('2d')!;
    const read = document.createElement('canvas');
    read.width = canvas.width;
    read.height = canvas.height;
    const rctx = read.getContext('2d')!;
    rctx.drawImage(picture, 0, 0);
    const pixels = rctx.getImageData(0, 0, read.width, read.height);
    const data = pixels.data;
    // Walls in red where the picture is light, or where its alpha is: the tool's mask, or one painted here.
    const painted = data.length > 3 && Array.prototype.some.call(data.subarray(0, Math.min(data.length, 4000)), (v: number, i: number) => i % 4 === 3 && v < 255);
    for (let i = 0; i < data.length; i += 4) {
      const on = painted ? data[i + 3] > 127 : data[i] > 127;
      data[i] = 220;
      data[i + 1] = 38;
      data[i + 2] = 38;
      data[i + 3] = on ? 255 : 0;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(pixels, 0, 0);
    setHasWalls(true);
  };
  useEffect(() => {
    if (scan && scanChoices?.walls === 'walls-edited.png') void loadMask(`${planPictureUrl(prepared.prepId, 'walls-edited.png')}?v=${Date.now()}`);
    else if (scan && scanChoices) void loadMask(`${planPictureUrl(prepared.prepId, 'walls.png')}?v=${Date.now()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const findWalls = async () => {
    if (!bridge || !mPerPx) return;
    setError(null);
    setBusy('walls');
    try {
      const {wallsUrl} = await bridge.findWalls(prepared.prepId, mPerPx);
      await loadMask(wallsUrl);
      maskEdited.current = false;
      setDirty(true);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(null);
    }
  };

  const paintTo = (p: Pt) => {
    const canvas = mask.current;
    if (!canvas || !mPerPx) return;
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = 'rgb(220, 38, 38)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, brushCm / 100 / mPerPx);
    const from = painting.current ?? p;
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(p[0] + 0.01, p[1]);
    ctx.stroke();
    painting.current = p;
    maskEdited.current = true;
    setHasWalls(true);
    setDirty(true);
  };

  // ---- a scan: its text, read for what it suggests --------------------------------
  const [readers, setReaders] = useState<ReaderInfo[]>([{id: 'local', label: 'On this computer (RapidOCR)', available: true}]);
  const [reader, setReader] = useState<ReaderId>('local');
  const [reading, setReading] = useState<PageReading | null>(null);
  const [readState, setReadState] = useState<'idle' | 'reading' | 'failed'>('idle');
  const [readError, setReadError] = useState<string | null>(null);
  const [showReadings, setShowReadings] = useState(false);
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());

  /** Who is reading now, for what is said while waiting. */
  const [readingBy, setReadingBy] = useState<ReaderId>('local');

  const readScan = async (by: ReaderId) => {
    if (!bridge?.read) return;
    setReadingBy(by);
    setReadState('reading');
    setReadError(null);
    try {
      const result = await bridge.read(prepared.prepId, by);
      setReading(result);
      setReadState('idle');
      if (result.flat && !flatTouched.current) setFlatRaw(result.flat);
    } catch (failure) {
      setReadError(message(failure));
      setReadState('failed');
    }
  };
  // Read as the page opens, on this computer: the main process reads a page once.
  useEffect(() => {
    if (!scan || !bridge?.read) return;
    bridge.readers?.().then(setReaders, () => {});
    void readScan('local');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const readRooms = reading?.rooms.filter((r) => !r.terrace) ?? [];
  const readTerraces = reading?.rooms.filter((r) => r.terrace) ?? [];
  const markedCodes = new Set(marks.rooms.map((r) => r.code));
  const roomsToAdd = readRooms.filter((r) => !markedCodes.has(r.code) && !leftOut.has(r.code));
  const addReadRooms = () =>
    setMarks((m) => ({...m, rooms: [...m.rooms, ...roomsToAdd.map((r) => ({at: r.at, code: r.code, name: r.name, finish: r.finish, area: r.area}))]}));
  // A terrace clicked round takes the label read inside it.
  const labelInside = (points: Pt[]) => {
    const label = readTerraces.find((r) => inside(r.at, points));
    return label ? {at: label.at, code: label.code, name: label.name, finish: label.finish, area: label.area} : null;
  };
  const suggestedScale = reading?.scale.mPerPx ?? null;

  const onMeasured = (a: Pt, b: Pt) => {
    setMeasure([a, b]);
    setMeasureText('');
    setTimeout(() => document.getElementById('measure-length')?.focus(), 0);
  };
  const applyMeasure = () => {
    const metres = Number(measureText.replace(',', '.'));
    if (!measure || !(metres > 0)) return;
    const pixels = Math.hypot(measure[1][0] - measure[0][0], measure[1][1] - measure[0][1]);
    if (pixels < 10) return;
    setMPerPx(metres / pixels);
    setDirty(true);
  };

  // ---- marking -------------------------------------------------------------------
  const marking = useMarking({
    tool,
    setMarks,
    select,
    zoom: () => zoomRef.current,
    fixtureType,
    roomCodesTaken: shortCodes,
    onMeasured,
    labelInside: scan ? labelInside : undefined,
  });
  const metresPerPixel = isVector ? (25.4 / 72 / 1000) * scale / pxPerPt : mPerPx;

  const choices = (): VectorChoices | ScanChoices => {
    if (vector) {
      const pt = (p: Pt): Pt => [p[0] / pxPerPt, p[1] / pxPerPt];
      return {
        flat,
        scale,
        roles,
        overrides,
        doors: marks.doors.map((d) => ({...d, hinge: pt(d.hinge), jamb: pt(d.jamb)})),
        windows: marks.windows.map((w) => ({...w, a: pt(w.a), b: pt(w.b)})),
        rooms: marks.rooms.map((r) => ({...r, at: pt(r.at)})),
        terraces: marks.terraces.map((t) => ({...t, points: t.points.map(pt), at: t.at ? pt(t.at) : undefined})),
        fixtures: marks.fixtures.map((f) => ({...f, a: pt(f.a), b: pt(f.b)})),
      };
    }
    return {
      flat,
      mPerPx: mPerPx ?? 0,
      ...(maskEdited.current ? {wallsImage: mask.current!.toDataURL('image/png')} : {walls: scanChoices?.walls && !maskEdited.current ? scanChoices.walls : 'walls.png'}),
      ...marks,
    };
  };

  const problems: string[] = [];
  if (!flat) problems.push('Give the flat a code: it names its rooms.');
  if (scan) {
    if (!mPerPx) problems.push('Set the scale: measure a dimension you know.');
    if (!hasWalls) problems.push('Find the walls, or paint them.');
  }
  const labelled = (vector ? vector.labels.short.length + (vector.labels.flats[flat]?.length ?? 0) : 0) + marks.rooms.length;
  if (!labelled) problems.push(isVector ? 'No room is labelled for this flat: place each room with the Room tool.' : 'Place each room with the Room tool.');

  const runTrial = async () => {
    if (!bridge || problems.length) return;
    setError(null);
    setBusy('trial');
    try {
      const made = choices();
      const result = await bridge.trial(prepared.prepId, made);
      setTrial(result);
      setDirty(false);
      if (!isVector && 'wallsImage' in made) {
        maskEdited.current = false;
        lastChoices.current = {...made, wallsImage: undefined, walls: 'walls-edited.png'};
      } else {
        lastChoices.current = made;
      }
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(null);
    }
  };
  const lastChoices = useRef<VectorChoices | ScanChoices | null>(earlierChoices);

  const leaked = trial?.rooms.filter((r) => r.leaked) ?? [];
  const canUse = Boolean(trial && !dirty && trial.rooms.length && lastChoices.current);

  const tools: [Tool, string, typeof Hand, boolean][] = [
    ['select', 'Pick a line', MousePointer2, isVector],
    ['pan', 'Move the page', Hand, true],
    ['measure', 'Measure a dimension', Ruler, !isVector],
    ['brush', 'Paint walls', Brush, !isVector],
    ['erase', 'Erase walls', Eraser, !isVector],
    ['door', 'Door: hinge, other jamb, then the side it opens to', DoorOpen, true],
    ['window', 'Window: one end, then the other', PanelTop, true],
    ['room', 'Room: click inside it', Tag, true],
    ['terrace', 'Terrace: click round its floor, back at the start to close', SquareDashed, true],
    ['fixture', 'Fitting: drag across it', Square, true],
  ];

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950" role="dialog" aria-label="Prepare the page" data-testid="prepare-page" data-kind={prepared.kind} data-prep={prepared.prepId}>
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 shrink-0">
        <Wand2 className="w-4 h-4 text-rose-400" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-white truncate">
            {isVector ? 'Say what the lines are' : 'Trace the scan'} · {documentName}, page {page}
          </h2>
          <p className="text-[11px] text-slate-400">
            {isVector
              ? 'This drawing\'s lines are not in the pens the tool reads them by. It has guessed what each kind is; check it, mark what it cannot find, and trace the rooms to see they close.'
              : `A picture with no lines to read${scan!.skew ? `, straightened by ${Math.abs(scan!.skew).toFixed(1).replace('.', ',')}°` : ''}. Set its scale, check the walls the tool finds, mark the doors, windows and rooms, and trace them.`}
          </p>
        </div>
        <button onClick={onCancel} title="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center gap-1 px-2 py-1.5 border-b border-slate-800 bg-slate-900" role="toolbar" aria-label="Tools">
            {tools
              .filter(([, , , shown]) => shown)
              .map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => setTool(id)}
                  title={label}
                  aria-label={label}
                  aria-pressed={tool === id}
                  className={`p-1.5 rounded ${tool === id ? 'bg-rose-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              ))}
            {tool === 'fixture' && (
              <select value={fixtureType} onChange={(e) => setFixtureType(e.target.value as FixtureType)} aria-label="Fitting to mark" className="ml-2 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-200">
                {(Object.keys(FIXTURE_NAMES) as FixtureType[]).map((t) => (
                  <option key={t} value={t}>
                    {FIXTURE_NAMES[t]}
                  </option>
                ))}
              </select>
            )}
            {(tool === 'brush' || tool === 'erase') && (
              <label className="ml-2 flex items-center gap-1.5 text-[11px] text-slate-300">
                Brush
                <input type="range" min={3} max={60} value={brushCm} onChange={(e) => setBrushCm(Number(e.target.value))} aria-label="Brush size" />
                {brushCm} cm
              </label>
            )}
            <span className="ml-auto text-[10px] text-slate-500 pr-2">{tools.find(([id]) => id === tool)?.[1]} · Space-drag or the middle button moves the page</span>
          </div>
          <div className="flex-1 min-h-0">
            <PageCanvas
              imageUrl={prepared.imageUrl}
              width={imageWidth}
              height={imageHeight}
              panning={tool === 'pan'}
              cursor={tool === 'select' ? 'pointer' : 'crosshair'}
              onDown={(p) => {
                if (tool === 'select') pickLine(p);
                else if (tool === 'brush' || tool === 'erase') {
                  painting.current = null;
                  paintTo(p);
                } else marking.onDown(p);
              }}
              onMove={(p, event) => {
                if ((tool === 'brush' || tool === 'erase') && event.buttons === 1 && painting.current) paintTo(p);
                marking.onMove(p);
              }}
              onUp={(p) => {
                painting.current = null;
                marking.onUp(p);
              }}
              under={
                scan ? (
                  <canvas
                    ref={mask}
                    width={imageWidth}
                    height={imageHeight}
                    data-testid="walls-mask"
                    style={{position: 'absolute', left: 0, top: 0, width: imageWidth, height: imageHeight, opacity: wallsShown ? 0.45 : 0}}
                  />
                ) : null
              }
            >
              {(zoom) => {
                zoomRef.current = zoom;
                return (
                  <>
                    {vector && showRoles &&
                      (Object.entries(roleDrawing) as [LineRole, string][]).map(([role, d]) => (
                        <path key={role} d={d} stroke={ROLE_COLOURS[role]} strokeWidth={role === 'wall' ? 2.4 : 1.6} vectorEffect="non-scaling-stroke" fill="none" strokeOpacity={0.85} data-role={role} />
                      ))}
                    {vector && hoverGroup && <path d={pathDrawing((path) => vector.pathOf[path] === hoverGroup)} stroke="#facc15" strokeWidth={4} vectorEffect="non-scaling-stroke" fill="none" />}
                    {vector && pickedPath !== null && <path d={pathDrawing((path) => path === pickedPath)} stroke="#f0abfc" strokeWidth={6} vectorEffect="non-scaling-stroke" fill="none" data-testid="picked-line" />}
                    {vector &&
                      [...vector.labels.short, ...(vector.labels.flats[flat] ?? [])].map((l) => (
                        <circle key={`${l.code}${l.x}`} cx={l.x * pxPerPt} cy={l.y * pxPerPt} r={5 / zoom} fill="#e11d48" fillOpacity={0.6} />
                      ))}
                    {scan && showReadings && reading && (
                      <g data-testid="readings-overlay">
                        {reading.readings.map((r, i) => (
                          <g key={i}>
                            <polygon points={r.box.map((p) => p.join(',')).join(' ')} fill="#0d9488" fillOpacity={0.1} stroke="#0d9488" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                            <text x={r.box[0][0]} y={r.box[0][1] - 3 / zoom} fontSize={10 / zoom} fontFamily="ui-sans-serif, system-ui" fill="#0f766e" stroke="#ffffff" strokeWidth={2.5 / zoom} paintOrder="stroke">
                              {r.text}
                            </text>
                          </g>
                        ))}
                      </g>
                    )}
                    <MarksOverlay marks={marks} selected={selected} draft={marking.draft} pointer={marking.pointer} zoom={zoom} measure={measure} />
                  </>
                );
              }}
            </PageCanvas>
          </div>
        </div>

        <aside className="w-[24rem] shrink-0 border-l border-slate-800 bg-slate-900 overflow-y-auto p-3 space-y-4" data-testid="prepare-panel">
          {error && (
            <div role="alert" className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-950/60 border border-rose-900 text-[11px] text-rose-100">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-300 mt-0.5" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          <section className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-100">The flat</div>
            {sheetFlats.length > 1 ? (
              <select value={flat} onChange={(e) => setFlat(e.target.value)} aria-label="Flat code" className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100">
                {sheetFlats.map((code) => (
                  <option key={code} value={code}>
                    {code} · {vector!.labels.flats[code].length} rooms
                  </option>
                ))}
              </select>
            ) : (
              <input value={flat} onChange={(e) => setFlat(e.target.value)} aria-label="Flat code" className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100" />
            )}
            <p className="text-[10px] text-slate-500">
              {shortCodes.length
                ? `The sheet writes room codes short (${shortCodes.slice(0, 4).join(', ')}…); they are taken as this flat's.`
                : 'Its code names the rooms, A1205 for room 05 of A12, say.'}
            </p>
          </section>

          {vector && (
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="text-xs font-semibold text-slate-100">The lines</div>
                <label className="ml-auto flex items-center gap-1 text-[10px] text-slate-400">
                  <input type="checkbox" checked={showRoles} onChange={(e) => setShowRoles(e.target.checked)} /> Show what each is taken as
                </label>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-400">
                Scale 1:
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={scale}
                  onChange={(e) => {
                    setScaleRaw(Math.max(1, Number(e.target.value) || 50));
                    setDirty(true);
                  }}
                  aria-label="Scale"
                  className="w-20 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
                />
                {vector.scale ? <span className="text-[10px] text-slate-500">as its title block says</span> : <span className="text-[10px] text-amber-300">not on the sheet: check it</span>}
              </label>
              {pickedPath !== null && (
                <div className="p-2.5 rounded-lg bg-slate-950 border border-fuchsia-900/70 space-y-1.5 text-[11px]" data-testid="picked-line-form">
                  <div className="text-slate-200">
                    This line is one of {vector.groups.find((g) => g.key === vector.pathOf[pickedPath])?.count} of its kind:{' '}
                    {groupLabel(vector.groups.find((g) => g.key === vector.pathOf[pickedPath])!)}.
                  </div>
                  <label className="flex items-center gap-2 text-slate-400">
                    All of them are
                    <select value={roles[vector.pathOf[pickedPath]] ?? 'other'} onChange={(e) => setRole(vector.pathOf[pickedPath], e.target.value as LineRole)} aria-label="All lines of this kind are" className="flex-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-100">
                      {(Object.keys(ROLE_LABELS) as LineRole[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-slate-400">
                    This one alone is
                    <select value={overrides[pickedPath] ?? ''} onChange={(e) => setOverride(pickedPath, (e.target.value || null) as LineRole | null)} aria-label="This line alone is" className="flex-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-100">
                      <option value="">as its kind</option>
                      {(Object.keys(ROLE_LABELS) as LineRole[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="text-[10px] text-slate-500">Taken as: {ROLE_LABELS[roleOf(pickedPath)]}</div>
                </div>
              )}
              <ul className="space-y-1" data-testid="line-groups">
                {vector.groups
                  .filter((g) => g.count >= 3 || roles[g.key] !== 'other')
                  .slice(0, 40)
                  .map((g) => (
                    <li key={g.key} className="flex items-center gap-2 text-[10px]" onMouseEnter={() => setHoverGroup(g.key)} onMouseLeave={() => setHoverGroup(null)} data-group={g.key}>
                      <span className="w-5 h-3 rounded-sm shrink-0 border border-slate-700" style={{background: g.fill && g.type !== 's' ? g.fill : 'transparent', borderBottom: g.stroke ? `${Math.max(1, Math.round(g.width * 4))}px solid ${g.stroke}` : undefined}} />
                      <span className="flex-1 min-w-0 truncate text-slate-300" title={groupLabel(g)}>
                        {groupLabel(g)} <span className="text-slate-500">· {g.count}</span>
                      </span>
                      <select value={roles[g.key] ?? 'other'} onChange={(e) => setRole(g.key, e.target.value as LineRole)} aria-label={`Lines ${groupLabel(g)} are`} className="w-28 px-1 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-100" style={{color: ROLE_COLOURS[roles[g.key] ?? 'other']}}>
                        {(Object.keys(ROLE_LABELS) as LineRole[]).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </li>
                  ))}
              </ul>
            </section>
          )}

          {scan && (
            <section className="space-y-1.5" data-testid="reading">
              <div className="flex items-center gap-2">
                <ScanText className="w-3.5 h-3.5 text-teal-300" />
                <div className="text-xs font-semibold text-slate-100">Its text</div>
                {reading && (
                  <label className="ml-auto flex items-center gap-1 text-[10px] text-slate-400">
                    <input type="checkbox" checked={showReadings} onChange={(e) => setShowReadings(e.target.checked)} /> Show what was read
                  </label>
                )}
              </div>
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                  Read by
                  <select value={reader} onChange={(e) => setReader(e.target.value as ReaderId)} aria-label="Read the text by" className="flex-1 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100">
                    {readers.map((r) => (
                      <option key={r.id} value={r.id} disabled={!r.available}>
                        {r.label}
                        {r.available ? '' : ' (not available)'}
                      </option>
                    ))}
                  </select>
                </label>
                {/* Another reader than the one that read it is asked only by this button: a scan is never sent unasked. */}
                {(!reading || readState === 'failed' || reading.engine !== reader) && readState !== 'reading' && (
                  <button onClick={() => void readScan(reader)} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-100" data-testid="read-scan">
                    {readState === 'failed' ? 'Try again' : 'Read it'}
                  </button>
                )}
              </div>
              {/* Why a reader cannot be chosen; and of the one chosen, where the scan goes. */}
              {readers
                .filter((r) => r.note && (!r.available || r.id === reader))
                .map((r) => (
                  <p key={r.id} className={`text-[10px] ${r.available ? 'text-amber-200' : 'text-slate-500'}`} data-testid={`reader-note-${r.id}`}>
                    {r.label}: {r.note}
                  </p>
                ))}
              {readState === 'reading' && (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-300" data-testid="reading-busy">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-300" />{' '}
                  {readingBy === 'vision' ? 'Claude is reading the scan: up to a few minutes…' : "Reading the scan's text on this computer: a few seconds to half a minute…"}
                </p>
              )}
              {readState === 'failed' && readError && (
                <p className="text-[11px] text-amber-200" data-testid="reading-failed">
                  {readError} Everything can still be set by hand.
                </p>
              )}
              {reading && readState !== 'reading' && (
                <p className="text-[11px] text-slate-300" data-testid="reading-done">
                  {reading.readings.length} pieces of text read in {String(reading.seconds).replace('.', ',')} s: {readRooms.length} room label{readRooms.length === 1 ? '' : 's'}
                  {readTerraces.length ? `, ${readTerraces.length} terrace` : ''}
                  {reading.flat ? `, flat ${reading.flat}` : ''}
                  {suggestedScale ? ', and the scale' : ', no scale'}. They are suggestions: check them below.
                </p>
              )}
            </section>
          )}

          {scan && (
            <section className="space-y-2">
              <div className="text-xs font-semibold text-slate-100">1. The scale</div>
              {suggestedScale && reading && (
                <div className="p-2 rounded-lg bg-slate-950 border border-teal-900/70 space-y-1.5" data-testid="scale-suggestion">
                  <div className="text-[11px] text-slate-200">Read off the scan: {cm(suggestedScale)} cm a pixel</div>
                  <div className="text-[10px] text-slate-500">{scaleWhy(reading.scale)}</div>
                  {mPerPx && Math.abs(mPerPx - suggestedScale) / suggestedScale < 0.001 ? (
                    <div className="text-[10px] text-emerald-300">In use.</div>
                  ) : (
                    <button
                      onClick={() => {
                        setMPerPx(suggestedScale);
                        setDirty(true);
                      }}
                      className="px-2 py-1 rounded bg-teal-800 hover:bg-teal-700 text-[11px] text-white"
                    >
                      Use this scale
                    </button>
                  )}
                </div>
              )}
              {measure ? (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  That line is
                  <input
                    id="measure-length"
                    value={measureText}
                    onChange={(e) => setMeasureText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && applyMeasure()}
                    placeholder="5,98"
                    inputMode="decimal"
                    aria-label="Length of the line measured, in metres"
                    className="w-20 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
                  />
                  m
                  <button onClick={applyMeasure} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100">
                    Set
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  {suggestedScale ? 'Or, with the ruler' : 'With the ruler'}, click both ends of a dimension whose figure you can read, then type it.
                </p>
              )}
              {mPerPx && (
                <p className="text-[10px] text-emerald-300" data-testid="scale-set">
                  <Check className="inline w-3 h-3" /> {cm(mPerPx)} cm a pixel
                </p>
              )}
              <div className="text-xs font-semibold text-slate-100 pt-1">2. The walls</div>
              <div className="flex items-center gap-2">
                <button onClick={() => void findWalls()} disabled={!mPerPx || busy !== null} className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-100">
                  {busy === 'walls' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />} Find the walls
                </button>
                <label className="flex items-center gap-1 text-[10px] text-slate-400">
                  <input type="checkbox" checked={wallsShown} onChange={(e) => setWallsShown(e.target.checked)} /> Show them
                </label>
              </div>
              <p className="text-[10px] text-slate-500">
                Red is taken as wall. Paint where a wall is missing and erase what is not one: dimension lines, lettering, furniture.
                Close every gap a room could run out of, except at a door or window you mark.
              </p>
            </section>
          )}

          <section className="space-y-2">
            <div className="text-xs font-semibold text-slate-100">{scan ? '3. Doors, windows and rooms' : 'Doors, windows and rooms'}</div>
            <p className="text-[10px] text-slate-500">
              {isVector
                ? `${vector!.labels.short.length + (vector!.labels.flats[flat]?.length ?? 0)} room labels found on the sheet (red dots). Mark the windows: a sheet without window tags has them only so. Doors are found by their swings; mark any it misses.`
                : 'Mark each door, window and room. A room\'s name and stated area go into its label; a terrace is the floor you click round.'}
            </p>
            {scan && reading && reading.rooms.length > 0 && (
              <div className="p-2 rounded-lg bg-slate-950 border border-teal-900/70 space-y-1.5" data-testid="read-rooms">
                <div className="text-[11px] text-slate-200">Room labels read off the scan</div>
                <ul className="space-y-0.5">
                  {readRooms.map((r) => {
                    const marked = markedCodes.has(r.code);
                    return (
                      <li key={r.code} className="text-[10px]">
                        <label className={`flex items-center gap-1.5 ${marked ? 'text-slate-500' : 'text-slate-300'}`}>
                          <input
                            type="checkbox"
                            checked={marked || !leftOut.has(r.code)}
                            disabled={marked}
                            onChange={(e) =>
                              setLeftOut((s) => {
                                const next = new Set(s);
                                if (e.target.checked) next.delete(r.code);
                                else next.add(r.code);
                                return next;
                              })
                            }
                            aria-label={`Add ${r.code} ${r.name}`}
                          />
                          <span className="flex-1">
                            {r.code} {r.name}
                            {r.finish ? ` · ${r.finish}` : ''}
                          </span>
                          <span className="font-mono">{marked ? 'marked' : m2(r.area)}</span>
                        </label>
                      </li>
                    );
                  })}
                  {readTerraces.map((r) => (
                    <li key={r.code} className="text-[10px] text-slate-400">
                      {r.code} {r.name}
                      {r.finish ? ` · ${r.finish}` : ''} · {m2(r.area)}:{' '}
                      {marks.terraces.some((t) => t.code === r.code) ? 'marked' : 'click round its floor with the Terrace tool, and it takes this label'}
                    </li>
                  ))}
                </ul>
                {readRooms.length > 0 && (
                  <button onClick={addReadRooms} disabled={!roomsToAdd.length} className="px-2 py-1 rounded bg-teal-800 hover:bg-teal-700 disabled:opacity-40 text-[11px] text-white">
                    {roomsToAdd.length ? `Add ${roomsToAdd.length} room${roomsToAdd.length === 1 ? '' : 's'}` : 'Nothing more to add'}
                  </button>
                )}
                <p className="text-[10px] text-slate-500">Each is placed where its label is. Check the names and areas: a figure can be misread.</p>
              </div>
            )}
            <MarksList marks={marks} selected={selected} select={select} />
            <MarkForm marks={marks} selected={selected} setMarks={setMarks} select={select} metresPerUnit={metresPerPixel ?? null} />
          </section>

          <section className="space-y-2" data-testid="trial">
            <div className="text-xs font-semibold text-slate-100">{scan ? '4. Trace the rooms' : 'Trace the rooms'}</div>
            {problems.length > 0 && (
              <ul className="space-y-1">
                {problems.map((p) => (
                  <li key={p} className="text-[10px] text-amber-200 flex gap-1.5">
                    <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400 mt-0.5" /> {p}
                  </li>
                ))}
              </ul>
            )}
            <button onClick={() => void runTrial()} disabled={problems.length > 0 || busy !== null} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-slate-100">
              {busy === 'trial' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              {busy === 'trial' ? 'Tracing…' : 'Trace the rooms'}
            </button>
            {trial && (
              <div className="space-y-2" data-testid="trial-result">
                <p className={`text-[11px] ${leaked.length ? 'text-amber-200' : 'text-emerald-300'}`}>
                  {leaked.length
                    ? `${leaked.length} room${leaked.length > 1 ? 's' : ''} ran out through a gap: ${leaked.map((r) => r.name || r.code).join(', ')}. Find it on the picture, then close it with a wall or mark the door or window there.`
                    : `All ${trial.rooms.length} rooms close.`}
                  {dirty && ' Changed since: trace again.'}
                </p>
                <table className="w-full text-[10px]">
                  <tbody>
                    {trial.rooms.map((r) => (
                      <tr key={r.code} className="border-b border-slate-800/60">
                        <td className="py-0.5 text-slate-300">
                          {r.code.slice(trial.flat.length)} {r.name}
                        </td>
                        <td className="py-0.5 text-right font-mono text-slate-500">{m2(r.stated)}</td>
                        <td className={`py-0.5 text-right font-mono ${r.leaked ? 'text-amber-300' : 'text-slate-200'}`}>{r.leaked ? 'ran out' : m2(r.derived)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {trial.pictures.rooms && (
                  <button onClick={() => setEnlarged(trial.pictures.rooms)} className="block w-full rounded overflow-hidden bg-white border border-slate-800" title="See it larger">
                    <img src={trial.pictures.rooms} alt="The rooms as traced" crossOrigin={crossOriginFor(trial.pictures.rooms)} className="w-full" data-testid="trial-picture" />
                  </button>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>

      <footer className="flex items-center gap-2 px-4 py-2.5 border-t border-slate-800 bg-slate-900 shrink-0">
        <span className="text-[11px] text-slate-500 flex-1">
          {canUse ? 'The derivation will start from this page as prepared.' : 'Trace the rooms, and use the page once they close.'}
        </span>
        <button onClick={onCancel} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200">
          Cancel
        </button>
        <button
          onClick={() =>
            lastChoices.current &&
            trial &&
            onDone({prepId: prepared.prepId, docId: documentId, page, kind: prepared.kind, flat: trial.flat, rooms: trial.rooms, choices: lastChoices.current, prepared})
          }
          disabled={!canUse}
          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white"
        >
          Use this page
        </button>
      </footer>

      {enlarged && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-6" onClick={() => setEnlarged(null)}>
          <img src={enlarged} alt="The rooms as traced" crossOrigin={crossOriginFor(enlarged)} className="max-w-full max-h-full object-contain bg-white rounded" />
        </div>
      )}
    </div>
  );
};
