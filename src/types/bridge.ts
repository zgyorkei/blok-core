/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the desktop app's main process offers the page (electron/preload.cjs), as
 * `window.desktop`. What an app adds of its own (BLOK.AI: sites, climate, plants, designs) it adds to
 * `DesktopBridge` by module augmentation of `blok-core/types/bridge`.
 */

import type {ProductsBridge, VendorsBridge} from './vendors';
import type {ItemChange} from '../mcp/changes';
import type {
  DeriveProgress,
  DeriveRequest,
  DeriveResult,
  PageReading,
  PickedDocument,
  Prepared,
  ReaderId,
  ReaderInfo,
  ScanChoices,
  TrialResult,
  VectorChoices,
} from './planDocuments';
import type {
  AiKeyConfig,
  AiKeysAnswer,
  AiKeysState,
  AiKeysWanted,
  AiRoutes,
  BlenderBridge,
  CollectedProduct,
  Item,
  ItemMode,
  ModelForm,
  ModelStyle,
  ModelToolProgress,
  ModelToolStatus,
  RenderUsage,
  ReportRequest,
  ShopLink,
  StreetViewConfig,
  StreetViewLookup,
  StreetViewTiles,
  ViewerPublishBridge,
  WishlistFeedState,
} from './items';

/** Some of the open project's fields another program sets (the bridge's `project.apply`), for the window to take. */
export interface McpApplyRequest {
  requestId: string;
  projectId: string;
  /** Each field by its name in the project's file, with its whole value as the file keeps it (`{lamps, doors, kitchen}` in BLOK.AI). */
  fields: Record<string, unknown>;
}

/** The window's answer to an apply: the fields it took and saved, or why it took none (or, past the first part, why it stopped). */
export type McpApplyAnswer = {ok: true; fields: string[]} | {ok: false; error: string};

/** What a save names for the guard on two writers: the project's updatedAt the page last had, and the page's own id. */
export interface SaveGuard {
  expect?: string;
  writer?: string;
}

