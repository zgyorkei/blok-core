# blok-core

The shared plan model of BLOK.AI, a building planner: the
types of a floor plan, the items placed on it and the project that keeps them,
and the plain functions that work on them (scale, openings, walls closed and
edited, guides, footprints, fixtures, ceilings, the terrace edge, where things
are in a view, walking through the flat, rooms' totals, offers, comparing two
projects). No React, no Three.js, no Electron and no Node APIs: only
TypeScript, so any app that plans on a floor plan can build on it.

It ships as TypeScript source, not built JavaScript. A consumer compiles it
with its own toolchain: Vite, esbuild, Vitest, tsx and TypeScript's `tsc`
(with `moduleResolution: "bundler"`) all read it as it is.

## Using it

Pin a tagged release's tarball, as a dependency in `package.json`:

```json
"dependencies": {
  "blok-core": "https://github.com/zgyorkei/blok-core/archive/refs/tags/v0.1.0.tar.gz"
}
```

and import by path, one module at a time:

```ts
import {FloorPlanModel} from 'blok-core/types/floorplan';
import {APARTMENT_DATA} from 'blok-core/data/floorplanData';
import {revivePlan} from 'blok-core/projects/planModel';
```

| Path | What is there |
| --- | --- |
| `blok-core/types/*` | `floorplan`, `items`, `project`, `planDocuments`, `ceilings`, `flooring`, `guides`, `surroundings`, `terrace`, `vendors` |
| `blok-core/data/*` | `floorplanData` (the open plan, a live binding), `startingPlan`, `planScale`, `openings`, `closingWalls`, `wallEdits`, `guides`, `footprints`, `fixtures`, `ceilings`, `terrace`, `viewLayout`, `navigation`, `activeProject`, `itemGrouping`, `offers`, `attachments`, `compare`, `promptLayout`, `renderUsage`, `productImage`, `shops`, `aiRoutes` |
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
