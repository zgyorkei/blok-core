/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A floor plan stored with a project, checked before the app draws it: a plan
 * derived from a drawing is data in a file, not code, and the views assume
 * well-formed numbers everywhere.
 */

import {
  Appliance,
  DimensionLine,
  FloorPlanModel,
  LayerFeature,
  Opening,
  PlanStage,
  Point2D,
  RoomData,
  ServiceKind,
  ServiceLabel,
  ServiceLayer,
  ServicePath,
  WallSegment,
} from '../types/floorplan';

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string';

function point(raw: unknown): Point2D | null {
  const p = raw as Record<string, unknown> | null;
  return p && isNumber(p.x) && isNumber(p.y) ? {x: p.x, y: p.y} : null;
}

function points(raw: unknown): Point2D[] | null {
  if (!Array.isArray(raw)) return null;
  const list = raw.map(point);
  return list.every(Boolean) ? (list as Point2D[]) : null;
}

const WALL_TYPES = new Set(['exterior', 'interior_partition', 'party_wall', 'balcony_parapet']);
const OPENING_TYPES = new Set(['window', 'door', 'opening']);
const APPLIANCE_TYPES = new Set(['sink', 'cooktop', 'bathtub', 'vanity_sink', 'toilet', 'counter', 'washing_machine', 'towel_radiator', 'fridge']);

function room(raw: unknown): RoomData | null {
  const r = raw as Record<string, unknown> | null;
  const polygon = points(r?.polygon);
  const label = point(r?.labelPosition);
  if (!r || !isText(r.id) || !isText(r.code) || !polygon || polygon.length < 3 || !label) return null;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : []);
  return {
    id: r.id,
    code: r.code,
    name: isText(r.name) ? r.name : r.code,
    englishName: isText(r.englishName) ? r.englishName : isText(r.name) ? r.name : r.code,
    floorFinish: isText(r.floorFinish) ? r.floorFinish : '',
    polygon,
    statedArea: isNumber(r.statedArea) ? r.statedArea : undefined,
    calculatedArea: isNumber(r.calculatedArea) ? r.calculatedArea : 0,
    perimeter: isNumber(r.perimeter) ? r.perimeter : 0,
    labelPosition: label,
    color: isText(r.color) ? r.color : '#dedbd2',
    description: isText(r.description) ? r.description : '',
    windows: strings(r.windows),
    doors: strings(r.doors),
    features: strings(r.features),
  };
}

/** A project's changed walls (ProjectContent.editedWalls): null when there are none, or none could be read. */
export function reviveEditedWalls(raw: unknown): WallSegment[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  return raw.map(wall).filter((entry): entry is WallSegment => entry !== null && !seen.has(entry.id) && Boolean(seen.add(entry.id)));
}

function wall(raw: unknown): WallSegment | null {
  const w = raw as Record<string, unknown> | null;
  const start = point(w?.start);
  const end = point(w?.end);
  if (!w || !isText(w.id) || !start || !end || !isNumber(w.thickness) || !WALL_TYPES.has(w.type as string)) return null;
  const outline = points(w.outline);
  return {
    id: w.id,
    start,
    end,
    thickness: w.thickness,
    type: w.type as WallSegment['type'],
    isLoadBearing: w.isLoadBearing === true,
    ...(isText(w.material) ? {material: w.material} : {}),
    ...(isText(w.piece) ? {piece: w.piece} : {}),
    ...(outline && outline.length >= 3 ? {outline} : {}),
    ...(w.typedBy === 'layer' || w.typedBy === 'thickness' ? {typedBy: w.typedBy} : {}),
    ...(isText(w.layer) ? {layer: w.layer} : {}),
  };
}

function opening(raw: unknown): Opening | null {
  const o = raw as Record<string, unknown> | null;
  const start = point(o?.start);
  const end = point(o?.end);
  if (!o || !isText(o.id) || !start || !end || !isNumber(o.width) || !OPENING_TYPES.has(o.type as string)) return null;
  const hinge = point(o.hinge);
  const leafTip = point(o.leafTip);
  return {
    id: o.id,
    type: o.type as Opening['type'],
    start,
    end,
    width: o.width,
    ...(isNumber(o.height) ? {height: o.height} : {}),
    ...(isNumber(o.sillHeight) ? {sillHeight: o.sillHeight} : {}),
    label: isText(o.label) ? o.label : o.id,
    ...(isText(o.roomId) ? {roomId: o.roomId} : {}),
    ...(hinge ? {hinge} : {}),
    ...(leafTip ? {leafTip} : {}),
  };
}

function appliance(raw: unknown): Appliance | null {
  const a = raw as Record<string, unknown> | null;
  // A fixture says which room it stands in; one that does not belongs nowhere.
  if (!a || !isText(a.id) || !isText(a.roomId) || !APPLIANCE_TYPES.has(a.type as string)) return null;
  if (![a.x, a.y, a.width, a.height].every(isNumber)) return null;
  return {
    id: a.id,
    name: isText(a.name) ? a.name : String(a.type),
    room: a.room === 'kitchen' ? 'kitchen' : 'bathroom',
    roomId: a.roomId,
    type: a.type as Appliance['type'],
    outlineColor: a.outlineColor === 'green' ? 'green' : 'orange',
    x: a.x as number,
    y: a.y as number,
    width: a.width as number,
    height: a.height as number,
    rotation: isNumber(a.rotation) ? a.rotation : 0,
    details: a.details && typeof a.details === 'object' ? (a.details as Appliance['details']) : undefined,
  };
}

