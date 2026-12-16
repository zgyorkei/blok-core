# Changelog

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
