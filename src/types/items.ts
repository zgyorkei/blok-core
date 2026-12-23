/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {ParapetPlacement} from './terrace';
import {ItemSourcing} from './vendors';

/** Which catalogue plant a piece is, kept on the piece so its advice and its prompt can name it. */
export interface PlantRef {
  id: string;
  hu: string;
  en: string;
  latin: string;
}

/** A kind of item: a home's, a workplace's, or just an item. */
export type ItemCategory = DomesticCategory | IndustrialCategory | 'generic';

/**
 * The equipment of workplaces, by industry: kinds drawn from the Uniclass 2015
 * Products table, with the materials handling it leaves out.
 */
export type IndustrialCategory =
  // Manufacturing and workshop
  | 'workbench'
  | 'cncMachine'
  | 'lathe'
  | 'millingMachine'
  | 'pillarDrill'
  | 'press'
  | 'weldingStation'
  | 'robotCell'
  | 'packagingMachine'
  | 'toolCabinet'
  | 'airCompressor'
  // Vehicle and bicycle workshop
  | 'vehicleLift'
  | 'tyreChanger'
  | 'wheelBalancer'
  | 'bikeRepairStand'
  // Warehousing and logistics
  | 'palletRacking'
  | 'industrialShelving'
  | 'pallet'
  | 'forklift'
  | 'palletTruck'
  | 'conveyor'
  | 'dockLeveller'
  | 'rollCage'
  | 'packingTable'
  // Food service
  | 'commercialRange'
  | 'combiOven'
  | 'fryer'
  | 'prepTable'
  | 'commercialFridge'
  | 'coldRoom'
  | 'commercialDishwasher'
  | 'extractionCanopy'
  | 'displayCounter'
  | 'iceMaker'
  | 'espressoMachine'
  | 'commercialSink'
  | 'restaurantTable'
  | 'restaurantChair'
  | 'banquette'
  // Healthcare and laboratory
  | 'hospitalBed'
  | 'examinationCouch'
  | 'medicalTrolley'
  | 'labBench'
  | 'fumeCupboard'
  | 'biosafetyCabinet'
  | 'autoclave'
  | 'labFridge'
  | 'safetyShower'
  // Office and IT
  | 'workstation'
  | 'meetingTable'
  | 'officeChair'
  | 'filingCabinet'
  | 'lockers'
  | 'serverRack'
  | 'printer'
  | 'receptionCounter'
  // Retail and hospitality
  | 'gondolaShelving'
  | 'checkoutCounter'
  | 'displayCase'
  | 'clothesRail'
  | 'barCounter'
  // Building services
  | 'airHandlingUnit'
  | 'chiller'
  | 'boiler'
  | 'heatPump'
  | 'fanCoilUnit'
  | 'highBayLight'
  | 'pumpSet'
  | 'waterTank'
  | 'hotWaterCylinder'
  | 'switchboard'
  | 'transformer'
  | 'generator'
  | 'ups'
  | 'batteryCabinet'
  | 'controlPanel'
  | 'evCharger'
  // Public spaces and transport
  | 'ticketMachine'
  | 'ticketGate'
  | 'departureBoard'
  | 'platformShelter'
  | 'waitingSeats'
  | 'queueKiosk'
  | 'parkBench'
  | 'picnicTable'
  | 'playStructure'
  | 'swingSet'
  | 'streetLight'
  | 'bikeRack'
  | 'drinkingFountain'
  // Safety and facilities
  | 'fireExtinguisher'
  | 'firstAidStation'
  | 'wasteContainer'
  | 'baler'
  | 'safe'
  | 'cleaningTrolley'
  | 'platformScale';

/** A home's furniture, fittings and things. */
export type DomesticCategory =
  | 'sofa'
  | 'armchair'
  | 'hangingChair'
  | 'bed'
  | 'diningTable'
  | 'coffeeTable'
  | 'desk'
  | 'chair'
  | 'wardrobe'
  | 'dresser'
  | 'shelf'
  | 'nightstand'
  | 'rug'
  | 'soundbar'
  | 'surroundSpeaker'
  | 'subwoofer'
  | 'bluetoothSpeaker'
  | 'airPurifier'
  | 'humidifier'
  | 'gameConsole'
  | 'gameController'
  | 'chargingDock'
  | 'tv'
  | 'lamp'
  | 'potRound'
  | 'potRect'
  | 'potBowlRound'
  | 'potBowlRect'
  | 'potRail'
  | 'plant'
  | 'dogHouse'
  | 'birdFeeder'
  | 'tree'
  | 'lawn'
  | 'gardenBench'
  | 'barbecue'
  | 'gardenShed'
  | 'trampoline'
  | 'raisedBed'
  | 'coffeeMachine'
  | 'milkFrother'
  | 'bottleSteriliser'
  | 'bottleWarmer'
  | 'babyFoodMaker'
  | 'appliance';

