# Changelog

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
