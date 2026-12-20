# Changelog

## Unreleased

RS Bútor (rs.hu) is a store items are added from (BLOK.STORES.HU-FURNITURE.MAKE).

- `electron/scraper/shops.cjs`: `RS`, its product page's reader. Name and
  photo come from its og tags through the general ladder; the reader adds the
  sale price in large type (never the struck-through one) and the size of its
  "Méretek" rows, each measure named ("Szélesség: 160 cm"; a bed's
  "Hosszúság" beside a width is its depth), else its "Méret:" line, which the
  shop writes wide × high × deep. Both stand over a size the ladder parsed.
  `applyShopReading` puts a shop's price where the ladder found none or only
  guessed one off the layout.
- `isSiteDown` and `siteDownMessage`: a shop's own "the site is being updated"
  page in place of the product is said plainly, as a bot check is.
- `electron/scraper/shopSizes.cjs`: a bundled size recipe for `rs.hu`.
- `electron/vendors/store.cjs`: RS Bútor among the presets, for a home, link
  only: its search and lists are drawn by script, with no address of their
  own. A vendor list made before it gets it once.
- `test/electron/shopRs.test.ts`, on four saved and trimmed product pages.

XXXLutz (xxxlutz.hu), Mömax (moemax.hu) and Möbelix (moebelix.hu), one
platform, are stores items are added from, and their bot check is put on
screen for the user to pass himself (BLOK.STORES.HU-FURNITURE.XXXL-GROUP).

- `electron/scraper/shops.cjs`: `XXXLUTZ`, `MOMAX` and `MOBELIX`, one reader
  for the group. It gives the page's heading as the name (a group's JSON-LD
  may name it "undefined ..."), the price shown for the page's own product
  (never the struck-through one), and the whole piece's size from the size
  line of its "Általános leírás", "Általános jellemzők" or "Méret" section
  ("szélesség/magasság/mélység: 188,8/86,5/44 cm"; Mömax's "hosszúság/
  szélesség/magasság" gives the length as the depth), else a corner sofa's
  "sarokméret" (the longer side as the width), else a size line elsewhere on
  the page that names two measures or more, else the width, height and depth
  its JSON-LD gives the page's own variant. A part's size ("ülés szélessége")
  and a package's ("Csomag 1: ...") are never read. `xxxlSizeLine` reads one
  line. `applyShopReading` puts a shop's name over the ladder's, and a sale
  price over any. Each reader may say `botCheck: 'user'`.
- `botCheckNotPassedMessage`: what is said when the check put on screen was
  not passed within its time, or its window was closed.
- `electron/scraper/browser.cjs`: `letUserPass` brings the collector's parked
  window on screen over a page that shows a bot check, waits up to three
  minutes (`PASS_TIMEOUT_MS`) until the page has been clear twice running
  (`waitForPass`), and parks the window again. Nothing on the check is
  touched; a headless collector has no window, so it says the bot check as
  before.
- `electron/scraper/index.cjs`: `fetchItem` takes `showBotCheck`; with it, a
  bot check from a shop whose reader says `botCheck: 'user'` is put on screen
  rather than failed, and the page is read once it is passed.
- `electron/modules/items.cjs`, `src/types/bridge.ts`: `items.collect` passes
  `showBotCheck` on (never on a size refresh). The items panel's paste-add and
  the flooring card ask for it.
- `electron/vendors/store.cjs`: the three among the presets, for a home, link
  only: each one's robots.txt forbids its search pages (`/s/`) to every robot.
  A vendor list made before them gets them once.
- `test/electron/shopXxxl.test.ts`, on seven saved and trimmed product pages:
  six of XXXLutz and Mömax saved on 17 Dec, and a Möbelix chest of drawers
  saved in the live check of 20 Dec, which read one product page of each shop
  through the collector's browser with no bot check shown.

## 0.4.2

0.4.1 broke the type check of an app that fills in `ProjectParts`
(AICP.SPLIT.LIB4.FIX1); use 0.4.2 in its place.

- `projects/parts`: `reviveParts` and `newParts` cast their result to
  `ProjectParts` again. The 0.4.1 clean-up dropped the casts as needless,
  which they are while `ProjectParts` is empty, but in BLOK.AI, which adds its
  kitchen, doors and lamps to it, `tsc` failed on both lines.

## 0.4.1

The floor plan tool's regression set has a case of its own again, and the
lint clean-up (AICP.SPLIT.LIB.SKINNER-CLEAN, AICP.SPLIT.LIB4.FIX1); nothing a
running app can tell apart.

- `python/floorplan/regress/cases/sample-flat`: a flat case made from a
  made-up sheet that `python/floorplan/regress/sample_sheet.py` draws (flat
  B204, read as A101: two bedrooms, a hall, a bathroom, a kitchen open to the
  living room, a balcony; doors, windows and fittings with their tags). No
  real building, drawing number or address is in it.
- `npm run regress` in blok-core's own checkout (`build/regress.mjs`).
  `<PREFIX>_FLOORPLAN_VENV` (`BLOKCORE_FLOORPLAN_VENV` here,
  `BLOKAI_FLOORPLAN_VENV` in BLOK.AI) names the floor plan tool's Python
  environment where the per-machine folder has none.

- `tsconfig.json` says `strict` (TypeScript 7 already assumed it) and
  `allowJs` (the specs type what they `require` from `electron/*.cjs`).
- The interfaces in `types/bridge`, `types/items`, `types/vendors`,
  `ui/hooks/useItems` (`UseItemsResult`), `ui/hooks/useModelQueue`,
  `ui/hooks/useProductAppearance`, `ui/hooks/useWallEdits`,
  `ui/streetview/useStreetView`, `ui/workspace/extensions` and
  `projects/autosaver` (`Autosaver`) declare their functions as properties
  (`save: (id) => void`), not methods (`save(id): void`). The same shapes, but
  checked strictly, so an implementation with a narrower parameter type is now
  an error.
- `BlenderStatus.busy` is `string | null` (it was `'install' | 'render' |
  string | null`, the same set).

## 0.4.0

The desktop app, moved out of BLOK.AI: the Electron main process as
CommonJS (`electron/*`), the floor plan tool and the model tool as Python
source (`python/*`) and the build scripts (`build/*`). An app now writes a
main.cjs that registers its identity and its own modules and starts the
library's shell (README, The desktop app's main process).