/**
 * Which list of item types a project offers: a home's furniture and fittings,
 * or the equipment of workplaces across industries. A project's items keep
 * their types when it switches; only what is offered changes.
 */
export type ItemMode = 'domestic' | 'industrial';

/** How much of the size came from the page rather than a category default. */
export type DimensionConfidence = 'none' | 'low' | 'medium' | 'high';

/**
 * Where an attached piece sits relative to the one it is fixed to. Named from
 * the attached piece's point of view: a soundbar is `onTopOf` a cabinet, a set
 * of doors is `frontOf` it.
 *
 * Sides are the host's own left and right — the ones you would name standing
 * in front of it — not the viewer's.
 */
export type AttachmentRelation =
  | 'onTopOf'
  | 'inside'
  | 'frontOf'
  | 'behind'
  | 'leftOf'
  | 'rightOf'
  | 'under'
  | 'above';

/**
 * A fixed spatial relationship to another piece in the same assembly.
 *
 * Grouping says pieces travel together; this says how they actually meet, so
 * the attached piece is positioned from its host rather than by eye and the
 * renders and prompts can state the relationship instead of guessing at it.
 */
export interface ItemAttachment {
  /** The piece this one is fixed to. */
  toId: string;
  relation: AttachmentRelation;
  /**
   * Where along the host the piece sits, measured from the host's centre in
   * the host's own frame, in metres.
   *
   * Only the axes the relation leaves free are taken from here — a relation
   * pins the axis it is about and nothing else. Two surround speakers on
   * either end of a shelf unit are both "on top of" it, and this is what
   * keeps them at the ends instead of stacking them in the middle.
   */
  offset?: {x: number; y: number};
}

export interface ItemDimensions {
  width: number; // metres, across the front
  depth: number; // metres, front to back
  height?: number; // metres
}

export interface ItemPlacement {
  x: number; // metres, centre of the footprint in plan coordinates
  y: number;
  rotation: number; // degrees clockwise; 0 means the front faces +y
}

export interface ItemPrice {
  amount: number;
  currency: string | null;
}

/**
 * The snippet each axis was read from, kept so a suspicious size can be traced
 * back to the text that produced it.
 */
export type DimensionEvidence = Partial<Record<'width' | 'depth' | 'height', string>>;

/** How a lamp throws its light, as its page says it. */
export type LightThrow = 'down' | 'up' | 'up-down' | 'all-round' | 'diffuse';

/**
 * One thing a product page says about the light, with where it was read from
 * ("row: fényáram", "json-ld: Luminous flux", "feature: \"dimming\"", ...). A figure
 * the page did not state is not here at all: it is never guessed.
 */
export interface LightingValue<T> {
  value: T;
  source: string;
  /** For a range on the page ("1000-1600 lm"): the top of it; `value` is the bottom. */
  max?: number;
}

/**
 * What the page of a lamp says about its light (electron/scraper/lighting.cjs). Every field is
 * absent when the page does not give it; a later step lets the user type it.
 */
export interface ItemLighting {
  /** Luminous flux, in lumen. */
  lumen?: LightingValue<number>;
  /** Colour temperature, in kelvin. */
  kelvin?: LightingValue<number>;
  /** Power, in watts. */
  watt?: LightingValue<number>;
  dimmable?: LightingValue<boolean>;
  smart?: LightingValue<boolean>;
  /** How many light sources (bulbs, LED modules) it has. */
  lightSources?: LightingValue<number>;
  distribution?: LightingValue<LightThrow>;
  /** Beam angle, in degrees. */
  beamAngle?: LightingValue<number>;
  /** When the page was read for it, ISO. */
  readAt?: string;
}