const ORIENTATIONS = new Set(['horizontal', 'vertical', 'aligned']);

function dimension(raw: unknown): DimensionLine | null {
  const d = raw as Record<string, unknown> | null;
  const p1 = point(d?.p1);
  const p2 = point(d?.p2);
  if (!d || !isText(d.id) || !p1 || !p2 || !isNumber(d.value)) return null;
  return {
    id: d.id,
    p1,
    p2,
    offset: isNumber(d.offset) ? d.offset : 0,
    value: d.value,
    formattedValue: isText(d.formattedValue) ? d.formattedValue : d.value.toFixed(2).replace('.', ','),
    orientation: ORIENTATIONS.has(d.orientation as string) ? (d.orientation as DimensionLine['orientation']) : 'aligned',
    ...(isText(d.roomId) ? {roomId: d.roomId} : {}),
    description: isText(d.description) ? d.description : '',
  };
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const SERVICE_KINDS: ServiceKind[] = ['electrical', 'mechanical'];
// A sheet holds hundreds of paths; these only stop a damaged file costing the app.
const MAX_SERVICE_PATHS = 20000;
const MAX_SERVICE_LABELS = 5000;
const MAX_LINE_POINTS = 2000;

function servicePath(raw: unknown): ServicePath | null {
  const p = raw as Record<string, unknown> | null;
  if (!p || !Array.isArray(p.lines)) return null;
  const lines = p.lines
    .filter((line): line is unknown[] => Array.isArray(line) && line.length >= 2 && line.length <= MAX_LINE_POINTS)
    .map((line) => line.filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length === 2 && isNumber(pt[0]) && isNumber(pt[1])))
    .filter((line) => line.length >= 2);
  const stroke = isText(p.stroke) && HEX_COLOUR.test(p.stroke) ? p.stroke : undefined;
  const fill = isText(p.fill) && HEX_COLOUR.test(p.fill) ? p.fill : undefined;
  if (lines.length === 0 || (!stroke && !fill)) return null;
  return {
    lines,
    ...(stroke ? {stroke} : {}),
    ...(fill ? {fill} : {}),
    ...(isNumber(p.width) && p.width > 0 && p.width < 0.2 ? {width: p.width} : {}),
    ...(p.dashed === true ? {dashed: true} : {}),
  };
}

function serviceLabel(raw: unknown): ServiceLabel | null {
  const l = raw as Record<string, unknown> | null;
  if (!l || !isText(l.text) || l.text.length > 120 || ![l.x, l.y, l.size].every(isNumber) || (l.size as number) <= 0) return null;
  return {
    text: l.text,
    x: l.x as number,
    y: l.y as number,
    size: l.size as number,
    angle: isNumber(l.angle) ? l.angle : 0,
    colour: isText(l.colour) && HEX_COLOUR.test(l.colour) ? l.colour : '#000000',
  };
}

function serviceLayer(raw: unknown): ServiceLayer | null {
  const s = raw as Record<string, unknown> | null;
  if (!s || !Array.isArray(s.paths)) return null;
  const paths = s.paths.slice(0, MAX_SERVICE_PATHS).map(servicePath).filter((p): p is ServicePath => p !== null);
  const labels = (Array.isArray(s.labels) ? s.labels : []).slice(0, MAX_SERVICE_LABELS).map(serviceLabel).filter((l): l is ServiceLabel => l !== null);
  if (paths.length === 0 && labels.length === 0) return null;
  return {sheet: isText(s.sheet) ? s.sheet : '', paths, labels};
}

/** A picture's name in the media folder: the same rule the desktop store applies. */
const MEDIA_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(jpg|jpeg|png|webp|avif|gif)$/i;
const MAX_STAGES = 40;
const MAX_STAGE_TEXT = 4000;
const MAX_FIGURES = 60;
const clip = (value: unknown, limit: number) => (isText(value) ? value.slice(0, limit) : '');

function stage(raw: unknown): PlanStage | null {
  const s = raw as Record<string, unknown> | null;
  if (!s || !isText(s.id) || !isText(s.title) || !isNumber(s.order)) return null;
  const figures = (Array.isArray(s.figures) ? s.figures : [])
    .slice(0, MAX_FIGURES)
    .map((f) => f as Record<string, unknown> | null)
    .filter((f): f is Record<string, unknown> => Boolean(f) && isText(f!.label) && isText(f!.value))
    .map((f) => ({label: clip(f.label, 200), value: clip(f.value, 400)}));
  return {
    id: clip(s.id, 60),
    order: s.order,
    title: clip(s.title, 200),
    ...(isText(s.imageFile) && MEDIA_NAME.test(s.imageFile) ? {imageFile: s.imageFile} : {}),
    shows: clip(s.shows, MAX_STAGE_TEXT),
    derived: clip(s.derived, MAX_STAGE_TEXT),
    figures,
  };
}

