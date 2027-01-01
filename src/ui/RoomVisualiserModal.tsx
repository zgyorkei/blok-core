/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Four ways to see a room, over one shared set of eight headings:
 *
 *   1. 3D  — the live view. Exact, instant, always available.
 *   2. Blender — a still of the heading rendered in Blender: the pieces'
 *            models, the materials and daylight. A few minutes each, kept.
 *   3. AI  — a photoreal render conditioned on the Blender still and its
 *            reference sheet, else on the live view, so the layout survives.
 *            Needs a key and costs money per image.
 *   4. Text — the prompt itself, to paste into whatever tool you like, with
 *            the still's reference sheet or the live view's picture.
 *
 * The 3D canvas stays mounted in every mode, because without a still the AI
 * pass captures its current frame as the structural reference.
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  AlertTriangle,
  Box,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-react';
import {CeilingHeights} from '../types/ceilings';
import {RoomData} from '../types/floorplan';
import {Item} from '../types/items';
import {RoomFlooring} from '../types/flooring';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';
import {buildRenderPrompts, referencesToSend} from '../data/renderPrompt';
import {RENDER_FRAME} from '../data/viewLayout';
import {describeRenderUsage} from '../data/renderUsage';
import {BALCONY_ROOM_ID} from '../data/floorplanData';
import {streetViewCredit} from './streetview/panorama';
import {useStreetView} from './streetview/useStreetView';
import {useItemDisplay} from './hooks/useItemDisplay';
import {useWorkspaceScene} from './workspace/extensions';
import {RoomView3D, RoomView3DHandle} from './RoomView3D';
import {RenderBaseButtons} from './RenderBaseButtons';
import {BlenderStillPanel} from './BlenderStillPanel';
import {crossOriginFor} from './crossOriginFor';
import {blenderPicture, BlenderStill, useBlender} from './blender/useBlender';
import {BlenderSceneInput} from './blender/builder';
import {referenceSheet} from './blender/sheet';
import {aiBridge} from '../app/aiBridge';
import {itemsBridge} from '../app/itemsBridge';
import {downloadFile} from '../app/shellBridge';

interface RoomVisualiserModalProps {
  isOpen: boolean;
  onClose: () => void;
  room: RoomData;
  items: Item[];
  /** The flat's other pieces, for what the prompts see through the room's doors and windows. */
  around?: Item[];
  flooring: RoomFlooring | null;
  /** Every room's flooring, for what a Blender still sees of the next room; this room's alone when not given. */
  flooringByRoom?: Record<string, RoomFlooring>;
  balustrade: Balustrade;
  ceilings: CeilingHeights;
  surroundings: Surroundings;
}

type Mode = '3d' | 'still' | 'ai' | 'prompt';

interface AiConfig {
  hasKey: boolean;
  /** The environment variable the key comes from (electron/settings.cjs). */
  keyVariable: string;
  model: string | null;
  baseUrl: string | null;
}

