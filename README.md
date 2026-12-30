# blok-core

The shared plan model of BLOK.AI, a building planner: the
types of a floor plan, the items placed on it and the project that keeps them,
and the plain functions that work on them (scale, openings, walls closed and
edited, guides, footprints, fixtures, ceilings, the terrace edge, where things
are in a view, walking through the flat, rooms' totals, offers, comparing two
projects); the item types and how a piece is classified, the sunlight, the
prompts a render is asked with, and the 3D scene drawn with three.js; the
views, the workspace and the project store (React). Since 0.4.0 it is also the
desktop app around them: the Electron shell and its main process modules
(`electron/`), the floor plan tool and the model tool in Python (`python/`),
and the scripts that build, test and ship an app (`build/`). Any app that
plans on a floor plan can build on it.

The page side ships as TypeScript source, not built JavaScript. A consumer
compiles it with its own toolchain: Vite, esbuild, Vitest, tsx and TypeScript's
`tsc` (with `moduleResolution: "bundler"`) all read it as it is. The main
process side is CommonJS, run as it is by Electron and Node.

## Using it

Pin the commit a release tag points to, by GitHub's archive of that commit, as
a dependency in `package.json` (this one is v0.6.18):

```json
"dependencies": {
  "blok-core": "https://github.com/zgyorkei/blok-core/archive/410b66c364ec3a68c3affe11ded14574d5475bb2.tar.gz"
}
```

Pin the commit, not the tag (`archive/refs/tags/vX.Y.Z.tar.gz`): a tag is a
name that can be moved. A moved tag leaves the app's `package-lock.json` with
a sha512 that GitHub does not serve, and `npm ci` fails with EINTEGRITY (v0.6.14
and v0.6.15 were re-made before their first push, and three installs failed
that way). To move an app to a new release:

1. Push the release first. The commit must be on GitHub before an app pins
   it, or the install fails with a 404.
2. Take the full commit sha the tag points to, in this repository:

   ```bash
   git rev-parse vX.Y.Z^{commit}
   ```

   It is the same as the `^{}` line of `git ls-remote origin refs/tags/vX.Y.Z*`.
3. In the app, let npm write the pin, and the sha512 of GitHub's own bytes, into
   `package.json` and `package-lock.json`:

   ```bash
   npm install blok-core@https://github.com/zgyorkei/blok-core/archive/<full sha>.tar.gz
   ```

   Never compute that sha512 from a local `git archive`. Its bytes differ from
   GitHub's, so the lockfile would not match what GitHub serves.

Import it by path, one module at a time:

```ts
import {FloorPlanModel} from 'blok-core/types/floorplan';
import {APARTMENT_DATA} from 'blok-core/data/floorplanData';
import {revivePlan} from 'blok-core/projects/planModel';
import {buildModelScene} from 'blok-core/three/buildModelScene';
```