function stages(raw: unknown): PlanStage[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw.slice(0, MAX_STAGES).map(stage).filter((s): s is PlanStage => s !== null);
  return list.length ? list.sort((a, b) => a.order - b.order) : undefined;
}

function services(raw: unknown): FloorPlanModel['services'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const found: NonNullable<FloorPlanModel['services']> = {};
  for (const kind of SERVICE_KINDS) {
    const layer = serviceLayer((raw as Record<string, unknown>)[kind]);
    if (layer) found[kind] = layer;
  }
  return Object.keys(found).length ? found : undefined;
}

const LAYER_FEATURE_ROLES = new Set(['column', 'beam', 'railing', 'ceiling', 'drainage', 'sanitary', 'equipment', 'stair', 'firestop']);
const MAX_LAYER_FEATURES = 4000;

/** What the drawing's layers hold that the plan has no other place for; a broken entry left out. */
function layerFeatures(raw: unknown): LayerFeature[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: LayerFeature[] = [];
  for (const entry of raw.slice(0, MAX_LAYER_FEATURES)) {
    const f = entry as Record<string, unknown> | null;
    if (!f || !LAYER_FEATURE_ROLES.has(f.role as string) || !['point', 'outline', 'line'].includes(f.kind as string) || !Array.isArray(f.points)) continue;
    const points = f.points
      .slice(0, 2000)
      .map((p) => p as Record<string, unknown> | null)
      .filter((p): p is Record<string, unknown> => Boolean(p) && isNumber(p!.x) && isNumber(p!.y))
      .map((p) => ({x: p.x as number, y: p.y as number}));
    if (points.length < (f.kind === 'point' ? 1 : 2)) continue;
    list.push({role: f.role as LayerFeature['role'], layer: clip(f.layer, 200), kind: f.kind as LayerFeature['kind'], points});
  }
  return list.length ? list : undefined;
}

/**
 * A stored plan, checked, or null if it cannot be drawn: no rooms, or a
 * bounding box that is not one. Entries that are broken are left out rather
 * than costing the whole plan.
 */
export function revivePlan(raw: unknown): FloorPlanModel | null {
  const p = raw as Record<string, unknown> | null;
  if (!p || typeof p !== 'object') return null;
  const rooms = (Array.isArray(p.rooms) ? p.rooms : []).map(room).filter((r): r is RoomData => r !== null);
  const box = p.boundingBox as Record<string, unknown> | undefined;
  if (rooms.length === 0 || !box || ![box.minX, box.maxX, box.minY, box.maxY].every(isNumber)) return null;
  const source = p.source as Record<string, unknown> | undefined;
  const layers = services(p.services);
  const features = layerFeatures(p.layerFeatures);
  return {
    ...(layers ? {services: layers} : {}),
    ...(features ? {layerFeatures: features} : {}),
    apartmentCode: isText(p.apartmentCode) ? p.apartmentCode : 'Plan',
    unitTitle: isText(p.unitTitle) ? p.unitTitle : '',
    rooms,
    walls: (Array.isArray(p.walls) ? p.walls : []).map(wall).filter((w): w is WallSegment => w !== null),
    openings: (Array.isArray(p.openings) ? p.openings : []).map(opening).filter((o): o is Opening => o !== null),
    appliances: (Array.isArray(p.appliances) ? p.appliances : []).map(appliance).filter((a): a is Appliance => a !== null),
    dimensions: (Array.isArray(p.dimensions) ? p.dimensions : []).map(dimension).filter((d): d is DimensionLine => d !== null),
    boundingBox: {
      minX: box.minX as number,
      maxX: box.maxX as number,
      minY: box.minY as number,
      maxY: box.maxY as number,
      width: (box.maxX as number) - (box.minX as number),
      height: (box.maxY as number) - (box.minY as number),
    },
    ceilingHeight: isNumber(p.ceilingHeight) && p.ceilingHeight >= 2 && p.ceilingHeight <= 6 ? p.ceilingHeight : 2.65,
    grossArea: isNumber(p.grossArea) ? p.grossArea : 0,
    netLivingArea: isNumber(p.netLivingArea) ? p.netLivingArea : 0,
    balconyArea: isNumber(p.balconyArea) ? p.balconyArea : 0,
    ...(source && isText(source.sheet)
      ? {
          source: {
            sheet: source.sheet,
            scale: isText(source.scale) ? source.scale : '',
            derivedAt: isText(source.derivedAt) ? source.derivedAt : '',
            ...(isNumber(source.northBearing) ? {northBearing: source.northBearing} : {}),
            ...(isNumber(source.floorLevel) ? {floorLevel: source.floorLevel} : {}),
            ...(stages(source.stages) ? {stages: stages(source.stages)} : {}),
          },
        }
      : {}),
  };
}
