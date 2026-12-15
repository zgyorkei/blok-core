# Changelog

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
