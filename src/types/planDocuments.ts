/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Plan documents: the architect's PDFs a project's plan is derived from, as
 * the desktop app's floor plan tool reads them. See
 * electron/planDocuments.cjs and tools/floorplan-from-pdf/job.py.
 */

/** What a page of a plan document is taken as. */
export type PageRole = 'floorPlan' | 'revision' | 'electrical' | 'mechanical' | 'unused';

export type TradeLayer = 'electrical' | 'mechanical';

/** A page, as the tool found it. */
export interface PlanDocumentPage {
  /** From 1. */
  index: number;
  width: number;
  height: number;
  /** A0 to A4, when it is near one. */
  paper: string | null;
  rotation: number;
  /** Text it has; none means a scan, which the tool cannot read. */
  textSpans: number;
  images: number;
  /** Its title block's title, "Építész Terv" say. */
  title: string | null;
  /** What its title says it is. */
  kinds: ('architectural' | 'electrical' | 'mechanical')[];
  /** 50 for 1:50. */
  scale: number | null;
  /** YYYY-MM-DD, from its title block. */
  date: string | null;
  /** The flats labelled on it, each with how many rooms. */
  flats: {code: string; rooms: number}[];
  /** Room codes written short ("03"), as a sheet of one flat has them. */
  shortCodes: number;
  /** Its vector paths. */
  paths: number;
  /** Its walls drawn in the pens the tool reads them by, as Archicad exports them. */
  knownStyles: boolean;
  /** A small picture of the page, as a data URL. */
  thumbnail: string;
}

/** A PDF picked in this session; the page only ever knows it by `id`. */
export interface PickedDocument {
  id: string;
  name: string;
  bytes: number;
  pageCount?: number;
  pages?: PlanDocumentPage[];
  /** Why it cannot be used. */
  error?: string;
}

export interface DeriveRequest {
  flat: string;
  /** `prepared`: the page prepared by hand or traced, by its id. */
  floorPlan: {document: string; page: number; prepared?: string};
  /** Revised architectural sheets, oldest first. */
  revisions: {document: string; page: number}[];
  /** Electrical and mechanical sheets, each with its own set's architectural page. */
  trades: {document: string; basePage: number; pages: Record<string, TradeLayer>}[];
}

/** A fitting, as the plan stores it. */
export interface DerivedFitting {
  id: string;
  name: string;
  type: string;
  roomId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  details?: {notes?: string};
  [field: string]: unknown;
}

export type RevisionChange =
  | {
      kind: 'fittings';
      roomId: string;
      room: string;
      /** How many of the room's fittings it leaves where they were. */
      unchanged: number;
      before: DerivedFitting[];
      after: DerivedFitting[];
      /** What moved, in words: "Washbasin: moved 1,43 m · 60 × 45 cm → 45 × 80 cm". */
      moves: string[];
      /** Safe to take: the same fittings, only moved or resized. */
      suggested: boolean;
      note?: string;
    }
  | {kind: 'area'; roomId: string; room: string; before: number; after: number; suggested: boolean};

/** What a revised architectural sheet changes, as the tool compared it. */
export interface RevisionResult {
  pdf: string;
  page: number;
  sheet: string;
  title: string | null;
  date: string | null;
  placement: {dx: number; dy: number; agreeing: number; votes: number};
  changes: RevisionChange[];
  unchangedFittings: number;
  /** Walls are compared, never taken: the plan keeps the floor plan sheet's. */
  walls: {same: boolean; differences: {roomId: string; room: string; onlyPlan: number; onlyRevision: number}[]};
  /** Notes of a room's ceiling height: "Magasság 2,40 m · Álmennyezet". */
  ceilings: {roomId: string; room: string; height: number; suspended: boolean; text: string}[];
  warnings: string[];
  /** Its stage in the plan's derivation pictures. */
  stage: {id: string; order: number};
}

export interface DeriveProgress {
  jobId: string;
  event: 'step' | 'log' | 'done' | 'error';
  step?: string;
  title?: string;
  index?: number;
  count?: number;
  elapsed?: number;
  text?: string;
  message?: string;
}

export interface DeriveResult {
  jobId: string;
  flat: string;
  /** The plan, unchecked: revivePlan checks it before anything uses it. */
  plan: unknown;
  rooms: {code: string; name: string; stated: number | null; derived: number; leaked: boolean}[];
  revisions: RevisionResult[];
  warnings: string[];
  seconds: number;
  /** Each stage picture's URL while the job waits, by its file name. */
  pictures: Record<string, string>;
}

/** A plan document kept with a project. */
export interface PlanDocumentRef {
  /** Its name in the project's folder. */
  file: string;
  /** Its name when it was added. */
  name: string;
  bytes: number;
  sha256: string;
  pages: {page: number; role: PageRole; title?: string; prepared?: 'by hand' | 'traced'}[];
}

// ---- pages prepared by hand ---------------------------------------------------

/** What a group of a drawing's lines is said to be. */
export type LineRole = 'wall' | 'frame' | 'door' | 'dimension' | 'tick' | 'concrete' | 'white' | 'other';

