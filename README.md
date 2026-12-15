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
  "blok-core": "https://github.com/zgyorkei/blok-core/archive/refs/tags/v0.2.0.tar.gz"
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

### The desktop bridge

`window.desktop`, what an Electron main process offers its page, is the app's
own: blok-core declares no globals. The bridges' parts that are about the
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