- The shell (`electron/shell.cjs`): `registerModule({id, bridge, setup,
  protocol, reports, toolSets, beforeWindow, ready, quit})` and
  `start({appDir, distDir?, devServerUrl?, mcpLauncher?,
  backgroundColor?})`. The preload is built from the modules' bridges
  (`electron/preload.cjs`, `electron/bridgeSpec.cjs`); `libraryModules()`
  names the library's own: the app, AI, Blender, diagnostics, items, MCP,
  models, plan documents, projects, Street View and vendors
  (`electron/modules/*`).
- Moved: settings, diagnostics, the data folder, projects, plan documents,
  project renders, the AI routes with Claude Code, image generation and the
  vision reader (`electron/ai/*`), Blender with its jobs, models and product
  models, the scraper (`electron/scraper/*`), the vendors
  (`electron/vendors/*`), Street View, and the MCP server with its protocol,
  bridge and tools (`electron/mcp/*`). Their tests moved with them
  (`test/electron/*`); the shop sizes and vendor catalogue tests skip
  without the app's shop teacher or pdfjs-dist.
- Registries for an app's own parts: `registerStepFolder` (plan documents:
  a folder of the app's floor plan steps), `registerScript` and
  `addScriptHelper` (Blender scripts and the files beside them),
  `registerJobKind` (a kind of Blender job folder), `registerReportKind` (a
  kind of reading in a diagnostics report) and `registerToolSet` (MCP
  tools). `createTools(ctx, sets)` gives the library's tools, then each
  set's in the order they were registered; a module's `toolSets` are
  registered in the window and in `--mcp` mode alike.
- App identity: `about`, `envPrefix` and `legacy: {folders, envPrefixes}`
  join the fields, and the main process reads them through
  `electron/identity.cjs` (`env(name)` reads the app's setting and those of
  its earlier names; `legacyFolders()`). The AI routes' `systemPrompt()`
  names the app.
- `electron/mcp/stdio.cjs` `launch({root, name})` starts the desktop's MCP
  server over stdio, from the sources or from the packed app.
- Blender's `render.py` changed, so each saved still renders once more.
- The floor plan tool (`python/floorplan`): the runner with a command
  registry (`runner.register_command`), sheetdump, layers, stages,
  placement and the plan derivation. An app's steps are the `*_steps.py`
  of a folder it names in `FLOORPLAN_STEPS`; the frozen tool has them
  bundled in. `run.ps1 -Machine <folder>` puts the Python environment in
  the app's own machine folder.