export interface Item {
  id: string;
  /**
   * Shared by every copy of the same product, so the registry can collapse
   * "2 × surround speaker" into one card while each copy keeps its own
   * placement on the plan. Defaults to the item's own id.
   */
  groupId: string;
  /**
   * Links unrelated items into an assembly that moves and turns as one unit —
   * a TV with its soundbar and console, say. Distinct from `groupId`, which
   * marks copies of the same product. Null when the item stands alone.
   */
  assemblyId?: string | null;
  /**
   * How this piece is fixed to another in the same assembly. Null or absent
   * means it is placed freely and only travels with the group.
   */
  attachment?: ItemAttachment | null;
  /**
   * Marks this piece as the one its assembly is arranged around: the default
   * host for the others, and the point the set turns about. At most one per
   * assembly, and it is never itself attached to anything.
   */
  assemblyAnchor?: boolean;
  /** Product page this came from; empty for manually entered items. */
  url: string;
  name: string;
  category: ItemCategory;

  dimensions: ItemDimensions;
  /** True when one or more axes fell back to the category default. */
  dimensionsEstimated: boolean;
  dimensionConfidence: DimensionConfidence;
  dimensionEvidence?: DimensionEvidence;

  price?: ItemPrice | null;
  /**
   * Where the price came from: 'json-ld' / 'meta' / 'microdata' are declared
   * by the retailer, 'page-layout' was read off the rendered page and is worth
   * a human glance, 'manual' was typed in and is never overwritten by a price
   * refresh.
   */
  priceSource?: string | null;
  /** ISO timestamp of the last successful price check. */
  priceCheckedAt?: string | null;
  /**
   * What the price was before the most recent change, so the registry can show
   * what moved. Cleared once the user has seen it is not needed; absent when
   * the price has never changed.
   */
  previousPrice?: ItemPrice | null;

  /**
   * Remote product image. Retained as the record of origin and as the input to
   * the planned room-rendering feature.
   */
  imageUrl?: string | null;
  /**
   * Filename of the locally cached copy, served from app://local/media/.
   * Only present when the item was collected in the desktop app.
   */
  imageFile?: string | null;

  placement: ItemPlacement;
  /**
   * What the piece looks like, in your own words, used in render prompts
   * instead of the derived description. The escape hatch for when the
   * controlled vocabulary cannot see what a photo plainly shows.
   */
  description?: string;
  /** Kept in the registry and in the costs, but drawn nowhere. */
  hidden?: boolean;
  /**
   * Hung on the wall rather than standing on the floor. A wall-mounted TV is
   * never "on" the cabinet beneath it, and in 3D it floats clear of it.
   */
  wallMounted?: boolean;
  /**
   * Fixed to the ceiling rather than standing on the floor: a ceiling light or
   * a pendant. Never wall-mounted as well.
   */
  ceilingMounted?: boolean;
  /**
   * For a wall- or ceiling-mounted piece, how high its bottom edge is above the
   * floor, in metres. Null or absent leaves it to the default: on a wall, just
   * clear of whatever stands below it, or 1 m up over an empty wall; on the
   * ceiling, flush against it. Set lower on the ceiling, it hangs on a cord.
   */
  mountHeight?: number | null;
  /**
   * A planter placed on top of the terrace's outer wall or at its foot. It
   * stays on that line when dragged, sliding along it. Null or absent means
   * it stands wherever it was put.
   */
  parapetPlacement?: ParapetPlacement | null;
  /** What the product photo shows, read off its pixels; absent until read. */
  appearance?: ItemAppearance | null;
  /** A 3D model made from the product photo; absent until one is made. */
  model?: ItemModel | null;
  /**
   * BLOK's built-in model of its make, switched off: the piece is a product src/data/brandModels.ts has a
   * model of, drawn by it unless this is set. Absent or false draws it.
   */
  builtInModelOff?: boolean;
  /**
   * Which side of its front a dog house's door is on, as one faces it: left
   * unless set. For the shape, the plan symbol and the render prompts.
   */
  doorSide?: 'left' | 'right';
  /** The catalogue plant this piece is, when it was planted from the catalogue. */
  plant?: PlantRef | null;
  /**
   * For a catalogue plant, the shop listing its price and `url` are from: the
   * shop's name and the listing's, which says what size of it is bought.
   */
  plantOffer?: {shop: string; name: string} | null;
  /**
   * The offers it was chosen from, when it was found through the vendors
   * (src/components/items/ProductFinder.tsx). An older build drops it on save;
   * the model can be looked for again.
   */
  sourcing?: ItemSourcing | null;
  /**
   * The designed item it was placed from, and which version of it (BLOK.ITEM-DESIGNER, electron/designer/). An older
   * build drops it on save; the piece keeps its model and its size.
   */
  design?: {id: string; version: number} | null;
  /**
   * What its product page says about the light it gives (lamps only): lumen, kelvin, watt, dimmable,
   * smart, light sources, how it throws the light. Absent until the page has been read for it; once read
   * it is an object whose fields the page did not give are absent ("not given"). An older build drops it.
   */
  lighting?: ItemLighting;
  collectedAt: string;
  notes?: string;
}