export const RoomVisualiserModal: React.FC<RoomVisualiserModalProps> = ({
  isOpen,
  onClose,
  room,
  items,
  around,
  flooring,
  flooringByRoom,
  balustrade,
  ceilings,
  surroundings,
}) => {
  // The desktop app's bridges, or the web ones an app set in a browser (AICP.CHROME.AI, BLOK.WEB.COLLECT-LINK.CORE).
  const aiCalls = aiBridge();
  const itemsCalls = itemsBridge();

  const [mode, setMode] = useState<Mode>('3d');
  /** null until the most open heading has been chosen for the first look. */
  const [active, setActive] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null);
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [modelInput, setModelInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  /** Generated image filename per heading index. */
  const [renders, setRenders] = useState<Record<number, string>>({});
  /** What each render was billed as, in tokens, per heading index. */
  const [usage, setUsage] = useState<Record<number, string | null>>({});

  const viewRef = useRef<RoomView3DHandle>(null);

  // Only the terrace sees outside; no other room should spend tile requests.
  const streetView = useStreetView(surroundings, {enabled: isOpen && room.id === BALCONY_ROOM_ID});
  const streetPanorama =
    surroundings.streetView && streetView.state.status === 'ready' ? streetView.state.panorama : null;

  const blender = useBlender(isOpen);
  /** The Blender still per heading index, for what the room is now. */
  const [stills, setStills] = useState<Record<number, BlenderStill>>({});
  const sheets = useRef(new Map<string, Promise<string>>());
  // The app's parts: the fitted kitchen in its chosen design, the doors, the lamps that are on.
  const scene = useWorkspaceScene();
  useEffect(() => setStills({}), [room, items, around, flooring, flooringByRoom, balustrade, surroundings, ceilings, scene.blender]);
  const withStills = useMemo(() => new Set(Object.keys(stills).map(Number)), [stills]);

  const set = useMemo(
    () => (isOpen ? buildRenderPrompts(room, items, flooring, balustrade, surroundings, ceilings, around, withStills) : null),
    [isOpen, room, items, around, flooring, balustrade, surroundings, ceilings, withStills],
  );

  /** A heading as Blender renders it: the whole flat's pieces, the camera where the prompts stand, each piece numbered as the sheet numbers it. */
  const stillInput = (index: number): BlenderSceneInput | null => {
    const entry = set?.views[index];
    if (!set || !entry) return null;
    return {
      items: around ?? items,
      camera: {x: set.cameraAt.x, y: set.cameraAt.y, heading: entry.headingDegrees},
      frame: RENDER_FRAME,
      flooring: flooringByRoom ?? {[room.id]: flooring},
      balustrade,
      surroundings,
      ceilings,
      numbers: new Map(entry.sheet.map((piece) => [piece.id, piece.number])),
      ...scene.blender,
    };
  };

  // The stills of the headings rendered before, shown as soon as the visualiser opens, the one in view first;
  // looked up again only when the room changes, not as each is found.
  const latest = useRef({set, stillInput, active});
  latest.current = {set, stillInput, active};
  const blenderReady = Boolean(blender.status?.ready);
  useEffect(() => {
    const {set: now, active: shown} = latest.current;
    if (!isOpen || !now || !blenderReady) return;
    let live = true;
    const first = shown ?? now.views.reduce((best, entry) => ((entry.wallAhead ?? 0) > (now.views[best].wallAhead ?? 0) ? entry.index : best), 0);
    const order = [first, ...now.views.map((entry) => entry.index).filter((index) => index !== first)];
    void (async () => {
      for (const index of order) {
        if (!live) return;
        const input = latest.current.stillInput(index);
        const found = input ? await blender.kept(input) : null;
        if (found && live) setStills((current) => (current[index] ? current : {...current, [index]: found}));
      }
    })();
    return () => {
      live = false;
    };
  }, [isOpen, blenderReady, room, items, around, flooring, flooringByRoom, balustrade, surroundings, ceilings, scene.blender]);

  // Stable identity, or the 3D scene would be rebuilt on every render.
  // The pieces as the axonometric and the walkthrough draw them: photo blocks, shapes or models.
  const [display] = useItemDisplay();
  const textures = useMemo(
    () => ({
      floor: flooring?.imageFile && itemsCalls ? itemsCalls.mediaUrl(flooring.imageFile) : null,
      mediaUrl: itemsCalls?.mediaUrl,
      display,
      // The app's parts a room shows (the fitted kitchen, where it is in this room).
      parts: scene.roomParts,
    }),
    [flooring, itemsCalls, display, scene.roomParts],
  );

  useEffect(() => {
    if (!isOpen || !aiCalls) return;
    aiCalls
      .getConfig()
      .then((config) => {
        setAiConfig(config);
        setModelInput(config.model ?? '');
      })
      .catch(() => setAiConfig(null));
  }, [isOpen, aiCalls]);

  if (!isOpen || !set) return null;

  // Opening on an arbitrary heading usually means staring at the nearest wall.
  // Start facing the most open direction instead; the tabs reach the rest.
  const openest = set.views.reduce(
    (best, entry) => ((entry.wallAhead ?? 0) > (set.views[best].wallAhead ?? 0) ? entry.index : best),
    0,
  );
  const activeIndex = active ?? openest;
  const view = set.views[Math.min(activeIndex, set.views.length - 1)];

  const allPrompts = set.views
    .map(
      (entry) =>
        `===== VIEW ${entry.index + 1} of 8 — looking ${entry.headingLabel} (${entry.headingDegrees}°) =====\n\n${entry.prompt}`,
    )
    .join('\n\n\n');

  const copy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const downloadPrompts = () => {
    const blob = new Blob([allPrompts], {type: 'text/plain'});
    void downloadFile(blob, `render-prompts-${room.code}.txt`);
  };

  const saveModel = async () => {
    if (!aiCalls) return;
    const config = await aiCalls.setConfig({model: modelInput.trim() || undefined});
    setAiConfig(config);
    setShowKeyForm(false);
  };

  const still = stills[view.index] ?? null;

  /** This heading in Blender. */
  const renderStill = async () => {
    const at = view.index;
    const input = stillInput(at);
    const made = input ? await blender.render(input) : null;
    if (made) setStills((current) => ({...current, [at]: made}));
  };

  /** The still's reference sheet, made once a still. */
  const sheetOf = (made: BlenderStill) => {
    let sheet = sheets.current.get(made.key);
    if (!sheet) {
      sheet = referenceSheet(
        blenderPicture(made.key, 'full.png'),
        blenderPicture(made.key, 'index.png'),
        view.sheet.map((entry) => ({
          number: entry.number,
          label: entry.label,
          photoUrl: entry.photo?.file && itemsCalls ? itemsCalls.mediaUrl(entry.photo.file) : entry.photoUrl ?? null,
        })),
      );
      sheet.catch(() => sheets.current.delete(made.key));
      sheets.current.set(made.key, sheet);
    }
    return sheet;
  };

  const generate = async () => {
    if (!aiCalls) return;
    setGenerating(true);
    setAiError(null);
    try {
      // The Blender still, with its sheet, is the structural reference; else
      // the live view's frame. Without one the model invents its own layout.
      const result = still
        ? await aiCalls.generateRoomImage({
            prompt: view.prompt,
            referencePng: null,
            blenderJob: still.key,
            sheetPng: await sheetOf(still),
            aspectRatio: RENDER_FRAME.aspectLabel,
          })
        : await aiCalls.generateRoomImage({
            prompt: view.prompt,
            referencePng: viewRef.current?.capture() ?? null,
            references: referencesToSend(view.referenceImages),
            aspectRatio: RENDER_FRAME.aspectLabel,
          });
      setRenders((current) => ({...current, [view.index]: result.file}));
      setUsage((current) => ({...current, [view.index]: describeRenderUsage(result.usage, result.model)}));
      setMode('ai');
    } catch (error) {
      setAiError(error instanceof Error ? error.message : String(error));
      setMode('ai');
    } finally {
      setGenerating(false);
    }
  };

  const currentRender = renders[view.index];
  const canGenerate = Boolean(aiCalls && aiConfig?.hasKey);

  const modeButton = (value: Mode, icon: React.ReactNode, label: string) => (
    <button
      onClick={() => setMode(value)}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
        mode === value
          ? 'bg-violet-900/80 text-violet-100 border border-violet-700'
          : 'text-slate-400 hover:text-slate-200 border border-transparent'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  // On the page itself, not inside the sidebar that opens it: the sidebar's
  // stacking level is below the plan's own controls, which would show through.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-6xl h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-5 h-5 text-violet-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-white text-base truncate">
                Room visualiser — {room.code} {room.name}
              </h3>
              <div className="text-[11px] text-slate-400">
                Standing at {set.cameraAt.x.toFixed(2)}, {set.cameraAt.y.toFixed(2)} m · 8 headings 45° apart ·{' '}
                {items.length} {items.length === 1 ? 'piece' : 'pieces'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {modeButton('3d', <Box className="w-3.5 h-3.5" />, '3D view')}
            {blender.available && modeButton('still', <Sun className="w-3.5 h-3.5" />, 'Blender still')}
            {modeButton('ai',<ImageIcon className="w-3.5 h-3.5" />, 'AI render')}
            {modeButton('prompt', <Type className="w-3.5 h-3.5" />, 'Prompt text')}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Headings drive all three modes at once. */}
        <div className="flex items-center gap-1 flex-wrap px-4 py-2 bg-slate-950 border-b border-slate-800 shrink-0">
          {set.views.map((entry) => (
            <button
              key={entry.index}
              onClick={() => setActive(entry.index)}
              className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                entry.index === activeIndex
                  ? 'bg-violet-900/80 text-violet-100 border border-violet-700'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              {entry.headingDegrees}° {entry.headingLabel}
              {stills[entry.index] && <span className="ml-1 text-amber-400" title="Blender still">•</span>}
              {renders[entry.index] && <span className="ml-1 text-emerald-400" title="AI render">•</span>}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 relative bg-slate-950">
          {/* Always mounted: the AI pass captures this canvas. */}
          <RoomView3D
            ref={viewRef}
            room={room}
            items={items}
            balustrade={balustrade}
            ceilings={ceilings}
            surroundings={surroundings}
            textures={textures}
            cameraAt={set.cameraAt}
            heading={view.headingDegrees}
            streetView={streetPanorama}
            className="absolute inset-0 w-full h-full"
            paused={mode !== '3d'}
          />

          {mode === '3d' && streetPanorama && (
            <div
              data-testid="street-view-credit"
              className="absolute bottom-3 right-3 px-2 py-1 rounded-md bg-slate-950/70 text-[10px] text-slate-200 pointer-events-none"
            >
              {streetViewCredit(streetPanorama)}
            </div>
          )}

          {mode === '3d' && (
            <div className="absolute bottom-3 left-3 px-2.5 py-1.5 rounded-lg bg-slate-900/85 border border-slate-800 text-[10px] text-slate-400 pointer-events-none">
              Drag to look around · true dimensions, your flooring and product photos
            </div>
          )}

          {mode === 'still' && (
            <div className="absolute inset-0 bg-slate-950 overflow-auto flex items-center justify-center p-4">
              <BlenderStillPanel
                blender={blender}
                picture={still ? blenderPicture(still.key, 'full.png') : null}
                alt={`Blender still looking ${view.headingLabel}`}
                onRender={() => { void renderStill(); }}
              />
            </div>
          )}

          {mode === 'ai' && (
            <div className="absolute inset-0 bg-slate-950 overflow-auto flex items-center justify-center p-4">
              {generating ? (
                <div className="text-center text-slate-300">
                  <Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-violet-400" />
                  <div className="text-sm font-semibold">Rendering this view…</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Sending the prompt and {still ? 'the Blender still with its reference sheet' : 'the 3D blockout'}. This usually takes 10–40 seconds.
                  </div>
                </div>
              ) : aiError ? (
                <div className="max-w-lg text-center">
                  <AlertTriangle className="w-7 h-7 mx-auto mb-3 text-rose-400" />
                  <div className="text-sm font-semibold text-rose-200">That did not work</div>
                  <p className="text-[11px] text-slate-400 mt-2 leading-relaxed break-words">{aiError}</p>
                  <p className="text-[11px] text-slate-500 mt-3">
                    The 3D view and the prompt text still work — use the tabs above.
                  </p>
                </div>
              ) : currentRender && itemsCalls ? (
                <div className="max-w-full max-h-full flex flex-col items-center">
                  <img
                    src={itemsCalls.mediaUrl(currentRender)}
                    crossOrigin={crossOriginFor(itemsCalls.mediaUrl(currentRender))}
                    alt={`AI render looking ${view.headingLabel}`}
                    className="max-w-full min-h-0 object-contain rounded-lg"
                  />
                  {usage[view.index] && (
                    <p data-testid="render-usage" className="mt-1.5 text-[10px] font-mono text-slate-500">
                      {usage[view.index]}
                    </p>
                  )}
                </div>
              ) : (
                <div className="max-w-md text-center text-slate-400">
                  <ImageIcon className="w-7 h-7 mx-auto mb-3 text-slate-600" />
                  <div className="text-sm font-semibold text-slate-300">No render for this heading yet</div>
                  <p className="text-[11px] mt-2 leading-relaxed">
                    {still
                      ? 'Generate one from the Blender still, so the photoreal result keeps this exact layout and every piece as rendered.'
                      : `Generate one from the 3D blockout, so the photoreal result keeps this exact layout.${blender.available ? ' Render a Blender still of this heading first for a truer base.' : ''}`}
                  </p>
                  {!canGenerate && (
                    <p className="text-[11px] text-amber-300/90 mt-2">
                      {aiCalls
                        ? `Set the ${aiConfig?.keyVariable ?? 'GEMINI_API_KEY'} environment variable and restart the app first.`
                        : 'Image generation needs the desktop app.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'prompt' && (
            <div className="absolute inset-0 bg-slate-950 overflow-y-auto p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-[11px] text-violet-300">
                  VIEW {view.index + 1} OF 8 · LOOKING {view.headingLabel.toUpperCase()}
                </span>
                <div className="flex items-center gap-2">
                  <RenderBaseButtons
                    capture={() => (still ? sheetOf(still) : viewRef.current?.capture() ?? null)}
                    fileName={`${still ? 'reference-sheet' : 'render-base'}-${room.code}-${view.headingLabel}`}
                    what={still ? 'reference sheet' : '3D picture'}
                  />
                  <button
                    onClick={() => copy(view.prompt, `one-${view.index}`)}
                    className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
                  >
                    {copied === `one-${view.index}` ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    Copy this one
                  </button>
                  <button
                    onClick={() => copy(allPrompts, 'all')}
                    className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
                  >
                    {copied === 'all' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    Copy all 8
                  </button>
                  <button
                    onClick={downloadPrompts}
                    className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Download
                  </button>
                </div>
              </div>
              <p className="mb-2 text-[11px] text-slate-400" data-testid="render-base-hint">
                {still
                  ? 'Pasting the prompt into another image tool? Upload the reference sheet with it: the Blender still across its top is the base the prompt asks for, and under it every piece is numbered as the prompt numbers it.'
                  : 'Pasting the prompt into another image tool? Upload the 3D picture of this view with it: the prompt asks for it as its base, the one sure way to keep the layout, the camera and the distances.'}
                {!still && blender.available && ' A Blender still of this heading makes a truer base, with a reference sheet of every piece in it.'}
              </p>
              <pre className="whitespace-pre-wrap font-mono text-xs text-slate-300 leading-relaxed">
                {view.prompt}
              </pre>
            </div>
          )}
        </div>

        {/* Action bar */}
        <div className="p-3 border-t border-slate-800 bg-slate-900/60 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="text-[11px] text-slate-400">
              {still
                ? `Blender still · ${view.sheet.length} piece${view.sheet.length === 1 ? '' : 's'} on its reference sheet`
                : view.referenceImages.length > 0
                  ? `${view.referenceImages.length} product reference${view.referenceImages.length === 1 ? '' : 's'} in this view`
                  : 'No product references in this view'}
              {set.describedByName.length > 0 &&
                ` · ${set.describedByName.length} described by name only`}
            </div>

            <div className="flex items-center gap-2">
              {aiCalls && (
                <button
                  onClick={() => setShowKeyForm((value) => !value)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {aiConfig?.hasKey ? 'API key set' : 'No API key'}
                </button>
              )}
              <button
                onClick={() => { void generate(); }}
                disabled={!canGenerate || generating}
                title={canGenerate ? 'Render this view from the 3D blockout' : `An API key is required: set ${aiConfig?.keyVariable ?? 'GEMINI_API_KEY'} and restart the app`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold transition-colors"
              >
                {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {generating ? 'Rendering' : 'Generate image from this view'}
              </button>
            </div>
          </div>

          {showKeyForm && aiCalls && (
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex gap-2">
                <input
                  value={modelInput}
                  onChange={(event) => setModelInput(event.target.value)}
                  placeholder="Model (optional)"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-violet-700"
                />
                <button
                  onClick={() => { void saveModel(); }}
                  className="px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-xs font-semibold transition-colors shrink-0"
                >
                  Save
                </button>
              </div>
              <p className="text-[10px] text-slate-500 leading-relaxed" data-testid="ai-key-variable">
                The API key comes from the environment variable{' '}
                <code className="font-mono text-slate-300">{aiConfig?.keyVariable ?? 'GEMINI_API_KEY'}</code>, never from the app or
                the project: set it and restart the app. Generation is billed by your provider.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
