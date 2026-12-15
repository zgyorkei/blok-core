/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A room's id: its code and name, e.g. '05_nappali', as the drawing labels it.
 */
export type RoomId = string;

/** As the drawing writes it: 'SPC', 'kerámia', 'Fagyálló greslap'... */
export type FloorFinish = string;

export interface Point2D {
  x: number; // in meters
  y: number; // in meters
}

export interface WallSegment {
  id: string;
  start: Point2D;
  end: Point2D;
  thickness: number; // in meters (e.g. 0.38 for external, 0.10 for interior partition)
  type: 'exterior' | 'interior_partition' | 'party_wall' | 'balcony_parapet';
  isLoadBearing: boolean;
  /** What it is built of, where a drawing says: 'concrete', 'masonry', 'partition'. */
  material?: string;
  /**
   * A plan derived from a drawing has walls the drawing outlines exactly. A
   * piece that is not a plain rectangle becomes several segments sharing a
   * `piece`, and the first of them carries the outline the 2D view draws.
   */
  piece?: string;
  outline?: Point2D[];
  /**
   * How its kind and bearing were told when it was read: by the drawing's CAD
   * layer it is drawn on, or by its fill and thickness. Gone once it is
   * changed by hand.
   */
  typedBy?: 'layer' | 'thickness';
  /** The drawing's layer it is drawn on, where that told: "C1010 | VÁLASZFALAK". */
  layer?: string;
}

export interface Opening {
  id: string;
  type: 'window' | 'door' | 'opening';
  start: Point2D;
  end: Point2D;
  width: number; // in meters
  height?: number; // in meters (standard 2.20 for terrace doors/windows, 2.10 for doors)
  sillHeight?: number; // parapet height (e.g., 0.90 for standard window, 0 for terrace door)
  label: string;
  roomId?: RoomId;
  swingDirection?: 'inside_left' | 'inside_right' | 'outside_left' | 'outside_right';
  hinge?: Point2D;
  /** Where the leaf's free edge is when the door stands open, as a drawing shows it. */
  leafTip?: Point2D;
}

export interface Appliance {
  id: string;
  name: string;
  room: 'kitchen' | 'bathroom';
  /** The room it stands in. */
  roomId: RoomId;
  /** A 'fridge' is a tall unit: no drawing is read as one, a project's kitchen layout puts it there (src/data/kitchen.ts). */
  type: 'sink' | 'cooktop' | 'bathtub' | 'vanity_sink' | 'toilet' | 'counter' | 'washing_machine' | 'towel_radiator' | 'fridge';
  outlineColor: 'green' | 'orange';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number; // degrees
  details?: {
    notes?: string;
    subElements?: string[];
    elevation?: string; // e.g. "po- +1.20"
  };
}

export interface DimensionLine {
  id: string;
  p1: Point2D;
  p2: Point2D;
  offset: number; // perpendicular offset distance for leader lines
  value: number; // in meters
  formattedValue: string; // e.g. "4,88" or "3,575"
  orientation: 'horizontal' | 'vertical' | 'aligned';
  roomId?: RoomId;
  description: string;
}

export interface RoomData {
  id: RoomId;
  code: string;
  name: string;
  englishName: string;
  floorFinish: FloorFinish;
  polygon: Point2D[]; // in meters
  statedArea?: number; // in m² if provided on blueprint (e.g. 6.36 m² for bathroom)
  calculatedArea: number; // in m²
  perimeter: number; // in meters
  labelPosition: Point2D;
  color: string;
  description: string;
  windows: string[];
  doors: string[];
  features: string[];
}

export interface FloorPlanModel {
  apartmentCode: string;
  unitTitle: string;
  rooms: RoomData[];
  walls: WallSegment[];
  openings: Opening[];
  appliances: Appliance[];
  dimensions: DimensionLine[];
  boundingBox: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    height: number;
  };
  ceilingHeight: number; // 2.65m
  grossArea: number; // m²
  netLivingArea: number; // m²
  balconyArea: number; // m²
  /** The drawing the plan was derived from. */
  source?: PlanSource;
  /** The trades' sheets over the plan, as drawn on them, where the flat has them. */
  services?: Partial<Record<ServiceKind, ServiceLayer>>;
  /**
   * What the drawing's CAD layers hold that the rest of the plan has no place for: columns, beams, railings,
   * suspended ceilings, drains, fittings, stairs and fire barriers, as they are drawn
   * (tools/floorplan-from-pdf/build_plan.py), where the drawing kept its layers.
   */
  layerFeatures?: LayerFeature[];
}

export type LayerFeatureRole = 'column' | 'beam' | 'railing' | 'ceiling' | 'drainage' | 'sanitary' | 'equipment' | 'stair' | 'firestop';

export interface LayerFeature {
  role: LayerFeatureRole;
  /** The CAD layer it is drawn on, as the drawing names it. */
  layer: string;
  /** A small mark (a drain) where it stands, a closed outline, or a line. */
  kind: 'point' | 'outline' | 'line';
  points: Point2D[];
}

export type ServiceKind = 'electrical' | 'mechanical';

/**
 * One trade's sheet over the plan: what it draws that the architectural sheet
 * does not, sockets and switches, or pipes and drains, as the sheet draws it.
 */
export interface ServiceLayer {
  /** The sheet's title and date, e.g. "Elektromos Terv · 2025. 11. 04.". */
  sheet: string;
  paths: ServicePath[];
  labels: ServiceLabel[];
}

export interface ServicePath {
  /** The path's pieces, each a run of points in plan metres. */
  lines: [number, number][][];
  stroke?: string;
  fill?: string;
  /** Line width, in metres on site. */
  width?: number;
  dashed?: boolean;
}

export interface ServiceLabel {
  text: string;
  x: number;
  y: number;
  /** Type size, in metres on site. */
  size: number;
  /** Degrees from the plan's x axis, as the text runs. */
  angle: number;
  colour: string;
}

export interface PlanSource {
  /** The drawing's number, e.g. A-101-R00. */
  sheet: string;
  scale: string;
  derivedAt: string;
  /** Compass bearing the top of the plan faces, from the drawing's north arrow. */
  northBearing?: number;
  /** The flat's floor level above the ground floor's, in metres. */
  floorLevel?: number;
  /** How the plan was derived from the drawing, step by step, in order. */
  stages?: PlanStage[];
}

/**
 * One step of a plan's derivation, as the tool that made it recorded it: a
 * picture of the step over the drawing, what the picture shows, and what was
 * derived at that step and how.
 */
export interface PlanStage {
  id: string;
  order: number;
  title: string;
  /**
   * The picture, a file in the app's media folder, as product images are. A
   * plan the app ships carries none: its pictures show the architect's drawing.
   */
  imageFile?: string;
  /** What the picture shows. */
  shows: string;
  /** What was derived at this step, and how. */
  derived: string;
  /** The step's numbers, as label and value. */
  figures: {label: string; value: string}[];
}