/**
 * What a product photo shows, read off its pixels (src/data/productImage.ts):
 * whether it is a product alone on a plain background, the product cut out of
 * it, and its main colours. Copies of a product share one.
 */
export interface ItemAppearance {
  /** The photo it was read from (the item's imageFile); a new photo is read again. */
  source: string;
  /** The version of the reading it came from; an older one is read again. */
  version: number;
  /** A product alone on a plain background, or anything else: its packaging, a room. */
  kind: 'cutout' | 'scene';
  /** The product cut out of the photo, a PNG in the media folder; null for a scene. */
  cutoutFile: string | null;
  /** Width over height of the product as the photo shows it. */
  aspect: number | null;
  /** The product's main colours, most first, each with its share of the product. */
  colours: {hex: string; share: number}[];
}

/**
 * A 3D model of the piece: the one its product page publishes, the maker's
 * own, or one made from its product photo by the model tool
 * (tools/model-from-photo). A GLB in the media folder, drawn fitted to the
 * piece's measured size. Copies of a product share one.
 */
export interface ItemModel {
  /** The GLB in the media folder. */
  file: string;
  /** The photo it belongs to, made from or kept beside; a new photo leaves it standing until made again. */
  source: string;
  /** Extra quarter turns, 0 to 3, that bring the model's front round to the piece's front. */
  turn: number;
  /** Whether the views draw the model, rather than the shape of the piece's type. */
  use: boolean;
  /** What made it, e.g. "TripoSR", or who published it, e.g. "ikea.com". */
  maker: string;
  createdAt: string;
  /**
   * How it was made: the product page's own; simplified to straight lines
   * and flat colours; or TripoSR's own surface, as every model was before
   * there was a choice.
   */
  style?: ModelStyle;
  /** It came out too uncertain to show, a table and its chairs in one photo say: the shape is drawn. */
  uncertain?: boolean;
  /**
   * For one made from the photo in straight lines: which making of that style
   * it is (tools/model-from-photo/outline.py VERSION). One without it is the
   * first, coloured from the reconstruction.
   */
  version?: number;
  /** The product page was looked at for a model of its own and had none: one made from the photo is the best there is. */
  pageChecked?: boolean;
  /** For one from the product page: the file it was fetched from, the record of where it came from. */
  from?: string;
  /**
   * What the model shows of the piece's form, read off it as soon as it is
   * made or fetched (src/three/modelAnatomy.ts), for the render prompts to
   * describe the piece by (src/data/itemForm.ts).
   */
  anatomy?: StoredAnatomy;
}

/**
 * What a piece's 3D model shows of its form, measured on the model fitted to
 * the piece's size: its open compartments, its glass, its legs.
 */
export interface ModelAnatomy {
  /** Open compartments seen from the front, inside its frame. */
  compartments?: {
    count: number;
    /** As a grid, when they line up: how many across and how many high. */
    across: number;
    high: number;
    /** Each one's size, the typical, in metres. */
    width: number;
    height: number;
    /** Which part of the front they take: all of it, or one side or the middle. */
    span: 'whole' | 'left' | 'middle' | 'right';
  };
  /** Glass the front shows, and where. */
  glass?: GlassPlace[];
  /** Stands on slender legs rather than on a base or a plinth: how far its body is clear of the floor. */
  legs?: {clearance: number};
}

export type GlassPlace = 'across' | 'left' | 'middle' | 'right' | 'upper' | 'lower';