/** A drawing's lines of one style and shape, and what they are taken as. */
export interface LineGroup {
  key: string;
  type: string;
  stroke: string | null;
  fill: string | null;
  width: number;
  /** 'dimline': thin lines through dimension ticks; 'tick': the ticks. */
  shape: 'line' | 'curve' | 'rect' | 'mixed' | 'tick' | 'dimline';
  count: number;
  role: LineRole;
}

export interface SheetLabel {
  code: string;
  name: string;
  finish: string;
  area: number | null;
  x: number;
  y: number;
}

/** A vector page readied for a person to say what its lines are. Positions in the page's points. */
export interface PreparedVector {
  prepId: string;
  kind: 'vector';
  page: {width: number; height: number};
  image: {file: string; pxPerPt: number};
  imageUrl: string;
  scale: number | null;
  /** Drawn in Archicad's own pens, as the tool reads a sheet anyway. */
  archicad: boolean;
  groups: LineGroup[];
  labels: {flats: Record<string, SheetLabel[]>; short: SheetLabel[]};
  pathCount: number;
  /** Each path's group, by its index. */
  pathOf: string[];
  /** The lines to highlight and click: [path index, x1, y1, x2, y2]. */
  segments: [number, number, number, number, number][];
}

/** A scan readied for tracing. Positions in its picture's pixels. */
export interface PreparedScan {
  prepId: string;
  kind: 'scan';
  image: {file: string; width: number; height: number};
  imageUrl: string;
  /** How far it was turned to straighten it, in degrees. */
  skew: number;
  /** How many of its pixels make a point of the paper, and how that is known. */
  paper?: {pxPerPt: number; from: 'pdf' | 'file' | 'image'};
}

export type Prepared = PreparedVector | PreparedScan;

// ---- a scan's text, read ------------------------------------------------------

/** Who reads a scan's text: the tool on this computer, or an AI vision model. */
export type ReaderId = 'local' | 'vision';

export interface ReaderInfo {
  id: ReaderId;
  label: string;
  available: boolean;
  /** Why it cannot be chosen, when it cannot; where the scan goes, of one that sends it somewhere. */
  note?: string;
}

/** One piece of text read off a scan. Positions in its picture's pixels. */
export interface TextReading {
  text: string;
  /** As the reader read it, before it was cleaned. */
  raw: string;
  box: Pt[];
  score: number;
  /** Running up the page. */
  upright: boolean;
}

/** A room's label put together from what was read: its code, name, floor and area. */
export interface ReadRoom {
  at: Pt;
  code: string;
  name: string;
  finish: string;
  area: number | null;
  score: number;
  /** A terrace's or balcony's code, E1. */
  terrace: boolean;
}

/** A scan's text, read, and what it suggests. */
export interface PageReading {
  engine: ReaderId;
  model?: string;
  seconds: number;
  readings: TextReading[];
  rooms: ReadRoom[];
  /** The flat's code, when its rooms' full codes were read. */
  flat: string | null;
  scale: {
    /** From the paper's size and the title block's scale. */
    paper: {mPerPx: number; scale: number; dpi: number; text: string} | null;
    /** From the dimension figures and how far apart they stand. */
    dimensions: {mPerPx: number | null; used: number; agreeing: number} | null;
    /** The one suggested. */
    mPerPx: number | null;
    how: 'agree' | 'disagree' | 'paper' | 'dimensions' | null;
  };
}

export type Pt = [number, number];
export type FixtureType = 'sink' | 'cooktop' | 'bathtub' | 'vanity_sink' | 'toilet' | 'counter' | 'washing_machine' | 'towel_radiator';

/** What a person marks on a page: in its points for a drawing, its pixels for a scan. */
export interface Marks {
  doors: {hinge: Pt; jamb: Pt; side: 1 | -1}[];
  windows: {a: Pt; b: Pt; kind: 'window' | 'glazedDoor'; height?: number; sill?: number}[];
  rooms: {at: Pt; code: string; name: string; finish?: string; area?: number | null}[];
  terraces: {points: Pt[]; at?: Pt; code: string; name: string; finish?: string; area?: number | null}[];
  fixtures: {a: Pt; b: Pt; type: FixtureType}[];
}

export interface VectorChoices extends Marks {
  flat: string;
  scale: number;
  roles: Record<string, LineRole>;
  overrides: Record<string, LineRole>;
}

export interface ScanChoices extends Marks {
  flat: string;
  mPerPx: number;
  /** 'walls.png', as found, or the walls as painted, as a PNG data URL. */
  walls?: string;
  wallsImage?: string;
}

/** A prepared page traced as far as its rooms. */
export interface TrialResult {
  flat: string;
  rooms: {code: string; name: string; stated: number | null; derived: number; leaked: boolean}[];
  doors: number;
  /** Stage pictures by stage id: 'drawing', 'barriers', 'rooms'. */
  pictures: Record<string, string>;
}

/** A floor plan sheet prepared, as the wizard keeps it. */
export interface PreparedPage {
  prepId: string;
  /** The page it is: by its document's id, and its number. */
  docId: string;
  page: number;
  kind: 'vector' | 'scan';
  flat: string;
  rooms: TrialResult['rooms'];
  /** What the person chose, to open the page again where they left it. */
  choices: VectorChoices | ScanChoices;
  prepared: Prepared;
}