- The regression harness (`python/floorplan/regress`) with a kind and
  command registry and the flat case's builder (`flatcase.py`), but no
  cases: an app keeps its own, made-up samples only, and adds kinds in
  `regress/*_cases.py`.
- The model tool (`python/model-from-photo`).
- The build scripts (`build/*`): the desktop build with the 7-Zip guard,
  the Python freeze of the library's tool and the app's steps into one
  bundle, the notices (an app adds its own sections), the regression and
  test runners and the pre-push hook. They read the `blokCore` part of the
  app's package.json: `identity`, `floorplanSteps` and `notices`.
- Exports `./electron/*` and `./build/*`; `build/vite-licenses.d.mts` types
  the licences plugin. Optional peers: `@gltf-transform/core`,
  `@gltf-transform/extensions` and `pdfjs-dist`.
- Stayed in BLOK.AI: the designer, the viewer, the sites and their floor
  plan steps, the climate and the plants.

## 0.3.1

The workspace and the views that waited on seams, moved out of BLOK.AI, with
a workspace extensions registry and an app identity registry.

- App identity (`app/identity`, React-free so a desktop main process can read
  it too): `registerAppIdentity({name, appId, dataFolder, icon, title,
  mcpName, port, tagline?})`, `appIdentity()` (throws when none is
  registered) and `hasAppIdentity()`. The shell (`ui/App`) takes its title
  from it and has no `title` prop any more; the workspace and the project
  list name the window and their header from it.
- Workspace extensions (`ui/workspace/extensions`,
  `registerWorkspaceExtension`): an app's own parts of the workspace, each an
  extension with any of these slots: `stage` (a hook run on each render, in
  the `plan` phase before the wall edits or the `walls` phase after them,
  that may change the plan, gives the project parts it saves and provides
  its value to the views through its `Provider`), `tabs` (views beside the
  plan and the 3D view), `panels` (side panels), `toolbarButtons`,
  `dialogs`, `itemCardSections` (on a selected piece's card: `care`,
  `model`, `afterModel`), `itemsPanelCards`, `inspectorCards` (in a room's
  inspector), `usePlanFixtures` (how the plan draws the fixtures an app part
  stands for), `useScene` (the scene parts of the 3D views and fields of a
  Blender still's input), `useProjectList` (a tile, cards, an overlay and a
  dialog in the project list) and `rebuildDesign`. Readers flatten each slot
  across the extensions in the order they were registered; a second
  registration of an id replaces the first. Register them once, before the
  first render: the workspace calls the stages' hooks in that order.
- Moved: the workspace (`ui/Workspace`), the floor plan and the derived plan
  layers (`ui/plan/FloorPlanSVG`, `ui/plan/DerivedPlanLayers`), the
  isometric view, the room inspector and the room visualiser
  (`ui/IsometricView`, `ui/RoomInspector`, `ui/RoomVisualiserModal`), the
  items panel with its model card (`ui/items/ItemsPanel`,
  `ui/items/ItemModelCard`), and the project list with its cards, the new
  project from plan documents, the item mode switch and the publish dialog
  (`ui/projects/*`). Their tests moved with them.