/**
 * A model's form as stored with it: the reading, and the size and turn the
 * model was fitted to when it was read, and which reading it is, so that a
 * piece resized or turned, or a better reading, is read again.
 */
export interface StoredAnatomy {
  form: ModelAnatomy;
  width: number;
  depth: number;
  height: number | null;
  turn: number;
  version: number;
}

/**
 * The styles models come in: the one a product page publishes, the maker's
 * own; one made from the photo in straight lines and flat colours, the style
 * they are made in now; or TripoSR's own surface, offered for making again.
 */
export type ModelStyle = 'product' | 'outline' | 'reconstruction';
export const MODEL_STYLE: ModelStyle = 'outline';

/**
 * What the model tool is told a piece is, for simplifying it: a case (its box
 * and the compartments its photo shows), a box, a round thing, or anything else.
 */
export type ModelForm = 'general' | 'case' | 'box' | 'round';

/**
 * How the 3D views draw the pieces: as boxes with their product photo on,
 * as the shapes of their types in their own colours, or as their 3D models
 * where they have them (the shapes elsewhere).
 */
export type ItemDisplay = 'photo' | 'shape' | 'model';

/** Raw shape returned by the desktop collector over IPC. */
export interface CollectedProduct {
  url: string;
  finalUrl: string;
  name: string | null;
  price: ItemPrice | null;
  dimensions: Partial<ItemDimensions>;
  dimensionEvidence: DimensionEvidence;
  dimensionConfidence: DimensionConfidence;
  imageUrl: string | null;
  imageFile: string | null;
  description: string | null;
  /** What the product is, to match it across vendors: from the page's declared data, else its spec rows. */
  identity?: ProductIdentity;
  /** What the page says about its light, each field null when the page does not give it. */
  lighting?: CollectedLighting;
  sources: Record<string, string>;
  collectedAt: string;
  browserChannel: string | null;
}

/** The reader's answer for a page: a field is null when the page does not state it. */
export type CollectedLighting = {[K in Exclude<keyof ItemLighting, 'readAt'>]?: ItemLighting[K] | null};

/** A product's brand, manufacturer part number, barcode, the vendor's own article number, and stock. */
export interface ProductIdentity {
  brand: string | null;
  mpn: string | null;
  gtin: string | null;
  sku: string | null;
  availability: 'in_stock' | 'out_of_stock' | 'preorder' | 'unknown' | null;
}

/** Whether a project's list is shared as a wishlist feed, and where. */
export interface WishlistFeedState {
  shared: boolean;
  /** Its address on this computer, while it is served; secret, as it opens the list. */
  url: string | null;
  running: boolean;
  /** Why the server did not start, if it did not. */
  error: string | null;
  feedId: string;
}

/** One project published for viewing, and how its last upload went. */
export interface PublishedProject {
  id: string;
  /** The name the viewer shows it by. */
  name: string;
  /** pending: goes up shortly; signin: waits for a Google Drive sign-in; error: the last try failed, tried again later. */
  state: 'pending' | 'publishing' | 'published' | 'signin' | 'error';
  error: string | null;
  publishedAt: string | null;
  renders: number;
  /** Media it names that are not on this computer, so not published. */
  missing: number;
  /** Its address in the viewer. */
  url: string;
}

export interface ViewerPublishStatus {
  account: {client: boolean; clientProject: string | null; signedIn: boolean; email: string | null};
  viewerUrl: string;
  /** The Drive folder to share with the people who may look, once it is made. */
  folderUrl: string | null;
  projects: PublishedProject[];
}

export interface ViewerPublishBridge {
  status: () => Promise<ViewerPublishStatus>;
  chooseClient: () => Promise<ViewerPublishStatus>;
  signIn: () => Promise<ViewerPublishStatus>;
  signOut: () => Promise<ViewerPublishStatus>;
  publish: (projectId: string, name: string) => Promise<ViewerPublishStatus>;
  publishNow: (projectId: string) => Promise<ViewerPublishStatus>;
  unpublish: (projectId: string) => Promise<ViewerPublishStatus>;
  openLink: (which: 'viewer' | 'folder') => Promise<void>;
}

/** A product a shop's page links to: its address, and the link's own text, which often gives its size. */
export interface ShopLink {
  url: string;
  text: string;
}