export interface DesktopBridge {
  isElectron: boolean;
  platform: string;
  /** This build's version, e.g. 2026.1019.1530; absent before builds had their own. */
  appVersion?: () => Promise<string>;
  /** Reports on a reading, a project or a site, to look over and save; and the app's log folder (electron/diagnostics.cjs). */
  diagnostics?: {
    /** The report, and the prompt for a coding agent as it is copied here: with the drawing's whole paths on this computer. */
    report: (request: ReportRequest) => Promise<{name: string; text: string; prompt: string}>;
    save: (text: string, name: string) => Promise<{saved: boolean; name?: string}>;
    showLogs: () => Promise<string>;
  };
  versions: {chrome: string; electron: string; node: string};
  items?: {
    /**
     * Reads a product page. `showBotCheck`: the user pasted this link just now, so a bot check he can pass himself
     * (the XXXLutz group's shops) is put on screen for him to pass instead of failing the read.
     */
    collect: (url: string, options?: {headless?: boolean; skipImage?: boolean; showBotCheck?: boolean}) => Promise<CollectedProduct>;
    mediaUrl: (file: string) => string;
    /**
     * Stores a picture the page made from a product photo, its cut-out, in the
     * media folder under `file`, which must end in "-cutout.png".
     */
    saveMedia?: (file: string, data: Uint8Array) => Promise<{file: string}>;
    /** The other sizes a product's page links to, each with its link text. */
    otherSizes?: (url: string) => Promise<ShopLink[]>;
    /** What the shop's own search finds for some words, from one of its product pages. */
    searchShop?: (url: string, query: string) => Promise<ShopLink[]>;
    /** The product links on a listed shop's search results; `product` is the pattern its product pages' paths follow. */
    searchResults?: (resultsUrl: string, product: string) => Promise<ShopLink[]>;
  };
  ai?: {
    getConfig: () => Promise<AiKeyConfig>;
    /** The model and the endpoint; the key is not set here: it comes from the environment or the own keys. */
    setConfig: (patch: {model?: string; baseUrl?: string}) => Promise<AiKeyConfig>;
    generateRoomImage: (request: {
      prompt: string;
      referencePng: string | null;
      /** Pictures from the media folder sent after the blockout, each with what it shows. */
      references?: {label: string; file: string}[];
      /** The picture's shape, the blockout's, as the image model names it: "16:9". */
      aspectRatio?: string;
      /** A Blender still to start from instead, by its job key; its reference sheet, a PNG data URL, goes with it in place of the references. */
      blenderJob?: string;
      sheetPng?: string;
    }) => Promise<{
      file: string;
      mimeType: string;
      /** The model that made it; absent from builds before this was reported. */
      model?: string;
      usage?: RenderUsage | null;
    }>;
    /** A picture, a PNG data URL, onto the system clipboard: the 3D render a prompt is written for, to paste with it. */
    copyImage?: (dataUrl: string) => Promise<boolean>;
    /** Which AI calls go where (electron/ai/appAi.cjs): the setting, and whether Claude Code is here. */
    getRoutes?: () => Promise<AiRoutes>;
    setRoutes?: (patch: {useClaudeCode: boolean}) => Promise<AiRoutes>;
    /** The own keys (AICP.AI-KEYS, electron/ai/keys.cjs): each entry's state and fields, never a key. */
    getKeys?: () => Promise<AiKeysState>;
    /** Opens the locked keys' file with the passphrase, or makes it with that passphrase where there is none. */
    unlockKeys?: (passphrase: string) => Promise<AiKeysAnswer>;
    lockKeys?: () => Promise<AiKeysState>;
    /** An entry's fields: a key goes into the locked file and never comes back (an empty one leaves the saved key). */
    saveKey?: (request: {id: string; values: Record<string, string>}) => Promise<AiKeysAnswer>;
    deleteKey?: (id: string) => Promise<AiKeysAnswer>;
    /** Deletes the locked keys' file: every saved key. */
    deleteAllKeys?: () => Promise<AiKeysAnswer>;
    /** One small call to the entry's service: whether it works, never the key. */
    testKey?: (id: string) => Promise<{ok: boolean; message: string}>;
    setKeyOrder?: (ids: string[]) => Promise<AiKeysState>;
    /** "Not now": until the app is closed, calls go on with the sign-in and the variables only. */
    keysNotNow?: () => Promise<AiKeysState>;
    /** A call wants the passphrase. Returns the way to stop listening. */
    onKeysWanted?: (listener: (request: AiKeysWanted) => void) => () => void;
  };
  /**
   * Project files in the app's data folder. Documents come back untyped: the
   * renderer checks everything it reads rather than trusting the file.
   */
  projects?: {
    list: () => Promise<Array<{id: string; document?: unknown; error?: string}>>;
    read: (id: string) => Promise<unknown>;
    create: (input: {
      name: string;
      items?: unknown;
      itemMode?: unknown;
      flooring?: unknown;
      balustrade?: unknown;
      surroundings?: unknown;
      ceilings?: unknown;
      guides?: unknown;
      /** An app's own parts of a project (ProjectParts), by key. */
      [part: string]: unknown;
      /**
       * An app's own parts that are not sent as named fields (sentOnCreate: false),
       * by key: the main process writes each as it is, so none is lost when a
       * project is made from another.
       */
      carried?: Record<string, unknown>;
      migratedFrom?: string;
      floorplan?: unknown;
      plan?: unknown;
    }) => Promise<unknown>;
    update: (
      id: string,
      patch: {
        name?: string;
        items?: unknown;
        itemMode?: unknown;
        flooring?: unknown;
        balustrade?: unknown;
        surroundings?: unknown;
        ceilings?: unknown;
        guides?: unknown;
        editedWalls?: unknown;
        vendorChoice?: unknown;
        /** An app's own parts of a project (ProjectParts), by key; the main process keeps each as it is told. */
        [part: string]: unknown;
      },
      /**
       * The guard on two writers (electron/projectStore.cjs update): the updatedAt the page last had and its own id. A
       * save that finds the file changed since by another is refused with a sentence to show; a rename or the item mode
       * alone is taken and answered `behind`. A bridge that guards by itself (BLOK.AI's Chrome app's) need not read it.
       */
      guard?: SaveGuard,
    ) => Promise<{updatedAt: string; behind?: boolean}>;
    updateSync: (
      id: string,
      patch: {
        items?: unknown;
        itemMode?: unknown;
        flooring?: unknown;
        balustrade?: unknown;
        surroundings?: unknown;
        ceilings?: unknown;
        guides?: unknown;
        editedWalls?: unknown;
        vendorChoice?: unknown;
        /** An app's own parts of a project (ProjectParts), by key; the main process keeps each as it is told. */
        [part: string]: unknown;
      },
      guard?: SaveGuard,
    ) => {ok: true} | {ok: false; error: string};
    duplicate: (id: string) => Promise<unknown>;
    remove: (id: string) => Promise<void>;
    export: (id: string) => Promise<
      | {canceled: true}
      | {canceled: false; filePath: string; mediaCount: number; missingMedia: string[]; documentCount?: number; missingDocuments?: string[]}
    >;
    import: () => Promise<
      | {canceled: true}
      | {
          canceled: false;
          document: unknown;
          mediaWritten: number;
          mediaReused: number;
          mediaRenamed: number;
          mediaSkipped: number;
          documents?: number;
          documentsSkipped?: number;
          /** Own parts of the project left out because their key was not a name or they were too large. */
          partsSkipped?: number;
        }
    >;
    /** Opens one of the plan documents the project was derived from. */
    openDocument?: (id: string, file: string) => Promise<void>;
  };
  /** A new project from plan documents, read by the floor plan tool. */
  planDocuments?: {
    pick: () => Promise<{canceled: boolean; documents: PickedDocument[]}>;
    prepare: (documentId: string, page: number, kind: 'vector' | 'scan') => Promise<Prepared>;
    findWalls: (prepId: string, metresPerPixel: number) => Promise<{wallsUrl: string}>;
    readers: () => Promise<ReaderInfo[]>;
    read: (prepId: string, reader: ReaderId) => Promise<PageReading>;
    trial: (prepId: string, choices: VectorChoices | ScanChoices) => Promise<TrialResult>;
    dropPrepared: (prepId: string) => Promise<void>;
    derive: (request: DeriveRequest) => Promise<DeriveResult>;
    cancel: (jobId: string) => Promise<void>;
    commit: (jobId: string, input: {name: string; plan: unknown; ceilings?: unknown; itemMode?: ItemMode}) => Promise<unknown>;
    onProgress: (listener: (progress: DeriveProgress) => void) => () => void;
  };
  /** 3D models made from product photos, by the model tool in the main process. */
  models?: {
    status: () => Promise<ModelToolStatus>;
    fetch: () => Promise<{weights: boolean}>;
    make: (request: {cutout: string; width: number; depth: number; form?: ModelForm; style?: ModelStyle}) => Promise<{
      file: string;
      style: ModelStyle;
      confident: boolean;
      /** Which making of its style it is; null for TripoSR's own surface. */
      version: number | null;
    }>;
    cancel: () => Promise<void>;
    onProgress: (listener: (progress: ModelToolProgress) => void) => () => void;
    /** The 3D model a product page publishes of its product, kept in the media folder beside its photo. */
    fromProductPage?: (request: {url: string; photo: string}) => Promise<
      {found: true; file: string; publisher: string; url: string; bytes: number} | {found: false}
    >;
  };
  /** Blender, which the still pictures are rendered in (electron/blender/). */
  blender?: BlenderBridge;
  /** Google Street View, fetched by the main process so the key stays there. */
  streetView?: {
    getConfig: () => Promise<StreetViewConfig>;
    lookup: (address: string) => Promise<StreetViewLookup>;
    panorama: (panoId: string, zoom?: number) => Promise<StreetViewTiles>;
  };
  /** A project's item list as a wishlist feed for BrickBudget, on this computer (electron/wishlistFeed.cjs). */
  feed?: {
    state: (projectId: string) => Promise<WishlistFeedState>;
    share: (projectId: string) => Promise<WishlistFeedState>;
    renew: (projectId: string) => Promise<WishlistFeedState>;
    unshare: (projectId: string) => Promise<WishlistFeedState>;
  };
  /** Projects published for viewing, through Google Drive (electron/viewer/publish.cjs). */
  viewer?: ViewerPublishBridge;
  /** The preferred vendors, app-wide (electron/vendors/store.cjs). */
  vendors?: VendorsBridge;
  /** One model looked for at the vendors a project ticks, and compared. */
  products?: ProductsBridge;
  /** An assistant's changes to the open project, from the MCP server (electron/mcp/). */
  mcp?: {
    setup: () => Promise<{command: string; args: string[]; env: Record<string, string>; packaged: boolean; dataFolder: string}>;
    workspace: (projectId: string | null) => void;
    onChange: (listener: (request: {requestId: string; projectId: string; change: ItemChange}) => void) => () => void;
    reply: (requestId: string, answer: {ok: true; item: Item | null} | {ok: false; error: string}) => void;
    /** A tool is about to read the project's file: save what waits first, then say so with `flushed`. */
    onFlush: (listener: (request: {requestId: string; projectId: string}) => void) => () => void;
    flushed: (requestId: string, answer: {ok: true} | {ok: false; error: string}) => void;
    /**
     * Another program sets some of the open project's fields that an app's part keeps (the bridge's `project.apply`: the
     * phone's lamps, doors and kitchen choice through the relay), each as the project's file keeps it: the window hands them
     * to its parts, saves, then says so with `applied`. Absent from a bridge made before blok-core 0.6.23, which takes none.
     */
    onApply?: (listener: (request: McpApplyRequest) => void) => () => void;
    /** The window's answer to `onApply`, once it has saved: the fields it took, or why it took none. */
    applied?: (requestId: string, answer: McpApplyAnswer) => void;
  };
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}
