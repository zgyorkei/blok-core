# blok-core

The shared plan model of BLOK.AI, a building planner: the
types of a floor plan, the items placed on it and the project that keeps them,
and the plain functions that work on them (scale, openings, walls closed and
edited, guides, footprints, fixtures, ceilings, the terrace edge, where things
are in a view, walking through the flat, rooms' totals, offers, comparing two
projects); the item types and how a piece is classified, the sunlight, the
prompts a render is asked with, and the 3D scene drawn with three.js. No React,
no Electron and no Node APIs: TypeScript, and three.js for the scene only, so
any app that plans on a floor plan can build on it.

It ships as TypeScript source, not built JavaScript. A consumer compiles it
with its own toolchain: Vite, esbuild, Vitest, tsx and TypeScript's `tsc`
(with `moduleResolution: "bundler"`) all read it as it is.

## Using it

Pin a tagged release's tarball, as a dependency in `package.json`:

```json
"dependencies": {
  "blok-core": "https://github.com/zgyorkei/blok-core/archive/refs/tags/v0.3.0.tar.gz"
}
```

and import by path, one module at a time:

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
| `blok-core/data/*` | `floorplanData` (the open plan, a live binding), `startingPlan`, `planScale`, `openings`, `closingWalls`, `wallEdits`, `guides`, `footprints`, `fixtures`, `ceilings`, `terrace`, `viewLayout`, `navigation`, `activeProject`, `itemGrouping`, `offers`, `attachments`, `compare`, `promptLayout`, `renderUsage`, `productImage`, `shops`, `aiRoutes`; items: `itemCategories` (the types and the classifier), `itemForm`, `itemListCsv`, `modelQueue`, `designModel`, `plantLookup`; surroundings and light: `environments`, `sunlight`, `sunExposure`; rendering: `renderPrompt` |
| `blok-core/three/*` | The 3D scene: `buildApartmentScene`, `buildModelScene`, `buildRoomScene`, `sceneParts`, `itemObject`, `itemShapes`, `modelAnatomy`, `mounting`, `walls`, `ceilings`, `balustrade`, `surroundings`, `sunlight` |
| `blok-core/data/plans/sample.json` | The plan a new project starts on: a made-up two-bedroom flat |
| `blok-core/projects/*` | `planModel` (a stored plan checked before it is drawn), `planDocumentRoles`, `planRevision` |

Comments that name a file elsewhere (`electron/...`, `src/components/...`,
`src/hooks/...`) mean BLOK.AI's own.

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
});
```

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
});
```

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
surroundings, `openTab`). Each slot is read across the extensions in the
order they were registered, and a second registration of an id replaces the
first. Register them before the first render: the workspace calls the
stages' hooks in that order on each render. `useProjectList` adds a tile,
cards, an overlay or a dialog to the project list (`ui/projects/ProjectList`).

`useBlender` (`ui/blender/useBlender`) renders a still of a scene the app
builds: register the builder with `registerBlenderScene`
(`ui/blender/builder`); an app with its own parts in the scene adds them to
`BlenderSceneInput` by module augmentation.

The MCP page side (`mcp/core`) reads a project as the workspace does, for an
MCP server in the app's main process: the app re-exports it from its own core
with its registrations and its own tools, and bundles that.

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

## Versions

Releases are annotated git tags, `vX.Y.Z`, listed in
[CHANGELOG.md](CHANGELOG.md). While the split of the apps settles it stays at
0.x: a minor version may change what a module exports.

## Licence

Apache License 2.0: see [LICENSE](LICENSE).