/** Whether Blender is here to render the still pictures with, and which. */
export interface BlenderStatus {
  ready: boolean;
  path: string | null;
  version: string | null;
  /** Chosen in the app, fetched by it, or found on this computer. */
  source: 'chosen' | 'own' | 'found' | null;
  /** The version the app fetches, and how much that downloads. */
  fetches: string;
  download: number;
  /** 'install' or 'render' while one is under way, any other label for something else, null when idle. */
  busy: string | null;
}

/** What Blender is doing: a download's or a picture's progress, a step, a line said. */
export interface BlenderEvent {
  kind: 'install' | 'render';
  event: 'progress' | 'step' | 'log';
  /** The job, for a picture. */
  key?: string;
  step?: string;
  done?: number;
  total?: number;
  /** A picture's pass of all of them. */
  pass?: number;
  passes?: number;
  message?: string;
}

/** Where a still is seen from, as its scene says it (src/blender/scene.ts). */
export interface BlenderSceneCamera {
  x: number;
  y: number;
  eye: number;
  heading: number;
  pitch: number;
  ortho?: number;
  /** The room it stands in; none for the dollhouse. */
  room?: string | null;
}

export interface BlenderBridge {
  status: () => Promise<BlenderStatus>;
  install: () => Promise<BlenderStatus>;
  choose: () => Promise<BlenderStatus>;
  render: (request: {
    scene: unknown;
    shapes: {file: string; bytes: Uint8Array}[];
    passes?: ('full' | 'index' | 'base' | 'items' | 'shadows')[];
    samples?: number;
    kind?: string;
    /** The project it is for: the still is kept with it (electron/projectRenders.cjs). */
    project?: string;
  }) => Promise<{key: string; cached: boolean; files: string[]}>;
  /**
   * What is kept for a request, without rendering: its own still's key, or null and
   * the stills of the same flat as it is from other places, each with its camera.
   */
  kept?: (request: {
    scene: unknown;
    shapes: {file: string; bytes: Uint8Array}[];
    passes?: ('full' | 'index' | 'base' | 'items' | 'shadows')[];
    samples?: number;
    project?: string;
  }) => Promise<{key: string | null; files: string[]; near: {key: string; files: string[]; camera: BlenderSceneCamera}[]}>;
  /** A kept still taken for a view near it, so it is kept among the newest. */
  seen?: (key: string, project?: string) => Promise<void>;
  /** A still's scene as a .blend, saved where the person says; Blender makes it from the still's job the first time. */
  saveBlend?: (key: string, name: string) => Promise<{saved: boolean; bytes?: number}>;
  /** A site rendered by site.py (src/sites/blenderSite.ts makes `site`). */
  renderSite?: (request: {site: unknown; samples?: number}) => Promise<{key: string; cached: boolean; files: string[]}>;
  stop: () => Promise<boolean>;
  onEvent: (listener: (event: BlenderEvent) => void) => () => void;
}

/**
 * Which AI calls go where (BLOK.CLAUDE-ROUTE): the setting "Use Claude Code's sign-in", on unless switched off, and
 * what is here of Claude Code, by existence only. Nothing of a sign-in or a key is in it.
 */
export interface AiRoutes {
  useClaudeCode: boolean;
  /** The `claude` program is on PATH; its sign-in file is there (never opened). */
  claudeCode: {program: boolean; signIn: boolean};
  /** The model each task is asked of through Claude Code. */
  models: Record<string, string>;
  /** The AI log, under the data folder. */
  log: string;
}

/** One field of an own key's entry (AICP.AI-KEYS, electron/ai/keys.cjs): never a key, only whether it is set and from where. */
export interface AiKeyField {
  name: string;
  label: string;
  /** A key: typed in, never shown back. */
  secret: boolean;
  required: boolean;
  placeholder: string | null;
  /** A choice of fixed values (the OpenAI-compatible presets), each with its label. */
  choices: {id: string; label: string}[] | null;
  /** The variables it is read from, in turn: they win over what is saved. */
  variables: string[];
  /** The variable it came from now, if one did. */
  variable: string | null;
  /** Where its value came from now: a variable, the locked file (a key), the settings (the rest), or nowhere. */
  source: 'variable' | 'file' | 'settings' | null;
  /** Whether it has a value now, a key saved in the locked file while it is locked included. */
  set: boolean;
  /** A plain field's value; always null for a key. */
  value: string | null;
  /** A key saved in the open file: its last four characters, to tell one from another. */
  ends: string | null;
}