- The scene builders take `readonly ScenePart[]`.
- Stayed in BLOK.AI, registered there as extensions: the fitted kitchen and
  its picker, the doors, the lamps, the garden with its climate, the
  designed and drawn pieces, the blueprints, the pot planting and the sites
  (BLOK.AI's own domain, and the sites until AICP takes them). Also stayed:
  the walkthrough (a tab) and the drawn-piece card, for good; the day light
  panel, which belongs to the walkthrough and the lamps; and the mascot
  greeter, which is BLOK.AI's own character (a project list section).

## 0.3.0

The views, the project store and the page side of the MCP core, moved out of
BLOK.AI. The package now ships TSX: React 19, react-dom and lucide-react join
three as peer dependencies; the app sets Tailwind's `@source` and Vite's
`optimizeDeps.exclude` (README, Settings an app needs).

- UI (`ui/*`): the plan layers (structure, services, guides, wall edits, the
  derived plan source), the 3D room view, the item list, layer, lighting and
  model queue cards, compare and diagnostics, the pickers, the Blender still
  panel and the dollhouse overlay; hooks
  (`ui/hooks/*`), Blender helpers (`ui/blender/*`: `useBlender`, the sheet,
  the overlap, `dollhouseCamera`) and Street View (`ui/streetview/*`).
- The shell (`ui/App`) with a project kinds registry (`projects/kinds`,
  `registerProjectKind`): it opens a project in the view its kind registered.
- Projects: the format, the browser and desktop stores, the store picker
  (`projects/index`), autosave, bootstrap and floor plans. A parts registry
  (`projects/parts`, `registerProjectPart`) stores an app's own parts of a
  project: revive, empty, media, the desktop save, the plan they change.
- `registerBlenderScene` (`ui/blender/builder`): `useBlender` renders a scene
  the app builds; `BlenderSceneInput` takes an app's own parts by module
  augmentation.
- The MCP page side (`mcp/core`, `mcp/changes`): a project read, items made and
  changed, compare and render prompts, for an app's server to bundle.
- `types/bridge`: the desktop bridge the library uses, as a global
  `Window.desktop`.
- Stayed in BLOK.AI for now, because they still use its kitchen, doors,
  lamps, plants, designs, blueprints or sites, which need seams first: the
  workspace, the floor plan, the derived plan layers, the isometric view, the
  room inspector and visualiser, the day light panel, the items panel with its
  model card, and the project list and cards. The walkthrough and the
  drawn-piece card stay for good.

## 0.2.1

- `itemListCsv`: a text field starting with `=`, `+`, `-`, `@`, a tab or a
  carriage return gets a single quote in front, so a spreadsheet keeps a
  scraped name, vendor or link as text instead of running it as a formula
  (CWE-1236). Amounts stay numbers.
- Comments: neutral examples for the storey height note and the drawing
  number (`PlanSource.sheet`).
- `renderPrompt`: unused imports and a constant removed; the qualifier lists
  filter with a type guard instead of a cast.

## 0.2.0

The items core, the sunlight, the render prompts and the 3D scene, moved out of
BLOK.AI.

- Items: `itemCategories` (the home's types built in, the classifier),
  `itemForm`, `itemListCsv`, `modelQueue`, `designModel`.
- A catalogue registry: `registerCatalogue` adds an app's list of types
  (BLOK.AI's workplace list), with the ones it hangs on a wall, fixes to the
  ceiling or lights with. `INDUSTRIAL_CATEGORIES` is now empty until one is
  registered.
- `plantLookup` (`registerPlants`): where a planted pot's plant is looked up.
- Surroundings and light: `environments`, `sunlight`, `sunExposure`, and
  `types/climate` (the weather at a place, a plant's light need).
- Rendering: `renderPrompt`.
- `blok-core/three/*`, the 3D scene: `buildApartmentScene`,
  `buildModelScene`, `buildRoomScene`, `itemObject`, `itemShapes`
  (`registerForms`), `modelAnatomy`, `mounting`, `walls`, `ceilings`,
  `balustrade`, `surroundings`, `sunlight`. three 0.186 is a peer
  dependency.
- `three/sceneParts`: what an app draws into a scene besides (a kitchen, the
  doors) is passed as `parts`; the builders no longer take `kitchen` and
  `doors`.
- `applySunlight` takes how bright the daylight and the sun are shown
  (`DaylightShown`) rather than the app's exposure type; `LAMP_GLOW` is in
  `three/itemObject`.
- Tests: every exported module loads and imports nothing outside the package;
  a contract test registers a sample catalogue, forms, plants and scene parts.

## 0.1.0

The first release: BLOK.AI's plan model, moved out of the app as it was.

- Types: `floorplan`, `items`, `project`, `planDocuments`, `ceilings`,
  `flooring`, `guides`, `surroundings`, `terrace`, `vendors`.
- The plan core: `floorplanData`, `startingPlan` and the sample flat,
  `planScale`, `openings`, `closingWalls`, `wallEdits`, `guides`,
  `footprints`, `fixtures`, `ceilings`, `terrace`, `viewLayout`, `navigation`,
  `activeProject`.
- Items: `itemGrouping`, `offers`, `attachments`, `compare`, `promptLayout`,
  `renderUsage`, `productImage`, `shops`, `aiRoutes`.
- Projects: `planModel`, `planDocumentRoles`, `planRevision`.
- `ProjectParts`, the seam an app fills in with its own parts of a project.
- `window.desktop`'s type (`DesktopBridge`) is left to the app.