The 3D scene (`blok-core/three/*`) needs [three](https://threejs.org) 0.186,
a peer dependency: the app installs it, so there is one copy.

| Path | What is there |
| --- | --- |
| `blok-core/types/*` | `floorplan`, `items`, `project`, `planDocuments`, `ceilings`, `flooring`, `guides`, `surroundings`, `terrace`, `vendors`, `climate` |
| `blok-core/data/*` | `floorplanData` (the open plan, a live binding), `startingPlan`, `planScale`, `openings`, `closingWalls`, `wallEdits`, `guides`, `footprints`, `fixtures`, `ceilings`, `terrace`, `viewLayout`, `navigation`, `activeProject`, `itemGrouping`, `offers`, `attachments`, `compare`, `promptLayout`, `renderUsage`, `productImage`, `shops`, `aiRoutes`; items: `itemCategories` (the types and the classifier), `itemForm`, `itemListCsv`, `modelQueue`, `designModel`, `plantLookup`, `brandModels` (the built-in models of branded products), `applianceCatalogue` and `applianceThumbnail` (their menu, see [The appliance catalogue](#the-appliance-catalogue)); surroundings and light: `environments`, `sunlight`, `sunExposure`; rendering: `renderPrompt` |
| `blok-core/three/*` | The 3D scene: `buildApartmentScene`, `buildModelScene`, `buildRoomScene`, `sceneParts`, `itemObject`, `itemShapes`, `modelAnatomy`, `mounting`, `walls`, `ceilings`, `balustrade`, `surroundings`, `sunlight` |
| `blok-core/data/plans/sample.json` | The plan a new project starts on: a made-up two-bedroom flat |
| `blok-core/projects/*` | `planModel` (a stored plan checked before it is drawn), `planDocumentRoles`, `planRevision` |
| `blok-core/electron/*` | The desktop app's main process, CommonJS: see [The desktop app's main process](#the-desktop-apps-main-process) |
| `blok-core/build/*` | The build scripts, ES modules run by Node: see [The build scripts](#the-build-scripts) |

Comments that name `src/components/...` or `src/hooks/...` mean BLOK.AI's
own, and so do `electron/designer/`, `electron/sites.cjs` and
`electron/viewer/`; the rest of `electron/...` is this package's.

### An app's own parts of a project

`ProjectContent` (in `types/project`) holds what every app keeps of a project.
What only one app keeps, it adds to `ProjectParts` by module augmentation, in a
file of its own that its type check includes:

```ts
import type {Kitchen} from './kitchen';

declare module 'blok-core/types/project' {
  interface ProjectParts {
    kitchen: Kitchen;
  }
}
```

### What an app registers

The library knows a home's item types, and draws a plain plan. What an app
adds of its own it registers once, before anything asks (BLOK.AI does it in
`src/registrations.ts`, the first import of each entry and of its tests'
setup):

```ts
import {registerCatalogue} from 'blok-core/data/itemCategories';
import {registerForms} from 'blok-core/three/itemShapes';
import {registerPlants} from 'blok-core/data/plantLookup';

registerCatalogue({
  mode: 'industrial',
  categories: WORKPLACE_TYPES,      // CategoryDefinition[]
  wallMountable: ['boiler'],
  ceilingMountable: ['highBayLight'],
  lights: ['highBayLight'],
});
registerForms({vehicleLift: 'vehicleLift'}); // a 3D form of its own, rather than its plan symbol's
registerPlants((id) => myPlantCatalogue.get(id) ?? null);
```

- `registerCatalogue` adds a list of types: `classifyItem`, `getCategory`,
  `categoriesFor`, `typeGroups` and the `WALL_MOUNTABLE`, `CEILING_MOUNTABLE`
  and `LIGHT_CATEGORIES` sets then know them (`ITEM_CATEGORIES` and
  `INDUSTRIAL_CATEGORIES` are live bindings). Registering a list again
  replaces its types; a built-in type cannot be replaced.
- `registerForms` gives registered types a 3D form; without one a type is
  drawn in its plan symbol's.
- `registerPlants` says where a planted pot's plant is looked up, for its
  shape, colours and prompt; without it a plant is a plain one.

What the app draws into a 3D scene that the library does not know (BLOK.AI's
fitted kitchen and its doors) it passes to the scene builders as `parts`
(`three/sceneParts`): each part builds its own object, and may name the wall
openings it fills and the fixtures it stands for.

### Project parts, kinds and the Blender scene

An app's own parts of a project (above) are stored by the registry in
`projects/parts`: how each is revived from a file, what a new project starts
with, the media files it points at, what a desktop save sends of it, and how
it changes the plan it is drawn on.

```ts
import {registerProjectPart} from 'blok-core/projects/parts';

registerProjectPart<Kitchen>({
  key: 'kitchen',
  revive: reviveKitchen,          // the stand-in for a project from before it
  empty: () => EMPTY_KITCHEN,
  media: kitchenMedia,            // optional
  toSave: (kitchen) => ...,       // optional: what a desktop save sends
  plan: withKitchen,              // optional: the plan as the part changes it
  sentOnCreate: false,            // optional: not sent as a field when a project is made
});
```

A part the desktop main process has no field of its own for (any key it does
not write itself, such as a list of wall switches) is kept as it is in
`project.json` by a save, a copy, an export and an import, and by a create
that is given it (`carriedParts` in `projects/parts`, sent as `carried` for
the parts with `sentOnCreate: false`). The main process cannot see the
registry, so it takes such a field only under a plain name (letters and
digits, up to 40), up to 2 MB each and 8 MB in all; an import says how many it
left out (`partsSkipped`).

An export carries the media files a project points at (`referencedMedia`,
the same list in `projects/format` for the page and in
`electron/projectStore.cjs` for the main process): the items' photos, their
cut-outs and 3D models, the floors' pictures, the plan's derivation pictures,
the parts' files, and for a piece placed from a design (`item.design`, its id
and version) that version's blueprints, `design-<id>-v<n>-blueprint.pdf` and
`design-<id>-v<n>-cutlist.csv` (`designBlueprintFiles` in
`data/designModel`). Blueprints are made on request, so a design never opened
has none: they travel when they are there and are never listed as missing
(`optionalMedia`). An import writes them under the names its pieces give and
no others, and keeps this computer's file where one of that name is already
there.

The desktop's project files can be kept by a process without Electron too (a
local service that serves them to the app in a browser).
`electron/projectStore.cjs` has the format, the cleaning and the atomic writes,
and `createProjectStore(host)` takes what the desktop app gets from Electron:
the data folder (`dataFolder()`) and the Recycle Bin (`trashItem(dir)`) are
needed; the export folder (`documentsFolder()`), the save and open dialogs
(`showSaveDialog(win, options)`, `showOpenDialog(win, options)`, answered as
Electron's are), the opening of a plan document (`openPath(file)`) and the
sentence a refused save is told (`changedElsewhere`) are not. Give the store
with `provideProjectStore(store)` before anything requires
`electron/projects.cjs`, and every file that reaches the projects through it
(plan documents, renders, the assistants' bridge) gets that store.
`electron/projects.cjs` is the desktop app's store over Electron where none was
given.

Two programs can write the same project (the desktop app and the app in a
browser through such a service). A save names the `updatedAt` of the copy its
page has and the page's own id (`update(id, patch, {expect, writer})`); one
that finds the file changed since by another is refused with the error code
`CHANGED_ELSEWHERE` and a sentence to show, and a rename or the item mode
alone is written and answered `behind: true`. The desktop store
(`projects/desktopStore`) sends both.

A page reaches the projects through `projectStore` (`projects/index`): the
desktop app's files in the desktop app, else the store an app gave
(`setProjectStore(store)`, or `setProjectsBridge(bridge)` for a bridge with the
desktop's calls), else the browser's own storage. A plan document's Open
button uses the given store's `openDocument` where it has one.

The shell (`ui/App`) opens the app's list at launch and a project in the
view of its kind; it knows no kind of its own. The app registers each kind
(`projects/kinds`) and gives its list, which opens a document with
`open(kind, document)`:

```tsx
import {App} from 'blok-core/ui/App';
import {registerProjectKind} from 'blok-core/projects/kinds';

registerProjectKind<ProjectDocument>({
  id: 'home',
  view: ({document, onExit}) => <Workspace project={document} onExit={onExit} />,
  key: (project) => project.id,
  onOpen: (project) => setActivePlan(project.plan),
});

<App list={({store, open}) => <MyList store={store} onOpen={(p) => open('home', p)} />} />
```

The shells read who the app is from its identity (`app/identity`), which the
app registers once at start, before the first render. It holds no React, so
a desktop main process can read the same one:

```ts
import {registerAppIdentity} from 'blok-core/app/identity';

registerAppIdentity({
  name: 'My planner',          // as people read it; the list's header
  appId: 'com.example.planner',// the installer's and the desktop's id
  dataFolder: 'my-planner',    // under the user's application data
  icon: 'icon.svg',            // relative to the page
  title: 'My planner',         // the window's title while the list shows
  mcpName: 'my-planner',       // its MCP server's name
  port: 3000,                  // the page's port while developed
  tagline: 'Planner',          // optional: a line under the name
  itemModes: ['industrial'],   // optional: the kinds of project it offers (see below)
});
```

The project list offers two kinds of project, domestic and industrial, with a
Domestic or Industrial switch on the list, on a project's card and when a
project is made from plan documents. An app of one kind names it in its
identity's `itemModes` (`['industrial']` or `['domestic']`): the switch is left
out in all three places, a new project starts as that kind (also the first
project of a browser store) and the sample gallery shows only its samples.
Naming both, or nothing, keeps the switch. The stored projects are not
touched: an app that must also guard the data it reads (a project file of the
other kind, imported by hand) does that in its own store, as before.

The workspace (`ui/Workspace`) draws the plan, the 3D view, the items panel
and the room inspector of an open project. What an app adds of its own to it
it registers as a workspace extension (`ui/workspace/extensions`), each with
any of these slots:

```tsx
import {registerWorkspaceExtension, workspaceStage} from 'blok-core/ui/workspace/extensions';

registerWorkspaceExtension({
  id: 'kitchen',
  // A hook run on each render: 'plan' before the wall edits, 'walls' after them.
  stage: workspaceStage({
    phase: 'plan',
    use: ({project, plan, ceilings}) => {
      const kitchen = useKitchenState(plan, project.kitchen, ceilings);
      return {value: kitchen, plan: kitchen.plan, content: {kitchen: kitchen.content}};
    },
    Provider: ({value, children}) => <KitchenContext.Provider value={value}>{children}</KitchenContext.Provider>,
  }),
  tabs: [{id: 'walkthrough', label: 'Walkthrough', icon: Footprints, Panel: Walkthrough}],
  panels: [{id: 'garden', label: 'Garden', icon: Sprout, accent: 'bg-green-600 text-white', Panel: Garden}],
  toolbarButtons: [{id: 'measure', Button: MeasureButton}],
  dialogs: [{id: 'picker', Dialog: KitchenPicker}],
  itemCardSections: [{id: 'pot', place: 'care', Section: PotPlanting}],
  inspectorCards: [{id: 'kitchen', Card: KitchenCard}],
  useScene: () => useKitchenScene(),        // scene parts and Blender fields
  usePlanFixtures: () => useFixtureLook(),  // how the plan draws its fixtures
});
```

Tabs, panels and toolbar buttons are given the workspace's context
(`WorkspaceContext`: the project, its items, the plan as changed, the
surroundings, `openTab`, and the room selected on the plan: `selectedRoom`,
its id or null, and `selectRoom(id | null)`, which selects a room as a press on
the plan does; it is the one selection the plan, the 3D view, the Room
Inspector and the items panel show, so a tab hears a room selected with any
sidebar panel open). Each slot is read across the extensions in the
order they were registered, and a second registration of an id replaces the
first. Register them before the first render: the workspace calls the
stages' hooks in that order on each render. `useProjectList` adds a tile,
cards, an overlay or a dialog to the project list (`ui/projects/ProjectList`).

A stage whose `content` fields another program may set while the project is
open (a phone's lamps, through the relay) also returns `take(fields)`: given
only its own fields, each as the project's file keeps it, it sets its state to
them at once, or throws a sentence on a value it cannot take. The window takes
them through the bridge's `project.apply` (below): each field goes to the stage
whose `content` has it, a request with a field no stage keeps or takes is
refused whole, and the window saves before it answers.

`useBlender` (`ui/blender/useBlender`) renders a still of a scene the app
builds: register the builder with `registerBlenderScene`
(`ui/blender/builder`); an app with its own parts in the scene adds them to
`BlenderSceneInput` by module augmentation.

The MCP page side (`mcp/core`) reads a project as the workspace does, for an
MCP server in the app's main process: the app re-exports it from its own core
with its registrations and its own tools, and bundles that.

### The appliance catalogue

`data/applianceCatalogue` is every built-in model of `data/brandModels` (25 in
December 2026: Philips Avent's bottle warmers, sterilisers and baby food maker,
Nespresso's machines and Aeroccino frothers) as the list an Appliances menu
reads. It is built from `BRAND_MODELS`, so a brand added there is listed with
nothing more to write. An `Appliance` has the brand (without its maker), the
name, the category and its label, the size in metres and millimetres, the
part numbers and codes, the colours it is sold in (`finishes`, each with a
swatch) or the one it has (`fixedColours`), and `productUrl`, the maker's page,
checked to load, or `null` where none has been (never a guess).

```ts
import {APPLIANCES, filterAppliances, groupAppliances, itemFromAppliance} from 'blok-core/data/applianceCatalogue';
import {applianceThumbnail} from 'blok-core/data/applianceThumbnail';

// By category with its brands under it, or by brand with its categories under it.
const groups = groupAppliances(filterAppliances(APPLIANCES, {brand: 'Nespresso', query: 'grey'}), 'category');

// What an Add makes: a project item the matcher takes for that model in that colour,
// so the views draw its 3D model, in its colour, at its size.
const item = itemFromAppliance('nespresso-vertuo-next', {finish: 'Dark Grey', placement: {x: 2, y: 1, rotation: 0}});
const picture = applianceThumbnail(APPLIANCES[0], {swatch: '#696868'}); // an SVG string
```

The item's name has the brand, the model and the colour, its address is the
model's page, and a part number or a code is added to the name only where
those would not name the model (`applianceItemName`). It is placed where the
caller says: the catalogue knows no room or surface. `applianceOfItem` reads an
item back as its appliance and colour. `searchAppliances` ranks by part number,
code, variant, name, finish, brand and category, colour words, each word of the
search found in some field.

### Settings an app needs

blok-core ships TypeScript and TSX source. Tailwind v4 skips `node_modules`,
so the app's CSS names the views' source, and Vite compiles the package as
the app's own:

```css
@import "tailwindcss";
@source "../node_modules/blok-core/src";
```

```ts
optimizeDeps: {exclude: ['blok-core']},
```

React 19, react-dom, lucide-react and three are peer dependencies.

### The desktop bridge

`window.desktop`, what an Electron main process offers its page, is declared by
blok-core (`types/bridge`, a global `Window.desktop`) with the parts the library
uses: the projects, the Blender and viewer bridges. An app adds its own parts
by augmenting `DesktopBridge`. The bridges' parts that are about the
model (`BlenderBridge`, `ViewerPublishBridge` and the payloads they pass) are
in `types/items` for an app to put together.

## The desktop app's main process

`electron/` is the Electron side of an app: CommonJS, run as it is. Electron
33 (`electron`), and for some modules playwright-core, glTF-Transform,
Draco's decoder, fflate, pdf.js and shop-teacher, are optional peer
dependencies: the app installs what it uses.

An app's `main.cjs` registers who it is, then its own modules, and starts the
shell:

```js
const path = require('node:path');
require('blok-core/electron/identity.cjs').registerAppIdentity(require('./identity.json'));
require('blok-core/electron/planDocuments.cjs').registerStepFolder(path.join(__dirname, '..', 'tools', 'my-steps'));
const shell = require('blok-core/electron/shell.cjs');
shell.registerModule(require('./modules/sites.cjs'));
shell.start({appDir: path.join(__dirname, '..')});
```

**The identity** (`identity.cjs`, the same file the page registers through
`app/identity`): `name`, `appId`, `dataFolder`, `icon`, `title`, `mcpName`,
`port`, and optionally `about` (texts people read), `envPrefix` (what its
environment settings start with: `env('USER_DATA')` reads
`<PREFIX>_USER_DATA`), `aiEnvPrefix` (what its own AI keys' variables start
with, `AICP` reads `AICP_ANTHROPIC_API_KEY`; by default its `envPrefix`),
`legacy` (`{folders, envPrefixes}` it had under
earlier names, moved in from and still read) and `itemModes` (the kinds of
project it offers; the page reads it, this side refuses a list the page would
refuse). Register it first, before any
other `blok-core/electron` module is required.

**The shell** (`shell.cjs`): `registerModule(module)` and
`start({appDir, distDir?, devServerUrl?, mcpLauncher?, backgroundColor?})`.
It owns the data folder, the `app://` scheme, the menu, the window, one copy
running at a time, downloads, and the assistant's MCP server (`--mcp`). A
module is `{id, bridge, setup(ctx), protocol, reports, toolSets, beforeWindow,
ready, quit}`: its part of `window.desktop` (the preload, `preload.cjs`,
builds the page's bridge from every module's `bridge`), its channels, what it
serves on `app://local/`, its kinds of diagnostics report and its tools for the
assistant. The library's own modules (`electron/modules/`: app, settings and
the AI routes, diagnostics, projects, plan documents, Blender, the model maker,
the item collector, the vendors, Street View and the MCP server) are always
registered first. With `--mcp` no `setup` runs, so a module registers what the
server needs when its file is loaded.

**Registries** an app adds to:

| Module | Call | What it adds |
| --- | --- | --- |
| `planDocuments.cjs` | `registerStepFolder(dir)` | A folder of the app's floor plan steps (`*_steps.py`), passed to the tool as `FLOORPLAN_STEPS` |
| `blender/index.cjs` | `registerScript(name, {file, helpers})`, `addScriptHelper(name, file)` | A script Blender is started with, or a helper loaded beside one (`render.py` is the library's) |
| `blender/jobs.cjs` | `registerJobKind(kind, {...})` | A kind of Blender job and how its folder is prepared |
| `diagnostics.cjs` | `registerReportKind(kind, report)` | A kind of report on a reading, for `diagnostics:report` |
| `mcp/tools.cjs` | `registerToolSet({id, instructions, serve, tools})` | The app's own tools for the assistant, listed after the library's |

`mcp/stdio.cjs` `launch({root, name})` is what an assistant starts: the app's
own `electron/mcp/stdio.cjs` is one line that calls it.

While the app is open, the MCP server and other programs of this user reach it
through the assistants' bridge (`mcp/bridge.cjs`: `reach(dataFolder).request(op,
payload)`), and a project open in a window is changed by that window, so its
autosave never writes over the change:

| Request | Input | Answer |
| --- | --- | --- |
| `hello` | none | `{version, open}`: the projects open in a window |
| `project.change` | `{projectId, change}`: an item's add, update or removal (`mcp/changes`) | `{item, via}`, through the window or the file |
| `project.flush` | `{projectIds?}` | `{flushed}`, once those windows (all, without ids) have saved |
| `project.apply` | `{projectId, fields}`: fields an app's stage keeps, each whole, by its name in the file | `{via: 'window', fields}`, once the window has taken and saved them |

`project.apply` (`mcp/apply.cjs`) is only for a project open in a window: for
one open in none it fails with the code `not-open` (the caller's error has
`code`) and changes nothing, so the caller writes the file itself. It also
fails on fields missing or not an object, and with the window's own sentence
when the window refuses them (a field no stage keeps or takes, an item, a value
a stage cannot take) or does not answer in 15 seconds. The page takes it as
`window.desktop.mcp.onApply` and answers with `applied`; a web bridge
(`app/mcpBridge`) offers the same two calls for a service that hands a browser
page these requests.

Each field is taken whole: the window's value is replaced, not merged. A caller
that builds a field from the file (flush, read, change, apply) overwrites a
change the user made in the window to that same field between its read and its
apply, so it keeps that gap short and applies only the fields it changed.

**The AI routes and the own keys** (`ai/appAi.cjs`, `ai/keys.cjs`): an AI
call goes to Claude Code's sign-in first (through Claude Code itself, while
Settings has it on), then to the own keys in the order Settings lists them,
which the user can change. The routes are Gemini, the Anthropic API, Azure
OpenAI, GitHub Models, an OpenAI-compatible endpoint (presets for OpenAI,
OpenRouter, Mistral and Groq) and a local Ollama; the Street View key sits
beside them. A key is typed into Settings and never shown back: it is kept in
`keys.locked` in the data folder, AES-256-GCM with its key made from a
passphrase by scrypt (`node:crypto`), typed once per start, and no OS key
store is used. A variable set before the app starts wins over a saved key:
`<aiEnvPrefix>_ANTHROPIC_API_KEY`, `_GEMINI_API_KEY`,
`_GOOGLE_MAPS_API_KEY`, `_AZURE_OPENAI_ENDPOINT`, `_AZURE_OPENAI_DEPLOYMENT`,
`_AZURE_OPENAI_API_KEY`, `_GITHUB_MODELS_TOKEN`, `_AI_BASE_URL`,
`_AI_MODEL`, `_AI_API_KEY`, `_OLLAMA_URL` and `_OLLAMA_MODEL`, with
`GEMINI_API_KEY` and `GOOGLE_MAPS_API_KEY` still read after the prefixed ones.
Each entry has a Test button and a note on what the service does with what is
sent to it. The assistant's MCP server (`--mcp`) is a process of its own and
reads the variables only.

## The floor plan tool and the model tool

`python/floorplan` derives a flat's floor plan from an architect's PDF
([its README](python/floorplan/README.md)): the runner with a step and command
registry (`runner.py`, `job.py`), sheetdump, layers, stages, placement, the
plan derivation, and the regression harness (`regress/`, no cases of its own:
an app keeps its cases in its step folders, and they must be made-up samples).
An app adds its own commands as `*_steps.py` in a step folder (its
package.json's `blokCore.floorplanSteps`), and its own kinds of regression case
as `regress/*_cases.py` there. `run.ps1 -Machine <folder>` makes the tool's
Python environment under the app's per-machine folder.

`python/model-from-photo` makes a 3D model from a product photo
([its README](python/model-from-photo/README.md)).

## The build scripts

`build/` holds the scripts an app's package.json runs from its root
(`node node_modules/blok-core/build/<script>.mjs`). They read the app from its
package.json's `blokCore` field, each part optional:

```json
"blokCore": {
  "identity": "electron/identity.json",
  "floorplanSteps": ["tools/floorplan-from-pdf"],
  "notices": "scripts/notices-sections.mjs"
}
```

| Script | What it does |
| --- | --- |
| `build-desktop.mjs` | electron-builder with the app's own `electron-builder.yml`, compressing with the installed 7-Zip only |
| `build-tools.mjs` | Freezes the floor plan tool (with the app's step folders, one PyInstaller bundle) and the model tool |
| `purge-7zip-bin.mjs` | Postinstall: deletes the flagged 7za binaries if a package brings `7zip-bin` back |
| `third-party-notices.mjs`, `vite-licenses.mjs`, `plan-tools-notices.py` | The notices the installer ships, from what the build contains, with the app's own sections |
| `test.mjs` | `vitest run`, from the folder as the file system spells it |
| `regress.mjs` | The floor plan tool's regression set, the library's cases and the app's |
| `install-hooks.mjs` | Points git at the app's `.githooks` (`githooks/pre-push` is one to copy) |

The desktop build's allow-list takes the library's main process side:
`node_modules/blok-core/electron/**/*` in the app's `electron-builder.yml`.

## The sample plan

`src/data/plans/sample.json` is written by
[scripts/make-sample-plan.mjs](scripts/make-sample-plan.mjs), laid out there
rather than derived from anyone's drawing, so nobody's home is in it. Change
the script and run it again:

```bash
npm run sample-plan
```

## Working on it

```bash
npm install
npm run typecheck
npm test
```

The Python tests run in the floor plan tool's environment:

```bash
python python/floorplan/test_layers.py
python python/floorplan/test_registry.py
python python/floorplan/regress/test_flatcase.py
```

## Versions

Releases are annotated git tags, `vX.Y.Z`, listed in
[CHANGELOG.md](CHANGELOG.md). While the split of the apps settles it stays at
0.x: a minor version may change what a module exports.

## Licence

Apache License 2.0: see [LICENSE](LICENSE).