/** One entry of the own keys: a route the AI calls can take (or Street View's key), as Settings shows it. */
export interface AiKeyEntry {
  id: string;
  label: string;
  /** Whether it is an AI route in the order; Street View's key is not. */
  route: boolean;
  /** Ready, its key in the locked file while that is locked, set but lacking a field, or not set at all. */
  state: 'ready' | 'locked' | 'incomplete' | 'not-set';
  /** What an incomplete entry lacks, in words. */
  lacking: string | null;
  /** Where its key is made, in words. */
  keyNote: string;
  /** What the service does with what is sent to it: for the person to judge before client data goes there. */
  dataNote: string;
  fields: AiKeyField[];
}

/** The own keys, as the page is shown them: never a key. */
export interface AiKeysState {
  /** What the app's own variables start with ('AICP' reads AICP_ANTHROPIC_API_KEY). */
  envPrefix: string;
  /** The locked file in the data folder: whether it is there, and open now. */
  file: {exists: boolean; unlocked: boolean};
  /** "Not now" was chosen: until the app is closed, calls go on without the file. */
  notNow: boolean;
  /** The routes' ids in the order they are asked in, after Claude Code's sign-in. */
  order: string[];
  entries: AiKeyEntry[];
}

/** What a change to the own keys answers: their state now, and what went wrong, in words to show. */
export interface AiKeysAnswer {
  state: AiKeysState;
  error?: string;
}

/** A call that wants the locked file opened: which task, for which route. */
export interface AiKeysWanted {
  task: string;
  route: string;
  label: string;
}

/** What a report is about: a project or a site, or a reading in a new one's dialog (the last that failed, without a job). */
export type ReportRequest = {kind: 'project' | 'site'; id: string} | {kind: 'plan-reading' | 'site-reading'; jobId?: string | null};

export interface ModelToolStatus {
  /** Whether the model tool is with this copy of the app. */
  tool: boolean;
  /** Whether its weights are on this machine, or would be fetched first. */
  weights: boolean;
  /** Roughly how many bytes a first fetch downloads. */
  download: number;
  /** What it is doing now, if anything. */
  busy: 'fetch' | 'make' | null;
}

/** One of the model tool's reports, as it goes; or the queue's own, while it reads a product page. */
export interface ModelToolProgress {
  kind: 'fetch' | 'make' | 'page';
  event: 'step' | 'log' | 'done' | 'error';
  step?: string;
  file?: string;
  bytes?: number;
  total?: number;
  message?: string;
}

/** The tokens an image call was billed as, as the provider reports them. */
export interface RenderUsage {
  input: number;
  output: number;
  /** Reasoning tokens, billed as output, for models that think. */
  thinking: number;
  /** Input split by kind, e.g. {text: 820, image: 258}. */
  inputByKind: Record<string, number>;
  outputByKind: Record<string, number>;
}

/** The Gemini key's state (electron/settings.cjs): never the key, which comes from the environment or the open keys' file. */
export interface AiKeyConfig {
  hasKey: boolean;
  /** The environment variable the key is read from, for the screens to name. */
  keyVariable: string;
  model: string | null;
  baseUrl: string | null;
}

export interface StreetViewConfig {
  hasKey: boolean;
  /** The environment variable the Google Maps key is read from, for the screen to name; Settings can keep one too. */
  keyVariable: string;
  /** Billable tile requests made since the app started. */
  tileRequests: number;
}

export type StreetViewLookup =
  | {
      found: true;
      panoId: string;
      lat: number | null;
      lng: number | null;
      date: string | null;
      copyright: string | null;
    }
  | {found: false; reason: string};

export interface StreetViewTiles {
  panoId: string;
  width: number;
  height: number;
  tileSize: number;
  /** Compass bearing of the panorama's centre column. */
  heading: number;
  /** Compass bearing the street runs along, from the links to the next panoramas. */
  streetHeading: number;
  date: string | null;
  copyright: string | null;
  tiles: Array<{x: number; y: number; mimeType: string; data: Uint8Array<ArrayBuffer>}>;
}

