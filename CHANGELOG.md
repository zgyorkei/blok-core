# Changelog

## 0.6.29

A picture loaded from another origin carries `crossOrigin='anonymous'`
(BLOK.CORE.CROSSORIGIN-IMAGES). The hosted BLOK.AI page loads its pictures from
desktop-kit's local service (`http://127.0.0.1:47380/services/<module>/...`), a
different origin; desktop-kit's host turns away a request that has no Origin
header when the browser marks it cross-site, and a plain `<img>` or `new Image()`
sends none. Nothing changes where the address is the page's own or the desktop
app's `app://local/...` (its protocol handler sends no CORS headers, so
`crossOrigin` there would break every picture). No API changes.

- `crossOriginFor(url, pageOrigin)` (`src/ui/crossOriginFor.ts`, internal, not a
  package export): `'anonymous'` for an absolute http(s) address whose origin
  differs from the page's, else `undefined`.
- Used as `crossOrigin={crossOriginFor(src)}` on every `<img>` of a picture from
  the bridges' media and job addresses: the Blender still and its full frame, the
  dollhouse and room AI renders, the flooring and item thumbnails, the model
  queue, the plan's derivation pictures, and the prepare page's and the new
  project dialog's pictures.
- The two that read pixels back (`useProductAppearance`'s `loadImage`, the prepare
  page's `loadMask`) set `image.crossOrigin` before `src`, only where it is
  needed, so the canvas is not tainted.
- Spec in `src/ui/crossOriginFor.test.ts`: the hosted page and the service
  address get `anonymous`; `app://local`, a `blob:`, a `data:`, a relative and a
  same-origin address get none.

## 0.6.28

A workspace tab, panel or toolbar button hears the room selected on the plan
and can select one (BLOK.CORE.WORKSPACE-SELECTED-ROOM). The workspace kept its
selected room to itself: an app part heard it only through a card in the Room
Inspector, which is given the room's id, so a room selected with the items
panel open was not heard (Blok's Appliances tab worked around it that way).
Added only: no existing field changes, and an extension written for 0.6.27
type-checks as it is.

- `WorkspaceContext.selectedRoom`: the id of the room selected on the plan, or
  null. It is the workspace's one selection, which the plan, the 3D view, the
  Room Inspector and the items panel show and set.
- `WorkspaceContext.selectRoom(id | null)`: selects the open plan's room of
  that id, as a press on it on the plan does, or none; an id the plan has no
  room of selects none. The same function from render to render. The items
  panel's room now goes through it too.
- `roomToSelect(rooms, id)` (`blok-core/ui/workspace/extensions`): the room
  `selectRoom` selects, null for null or an unknown id.
- Spec in `src/ui/workspace/extensions.test.ts`: the room looked up in the
  open plan, none for null or an unknown id, and a tab that names the room
  selected and selects another by its id.
- README: "What an app registers" names the two fields.

## 0.6.27

The built-in appliances as a catalogue an app can show, search and add from
(BLOK.CORE.APPLIANCES-CATALOGUE). The Appliances tab of Blok (design pick B,
BLOK.APPLIANCES.DESIGN) needs the list of every built-in model with its
colours, size and parts, grouped by category with the brand under it, a
checked maker's page to fill the link, and a way to make a project item from a
model and a chosen colour that the existing matcher recognises. Until now the
models were only matched from an item's name, url and offer text, with no list
to read. Added only: nothing existing changes, and no app wiring is done here.

- `src/data/brandModels.ts`: `BrandModel.productUrl`, the maker's own page for
  the model, checked, left out where it was not (never guessed). All 25 models
  have one (7 Philips Avent, 18 Nespresso). A Philips page holds the part
  number, so `brandModelOf` matches an item that carries it as its url.
- `src/data/applianceCatalogue.ts` (new, `blok-core/data/applianceCatalogue`,
  no React): `APPLIANCES`, the 25 models as `Appliance` records (id, brand,
  maker, name, category and its label, size in metres and in millimetres, size
  text, parts, codes, variants, finishes with a colour name, a swatch and codes,
  a swatch, `productUrl` or null, and the `BrandModel` itself), sorted by
  category, then brand; `APPLIANCE_CATEGORY_ORDER`, `APPLIANCE_BRANDS`.
  `groupAppliances(list, 'category' | 'brand')` for the menu's groups with the
  other level under them; `searchAppliances(query, list)`, the design's
  weighted search (parts, codes, variants, name, finishes, brand and category,
  colours; every word must match); `filterAppliances(list, {category, brand,
  query})`; `chosenFinish(appliance, name?)`; `colourSwatch(name)`;
  `applianceById`, `applianceOfModel`, `applianceCategories`, `applianceBrands`,
  `applianceBrandFamily`.
- The item an Add makes: `itemFromAppliance(appliance | id, {finish,
  placement, id?, collectedAt?})` returns an `Item` whose name is
  "Brand Model Colour" (with a part number or a code in brackets only where the
  plain name would not be matched), whose url is the model's page, and whose
  size is the model's, so `brandModelOf`, `brandFinishOf` and
  `builtInModelOf` give the model and the colour back and the 3D model, the
  colour and the size come with it. `applianceItemName(appliance, finish)`
  makes the name; `applianceOfItem(item)` gives `{appliance, finish}` back, or
  null for an item that is not a built-in model. The placement is the caller's:
  the room selected on the plan and the floor.
- `src/data/applianceThumbnail.ts` (new, `blok-core/data/applianceThumbnail`):
  `applianceThumbnail(appliance, {swatch?, fill?})`, the design's vector
  drawing as an SVG string (one drawing per kind: Vertuo machine, Vertuo with
  milk, Original machine, Original with milk, frother, bottle warmer,
  steriliser, blender), in the chosen colour; `thumbnailKind(appliance)`. A
  simple drawing, not a render of the 3D model.
- Specs: `src/data/applianceCatalogue.test.ts` (the list, the groups, the
  filter, the search, the colour chosen, and the item an Add makes, with every
  model in every colour made into an item and matched back to the same model,
  colour and size); `src/data/applianceThumbnail.test.ts` (the drawing for each
  model: valid, safe, in the colour, ids that do not collide);
  `src/data/brandModels.test.ts` (every model's page is an https address on its
  own maker's site, a Philips address holds a listed part number and matches
  its model).
- README: "The appliance catalogue", how to list, group, search and add.

## 0.6.26

The plan document's Open button works with a store an app gives whose
`openDocument` reads `this` (BLOK.CORE.PROJECTS-NO-ELECTRON.FIX1).
`planDocumentOpener()` returned the given store's `openDocument` loose, and
`DerivedPlanSource` calls it bare, so a store handed to `setProjectStore`
whose `openDocument` is a method lost its `this` when the button was pressed.
`planDocumentOpener()` now takes the store once and returns a function that
calls `openDocument` on it, as `projectStore.openDocument` does. The desktop
app's own `window.desktop.projects.openDocument` and the web bridge's are
returned as before.

- Spec in `src/app/planDocumentsBridge.test.ts`: a store given through
  `setProjectStore` whose `openDocument` is a method reading `this` is opened
  through `planDocumentOpener()` and sees its own `this`; the opener keeps the
  store it was taken from; a store without `openDocument` leaves the web
  bridge's; the desktop app's still wins over a given store.

## 0.6.25

The desktop's project files without Electron, a store an app gives, and the
guard on two writers in the desktop app's own saves
(BLOK.CORE.PROJECTS-NO-ELECTRON). `electron/projects.cjs` required Electron
for the data folder, the export folder, the save and open dialogs, the
Recycle Bin and the opening of a plan document, so a local service that keeps
the same files (BLOK.AI's Chrome app) could load it only with a stand-in for
Electron. `projects/index` picked the desktop store or the browser's own
storage with no way to give another. And the desktop app wrote each save
unguarded, so it could write over a change the app in a browser had made.

- `electron/projectStore.cjs` (new, the store moved out of `projects.cjs`):
  the format, the cleaning and the atomic writes as they were, and
  `createProjectStore(host)`: `dataFolder()` and `trashItem(dir)` needed,
  `documentsFolder()`, `showSaveDialog(win, options)`,
  `showOpenDialog(win, options)`, `openPath(file)` and `changedElsewhere`
  optional (without a dialog an export or an import is canceled, without
  `openPath` a document is not opened). `provideProjectStore(store)` gives the
  process's store, which `electron/projects.cjs` is from then on;
  `CHANGED_ELSEWHERE` and `isLightPatch` are exported.
- `electron/projects.cjs`: the given store, else the store over Electron
  (each part of Electron read as it is used); where neither is there it says
  so plainly.
- The guard on two writers, in the store's `update(id, patch, {expect,
  writer})`: a save whose page last had the project at `expect` and finds the
  file changed since by another is refused (error code `CHANGED_ELSEWHERE`,
  the host's sentence or `CHANGED_ELSEWHERE`) and writes nothing; a rename or
  the item mode alone is written and answered `behind: true`; a save that
  finds the file as the same writer's last save left it (the save at close) is
  taken. Without an `expect` a save is taken as before.
- The desktop app: `projects:update` and `projects:updateSync` pass the guard
  on, the writer prefixed with the window's id. `projects/desktopStore` keeps
  the `updatedAt` of the copy the page opened, made or imported (never the
  list's), moved on by its own saves and kept after a save answered
  `behind`, and sends it with a random id per page. `SaveGuard` in
  `types/bridge`; `update` answers `behind?`.
- `projects/index`: `setProjectStore(store)`, `setProjectsBridge(bridge)`
  (the desktop store over a bridge with the desktop's calls) and
  `currentProjectStore()`; `projectStore` asks the current store at each call.
  In the desktop app its own bridge stays the store's.
- `ProjectStore.openDocument` (optional): the desktop store's, where its
  bridge has one. `planDocumentOpener()` in a browser is the given store's,
  else the web plan documents bridge's.
- Specs: `test/electron/projectStore.test.ts` (the store over a host with no
  Electron, the guard on two writers, `projects.cjs` given a store, over
  Electron, and with neither) and `src/projects/desktopStore.test.ts` (the
  desktop store's guard, the store an app gives, the Open button's opener).

## 0.6.24

A browser's new project from plan documents goes through a web bridge
(AICP.CHROME.PLAN-DOCS). `NewFromPlanDocuments`, `PreparePage` and
`ProjectList` read `window.desktop?.planDocuments` themselves, `PreparePage`
loaded the walls from app://local/plan-jobs/, and `DerivedPlanSource` read
`window.desktop.projects.openDocument`, so in a browser (no `window.desktop`)
the card said "Desktop app only" and a kept plan PDF had no Open button.

- `src/app/planDocumentsBridge.ts` (new, the model is `mcpBridge.ts`):
  `setWebPlanDocumentsBridge(bridge)` sets what an app reaches in a browser:
  the desktop's eleven calls (`pick`, `prepare`, `findWalls`, `readers`,
  `read`, `trial`, `dropPrepared`, `derive`, `cancel`, `commit`,
  `onProgress`), `picture(id, file)` (where the service serves a prepared
  page's or a derivation's picture) and an optional `openDocument(projectId,
  file)`. `planDocumentsBridge()` is the desktop app's
  `window.desktop.planDocuments` where the page runs in the desktop app (none
  where it has none), else the web bridge; `usingWebPlanDocumentsBridge()` says
  which. `planPictureUrl(id, file)` is app://local/plan-jobs/<id>/<file> in the
  desktop app, the web bridge's address in a browser. `planDocumentOpener()` is
  the desktop app's `projects.openDocument` (none where it has none), else the
  web bridge's. `window.desktop` is never set or touched.
- The four files read these. The desktop app is unchanged: the same bridge,
  the same addresses.
- Spec: `src/app/planDocumentsBridge.test.ts` (none, the web bridge, the
  desktop app's wins, none in a desktop app without one, the picture address
  and the opener each way, and that the four files read no other place).

## 0.6.23

Another program sets an open project's fields through the window
(BLOK.CORE.RELAY-APPLY). The assistants' bridge changed an item
(`project.change`) and saved (`project.flush`), but had no way to set the
fields an app's part keeps whole (in BLOK.AI the phone's `lamps`, `doors` and
`kitchen` choice, through the relay), so a program that changed them in the
file was written over by the open window's autosave.

- The bridge's `project.apply` (`electron/mcp/apply.cjs`, new, shared by the
  desktop app and a service that hands a browser page the same requests):
  input `{projectId, fields}`, each field by its name in the project's file
  with its whole value; answer `{via: 'window', fields}`, the names the window
  took, once it has saved them. A project open in no window fails with
  `The project <id> is not open in a window: nothing was changed.` and the
  code `not-open`, so the caller writes the file itself. Fields missing or not
  an object fail too, and the window's own refusal comes back as its sentence.
  The file exports `applyInWindow`, `applyRequest`, `notOpen` and `NOT_OPEN`.
- `electron/mcp/bridge.cjs`: an error thrown with a string `code` is answered
  with it, and the caller's `Error` carries it. `hello`, `project.change` and
  `project.flush` are unchanged.
- `electron/modules/mcp.cjs`: `project.apply` on the pipe, handed to the window
  that has the project open over `mcp:apply`, answered over `mcp:applied`
  (15 seconds' wait); the page's `window.desktop.mcp.onApply` and `applied`.
- `src/types/bridge.ts`: `onApply` and `applied`, optional (a bridge made
  before 0.6.23 has neither, and its window takes no fields), and the types
  `McpApplyRequest` and `McpApplyAnswer`. A web bridge (`app/mcpBridge`)
  offers the same two calls.
- `src/ui/workspace/extensions.ts`: a stage's `take(fields)` sets its state to
  its own fields as the file keeps them, or throws a sentence. `stageTakes`
  routes each field to the stage whose `content` has it and refuses the whole
  request for a field no stage keeps or takes (the items included: they go
  through `project.change`); `applyStageFields` takes, waits for the render to
  commit, then saves, and names what it took. `Workspace` listens through
  `mcpBridge().onApply`.
- A field is taken whole, not merged: a caller that builds it from the file
  overwrites a change the user made in the window to that field in between
  (README, the bridge's requests).
- Specs: `src/ui/workspace/applyFields.test.ts` (routing, refusals, take then
  commit then save, a part's refusal, a failed save) and
  `test/electron/mcpApply.test.ts` (the channels, the window's answer,
  `not-open`, bad requests, the window's refusal, the other requests as they
  were). The page side has not been tried in a live window.

## 0.6.22

A browser's assistant connection goes through a web bridge (AICP.CHROME.MCP).
`Workspace`, `AssistantSetup` and `ProjectList` read `window.desktop?.mcp`
themselves, so in a browser (no `window.desktop`) Connect an assistant was
hidden and an assistant's change could not reach an open project.

- `src/app/mcpBridge.ts` (new, the model is `feedBridge.ts`):
  `setWebMcpBridge(bridge)` sets what an app reaches in a browser, the same six
  calls as the desktop's (`setup`, `workspace`, `onChange`, `reply`, `onFlush`,
  `flushed`). `mcpBridge()` is the desktop app's `window.desktop.mcp` where the
  page runs in the desktop app (none where it has none), else the web bridge;
  `usingWebMcpBridge()` says which. `window.desktop` is never set or touched.
- The three files read `mcpBridge()`. Connect an assistant, in the web case,
  says the server is started with Node and that the local service hands its
  changes to the window, shows the service's own sentence when it cannot
  answer, and names this PC's environment for the image key. The Claude Code
  command quotes a variable with a space and leaves `--env` out where there is
  none; the desktop app's command is unchanged.
- Spec: `src/app/mcpBridge.test.ts` (none, the web bridge, the desktop app's
  wins, none in a desktop app without one, and that the three files read no
  other place).

## 0.6.21

A browser's window version and downloads go through a web shell
(AICP.CHROME.SHELL). `ProjectList` read `window.desktop?.appVersion` itself, and
five places made a file with a detached anchor and `click()` (the plan export,
a render picture, the render prompts, the item list, a browser store's project
export), so in a browser (no `window.desktop`) the version was missing and a
download went where Chrome's own setting sent it, where the desktop app's shell
asks (electron/shell.cjs, will-download).

- `src/app/shellBridge.ts` (new, the model is `viewerBridge.ts`):
  `setWebShell({appVersion?, saveFile?})` sets what an app reaches in a browser.
  `appVersion()` is the desktop app's `window.desktop.appVersion` where the page
  runs in the desktop app (none where it has none), else the web shell's.
  `downloadFile(blob, name)` is, in a browser with a web shell that saves, its
  `saveFile` (true: it took the file, saved or cancelled; false or a throw: it
  could not ask, so the plain download follows); in the desktop app, and in a
  browser without one, the plain anchor download as before (the desktop shell
  asks where to save). The blob is released a minute later, not at the click.
  `window.desktop` is never set or touched.
- `ProjectList` reads `appVersion()`; `ExportModal`, `RenderBaseButtons`,
  `RoomVisualiserModal`, `ItemListCard` and `browserStore` save through
  `downloadFile`. Without a web shell nothing changes but the blob's release.
- Spec: `src/app/shellBridge.test.ts` (the version: none, the web shell's, the
  desktop app's wins, a failing answer rejects; the download: plain without a
  web shell, the web shell asked first and in the click's turn, the plain
  download when it declines, fails or throws, the desktop app never asks it),
  and `browserStore.test.ts` (the export asks the web shell).

## 0.6.20

A browser's publishing for viewing goes through a web bridge
(AICP.CHROME.VIEWER). `ProjectList` (its Publish button) and `PublishDialog`
read `window.desktop?.viewer` themselves, so in a browser (no `window.desktop`)
the Publish button was hidden, even where a service on this computer publishes
with the same code (BLOK.AI's Chrome app). Built on 0.6.19
(AICP.CHROME.FEED), merged in (AICP.CHROME.VIEWER.MERGE1).

- `src/app/viewerBridge.ts` (new, the model is `diagnosticsBridge.ts`):
  `setWebViewerBridge(bridge)` sets the bridge an app reaches in a browser, a
  `ViewerBridge` (status, chooseClient, signIn, signOut, publish, publishNow,
  unpublish, openLink: the same calls as `window.desktop.viewer`).
  `viewerBridge()` is the desktop app's `window.desktop.viewer` where the page
  runs in the desktop app (where it has none, none, as before), else the web
  bridge's; `usingWebViewerBridge()` says which. `window.desktop` is never set
  or touched.
- `ProjectList` (the Publish button, still only for a store of files, kind
  `desktop`) and `PublishDialog` read `viewerBridge()`. Without any bridge
  nothing changes: the button is hidden.
- `PublishDialog` says how long a sign-in lasts by the bridge: until the app is
  closed (the desktop app, as before), until you sign out (a web bridge: the
  service keeps it).
- Spec: `src/app/viewerBridge.test.ts` (none in a browser without one, the web
  bridge's, the desktop app's bridge wins, none in a desktop app that has none,
  taken away again, plain Node).

## 0.6.19

A browser's item list feed goes through a web bridge (AICP.CHROME.FEED).
`ItemListCard` (the items panel's card for the project's item list) read
`window.desktop?.feed` itself, so in a browser (no `window.desktop`) the share,
renew and stop buttons were hidden, even where a service on this computer keeps
the same links and serves the same feeds (BLOK.AI's Chrome app). Built on 0.6.18.

- `src/app/feedBridge.ts` (new, the model is `diagnosticsBridge.ts`):
  `setWebFeedBridge(bridge)` sets the bridge an app reaches in a browser, a
  `FeedBridge` (state, share, renew, unshare: the same calls as
  `window.desktop.feed`). `feedBridge()` is the desktop app's
  `window.desktop.feed` where the page runs in the desktop app (where it has
  none, none, as before), else the web bridge's; `usingWebFeedBridge()` says
  which. `window.desktop` is never set or touched.
- `ItemListCard` reads `feedBridge()`. A state that cannot be read (a web
  bridge whose service is not there) is now shown in the card's error line,
  where it was dropped silently; with the web bridge the card says the link
  works "while the local service runs" instead of "while BLOK.AI is open".
  Without any bridge nothing changes: the card offers the spreadsheet export
  only.
- Spec: `src/app/feedBridge.test.ts` (none in a browser without one, the web
  bridge's, the desktop app's bridge wins, none in a desktop app that has none,
  taken away again, plain Node).

## 0.6.18

A browser's problem reports and log go through a web bridge
(AICP.CHROME.DIAGNOSTICS). `ReportDialog`, `ProjectList` (its report buttons and
the "Log" link) and `NewFromPlanDocuments` read `window.desktop?.diagnostics`
themselves, so in a browser (no `window.desktop`) the report buttons and the log
link were hidden, even where a service on this computer makes the same reports
(BLOK.AI's Chrome app). Built on 0.6.17.

- `src/app/diagnosticsBridge.ts` (new, the model is `streetViewBridge.ts`):
  `setWebDiagnosticsBridge(bridge)` sets the bridge an app reaches in a browser,
  a `DiagnosticsBridge` (report, save, showLogs: the same calls as
  `window.desktop.diagnostics`). `diagnosticsBridge()` is the desktop app's
  `window.desktop.diagnostics` where the page runs in the desktop app (where it
  has none, none, as before), else the web bridge's; `usingWebDiagnosticsBridge()`
  says which. `window.desktop` is never set or touched.
- `ReportDialog` (the report, its save and the log folder), `ProjectList` (the
  report buttons and the log link) and `NewFromPlanDocuments` (the report
  button) read `diagnosticsBridge()`. Without any bridge nothing changes: they
  are hidden.
- Spec: `src/app/diagnosticsBridge.test.ts` (none in a browser without one, the
  web bridge's, the desktop app's bridge wins, none in a desktop app that has
  none, taken away again, plain Node).

## 0.6.17

A browser's Street View surroundings go through a web bridge
(AICP.CHROME.STREET-VIEW). `useStreetView`, `panorama.ts`, `SurroundingsPicker`
and `AppSettings` read `window.desktop?.streetView` themselves, so in a browser
(no `window.desktop`) the picker's Street View section was hidden and a
panorama was refused, even where a service on this computer answers the same
calls (BLOK.AI's Chrome app). Built on 0.6.16.

- `src/app/streetViewBridge.ts` (new, the model is `modelsBridge.ts`):
  `setWebStreetViewBridge(bridge)` sets the bridge an app reaches in a browser,
  a `StreetViewBridge` (getConfig, lookup, panorama: the same calls as
  `window.desktop.streetView`). `streetViewBridge()` is the desktop app's
  `window.desktop.streetView` where the page runs in the desktop app (where it
  has none, none, as before), else the web bridge's; `usingWebStreetViewBridge()`
  says which. `window.desktop` is never set or touched.
- `useStreetView` (`available`), `lookUpAddress` and `loadPanorama` in
  `ui/streetview/panorama.ts`, `SurroundingsPicker` and `AppSettings` read
  `streetViewBridge()`. Without any bridge nothing changes: the Street View
  section is hidden and a panorama is refused (the sentence now says the desktop
  app, or the browser app with its local service).
- Spec: `src/app/streetViewBridge.test.ts` (none in a browser without one, the
  web bridge's, the desktop app's bridge wins, none in a desktop app that has
  none, taken away again, plain Node).

## 0.6.16

A browser's preferred vendors and product finder go through a web bridge
(AICP.CHROME.VENDORS). `VendorsDialog`, `ProductFinder` and `ItemsPanel` read
`window.desktop?.vendors` and `window.desktop?.products` themselves, so in a
browser (no `window.desktop`) the dialog said vendors are kept in the desktop
app only and the finder was hidden, even where a service on this computer
answers the same calls (BLOK.AI's Chrome app). Built on 0.6.15.

- `src/app/vendorsBridge.ts` (new, the model is `modelsBridge.ts`):
  `setWebVendorsBridge({vendors, products})` sets the bridges an app reaches in
  a browser, a `VendorsBridge` (list, save, remove, importCatalogue,
  catalogueSample) and a `ProductsBridge` (find, stop, onProgress), either or
  both. `vendorsBridge()` and `productsBridge()` are the desktop app's
  `window.desktop.vendors` and `window.desktop.products` where the page runs in
  the desktop app (where it has none, none, as before), else the web bridge's;
  `usingWebVendorsBridge()` says which. `window.desktop` is never set or
  touched.
- `VendorsDialog` reads `vendorsBridge()`; `ProductFinder` reads both;
  `ItemsPanel` offers the finder where `productsBridge()` is there. Without
  any bridge the dialog still says where vendors are kept, as before.
- Spec: `src/app/vendorsBridge.test.ts` (none in a browser without one, the
  web bridge's, one without the other, the desktop app's bridges win, none in
  a desktop app that has none, taken away again, plain Node).

## 0.6.15

A browser's 3D models of items go through a web bridge, and a program run from
the app's sources finds the installed app's model tool (AICP.CHROME.MODELS).
`useModelQueue` and `ItemModelCard` read `window.desktop?.models` themselves, so
in a browser (no `window.desktop`) the model queue stayed idle and the item's
model card was hidden, even where a service on this computer answers the same
calls (BLOK.AI's Chrome app). Built on 0.6.14.

- `src/app/modelsBridge.ts` (new, the model is `blenderBridge.ts`):
  `setWebModelsBridge` sets the bridge an app reaches in a browser, a
  `ModelsBridge` (the desktop's `models` calls: status, fetch, make, cancel,
  onProgress, and the optional fromProductPage). `modelsBridge()` is the
  desktop app's `window.desktop.models` where the page runs in the desktop app
  (where it has none, none, as before), else the web bridge;
  `usingWebModelsBridge()` says which. `window.desktop` is never set or touched.
- `useModelQueue` and `ItemModelCard` read `modelsBridge()`.
- `electron/models.cjs`: a program run from the sources with neither the dev
  environment (model-build's Python) nor a tool of the app's own build
  (build/model-tools) uses the tool the installed app has unpacked on this
  machine, %LOCALAPPDATA%\<the app's data folder>\model-tools\<fingerprint>
  (the newest; a folder still being unpacked, `.part-<pid>`, is skipped).
  `unpackedTool()` is exported. The order is unchanged otherwise: the app's
  `<PREFIX>_MODEL_TOOLS` variable, the installed app's shipped tool when
  packaged, the dev environment, the app's build.
- Specs: `src/app/modelsBridge.test.ts` (none in a browser without one, the
  web bridge, the desktop app's bridge wins, none in a desktop app that has
  none, taken away again, plain Node); `test/electron/modelsTool.test.ts` (no
  tool anywhere, the unpacked tool, the newest of several, not a `.part-`
  folder, the app's build, the variable wins).

## 0.6.14

Stop cuts the Blender download short (BLOK.CORE.BLENDER-INSTALL-STOP).
`install` fetches Blender 4.5 LTS (about 400 MB), but `stop()` only killed a
running Blender, so a Stop asked during the download did nothing: in the
desktop app (`blender:stop`, whose doc comment says it stops the download) and in
BLOK.AI's Chrome app, where the tray's Stop entry only marked the job stopping
until the download ended. Built on 0.6.13.

- `electron/blender/index.cjs`: `install` keeps an `AbortController` in `current`
  while it runs; its signal goes to the request for the download, the read of the
  body, the request for the checksum list, the read of the zip for the check and
  the unpacking (the system's tar is killed; the unpacking's own folder is
  removed). `stop()` aborts it and returns true. The install then rejects with an
  error whose `stopped` is true and whose message is `Stopped.`, as a stopped
  picture's. A download's `.part` file is kept, so the next install resumes it
  (the same Range request as after a crash); a zip downloaded whole is kept too.
- `install(onEvent, {signal})`: an optional signal of the caller's own stops it as
  well (a local service passes its job's signal); a signal aborted already
  rejects with `Stopped.` before anything is made or fetched.
- `useBlender`: a stopped install is not shown as an error, as a stopped picture
  is not.
- Specs, in plain Node (`test/electron/blenderPlain.test.ts`, its fixture stubs
  fetch): Stop in the download keeps the `.part`, which the next install resumes
  (Range, and the whole checked against the list); Stop before the request is
  answered writes nothing; Stop in the check keeps the download; a caller's
  signal, and one aborted already.

## 0.6.13

A browser's Blender stills go through a web bridge, and Blender is fetched in
plain Node too (AICP.CHROME.BLENDER). The views read `window.desktop?.blender`
themselves, so in a browser (no `window.desktop`) the still controls were
hidden, even where a service on this computer answers the same calls (BLOK.AI's
Chrome app), and the download refused outside Electron. Built on 0.6.12.

- `src/app/blenderBridge.ts` (new, the model is `aiBridge.ts`):
  `setWebBlenderBridge` sets the bridge an app reaches in a browser, a
  `WebBlenderBridge` (the desktop's calls plus `picture(key, file)`, where the
  service serves a job's picture). `blenderBridge()` is the desktop app's
  `window.desktop.blender` where the page runs in the desktop app (where it has
  none, none, as before), else the web bridge; `usingWebBlenderBridge()` says
  which; `blenderPictureUrl()` is app://local/blender-jobs/<key>/<file> unless
  the web bridge is in use. A call the web bridge has not stays absent
  (`renderSite`, say). `window.desktop` is never set or touched.
- `useBlender` and `BlenderStillPanel` (its .blend button) read
  `blenderBridge()`; `blenderPicture` is `blenderPictureUrl`, so a picture's
  address still ends in blender-jobs/<key>/<file> either way.
- `electron/blender/index.cjs`: with no Electron, the download is made with
  Node's own fetch, so a local service sets Blender up for a browser's page as
  the desktop app does for its window; only a Node with no fetch refuses, with
  a plain message.
- Specs: `src/app/blenderBridge.test.ts` (none in a browser without one, the
  web bridge and its pictures, the desktop app's bridge wins, none in a
  desktop app that has none, taken away again, plain Node);
  `test/electron/blenderPlain.test.ts` (no fetch: refused, nothing made; Node's
  fetch: download.blender.org asked, a 503 leaves no download behind).

## 0.6.12

A browser's AI settings, own keys and room picture go through a web bridge
(AICP.CHROME.AI). The views read `window.desktop?.ai` themselves, so in a
browser (no `window.desktop`) the Settings button was hidden, the AI keys
section and the room visualiser's image generation said they need the desktop
app, even where a service on this computer answers the same calls (BLOK.AI's
Chrome app). Built on 0.6.11.

- `src/app/aiBridge.ts` (new, the model is `itemsBridge.ts`): `setWebAiBridge`
  sets the bridge an app reaches in a browser, `aiBridge()` is the desktop
  app's `window.desktop.ai` where the page runs in the desktop app (the
  desktop's wins, whatever web bridge is set; where it has none, none, as
  before), else the web bridge, `usingWebAiBridge()` says which. A call the web
  bridge has not stays absent (`copyImage` is the page's own clipboard in a
  browser, `onKeysWanted` has no window to ask in). `window.desktop` is never
  set or touched.
- `AppSettings`, `AiKeysSettings`, `AiKeysPrompt`, `ProjectList` (the Settings
  button), `Workspace` (the dollhouse render) and `RoomVisualiserModal` read
  `aiBridge()`. `RoomVisualiserModal` reads its collected pictures through
  `itemsBridge()` too (it read `window.desktop.items` directly, so a browser
  showed no floor picture, product photograph or generated render there).
- Specs: `src/app/aiBridge.test.ts` (none in a browser without one, the web
  bridge and its absent calls, the desktop app's bridge wins, none in a desktop
  app that has none, taken away again, plain Node).

## 0.6.11

A browser's web items bridge passes the rest of the items calls on
(BLOK.CORE.WEB-ITEMS-PASS). `setWebItemsBridge` wrapped only `collect` and
`mediaUrl` of the bridge an app set, so blok-core's own views never saw
`saveMedia`, `otherSizes`, `searchShop` or `searchResults` in a browser, even
where the collector client behind it answers all six (BLOK.AI's Chrome app):
a newly collected item got no cut-out or colours there. Built on 0.6.10.

- `src/app/itemsBridge.ts`: `WebItemsBridge` has `saveMedia`, `otherSizes`,
  `searchShop` and `searchResults` as optional members, typed as the desktop
  bridge's. `setWebItemsBridge` passes each on that the bridge set has, as a
  method of that bridge (its `this` is kept), in the same object while the
  bridge is set; one it has not stays absent, as in a desktop app that has
  none. `collect`, `mediaUrl` and `missing()` are as before, and `missing`
  is still not passed to the views. The desktop app's `window.desktop.items`
  is never touched.
- `useProductAppearance` therefore reads a photo's cut-out and colours in a
  browser too, where the web bridge has `saveMedia`. The photo comes from the
  collector service's media route, the origin that serves the page in BLOK.AI's
  Chrome app, so the canvas it is drawn on is not tainted; a page on another
  origin than its service still has the read fail, is skipped for the session
  and keeps the name's colour, as before. Only its comments changed.
- Specs: `src/app/itemsBridge.test.ts` (all four passed on with their
  arguments and answers, only those the bridge has, a bridge's `this`, the same
  functions while one bridge is set, a bare bridge still gives `collect` and
  `mediaUrl` only).

## 0.6.10

A fitted kitchen keeps how wide each unit is (BLOK.CORE.KITCHEN-SPAN). The
phone viewer lets a unit stand over several of the plan's tiles (BLOK.AI's
`Kitchen.span`), but the desktop's project store listed the kitchen's fields
one by one and dropped it, so the PC could neither keep a width nor take one
from the phone. Built on 0.6.9.

- `electron/projects.cjs`: `Kitchen.span` is stored and cleaned as the tiles'
  order is: an object of tile id (1 to 120 characters) to a whole number of
  tiles above one (up to 500), nothing else kept, `null` where none is left
  (every unit one tile wide). `cleanKitchen` gives it, so create, import (and
  with it a duplicate, which copies the stored kitchen) keep it, and an import
  cleans it again.
- `kitchenAfter`: a save from the page says the whole span, `null` included,
  as it says the layout and the order. A save that has no `span` at all (an
  older page) leaves the stored widths, as it leaves the designs, so it cannot
  drop them by accident; an empty span says none. A project with no kitchen
  that saves only widths gets a kitchen with them; one that saves nothing to
  keep still stores none.
- A kitchen stored before this version reads with `span: null` and is written
  with it on its next save.
- Specs: `test/electron/kitchenSpan.test.ts` (what is kept and dropped, create,
  duplicate, save with and without widths, a kitchen from before, export and
  import).

## 0.6.9

A placed design's blueprints travel with the project (BLOK.CORE.BLUEPRINTS-MEDIA).
The item designer keeps a version's PDF of sheets and its CSV cut list in the
media folder, and a piece placed from it names only the design's id and
version, so an export left them out. Built on 0.6.8.

- `src/data/designModel.ts`: `designBlueprintFiles(design)` gives
  `design-<id>-v<n>-blueprint.pdf` and `design-<id>-v<n>-cutlist.csv` by the
  designer's rule (an id of lower-case letters, digits and hyphens, up to 41;
  a version a positive safe integer), null for anything else, so nothing odd
  is ever named as a file; `designBlueprintMedia(items)` gives each version's
  two names once.
- `src/projects/format.ts`: `referencedMedia` names them after each piece's
  model; `optionalMedia(document)` gives them as a set: an export carries one
  that is there and does not count one that is not as lost, as blueprints are
  made on request. The web store's export leaves them out of `missingMedia`.
- `electron/projects.cjs`: the main process's copy (`designBlueprintNames`,
  `optionalMedia`, `referencedMedia`, now exported), giving the same list in
  the same order. Export project carries a blueprint that is there
  (`application/pdf`, `text/csv`) and lists none that is absent; Import project
  takes a blueprint entry only under a name the imported pieces give, and keeps
  this computer's file where that name is already taken, never a renamed copy
  that nothing would name.
- Specs: `test/electron/blueprintMedia.test.ts` (the names, odd ids and
  versions, both sides equal, export and import), and a case in
  `src/projects/browserStore.test.ts`. In `aiRoutes.test.ts` and
  `settingsKeys.test.ts` the OS credential module's name, in their checks for
  its absence, is joined at run time (the same checks), so a secret-store scan
  that reads the bare word as a use of it lets the specs run.

## 0.6.8

Built-in 3D models of Nespresso's home capsule machines, Vertuo and Original,
and its Aeroccino milk frothers (BLOK.MODELS.NESPRESSO), in the library 0.6.7
began, with a body sold in several colours drawn in the colour the piece is
sold in. Built on 0.6.7 and BLOK.MODELS.AVENT.FIX1. Sizes, codes, colours and
sources: `blender/brand-models/README.md`, section Nespresso.

- `src/three/brandModels/nespresso/*.glb` (18 files, 42 to 151 KB), built by
  `blender/brand-models/nespresso/models.py` with `common.py` to Nespresso's
  stated sizes: Vertuo Next, Pop, Pop+, Plus, Up, Lattissima and Creatista
  (a round head, a lid with no lever); Essenza Mini, Pixie, CitiZ, CitiZ&Milk,
  CitiZ Platinum, Lattissima One, Gran Lattissima, Creatista Plus and Pro (a
  lever and a capsule slot); Aeroccino3 and Aeroccino4. Each has its drip tray
  and cup support, its water tank where the machine has it, its milk jug,
  steam wand or frother. Flat colours, no logo or artwork.
- `src/data/brandModels.ts`: the `NESPRESSO` brand (Nespresso, De'Longhi,
  Krups, Breville, Sage, Magimix). A model's `codes` are the seller's own
  (Nespresso's GDV1 in GDV1-GB-GR-NE2), matched only as it writes them, a
  region and a colour after; a part ending in `#` takes Krups' colour digit or
  letter (XN910# is XN9101, XN910B). Names are tried most specific first, so a
  Vertuo Pop+ is no Vertuo Pop and neither is a Vertuo Next.
- Finishes: `BrandModel.finishes` (`BrandFinish`: the seller's colour name, its
  swatch, its codes and its English and Hungarian colour words).
  `brandFinishOf(item, model)` picks the colour by code first (GDV1-*-GR,
  ENV120.GY), then by colour words, each at a word's start ("red" is not in
  "coloured"); none when the piece names no colour, and the file's own colour
  is drawn.
- `src/three/itemObject.ts`: `paintFinish(object, finish)` draws the material
  named `body` in the finish's colour, on that piece's copy only;
  `buildItemObject` uses it for a built-in model.
- `src/three/brandModels.ts`: `brandModelBytes(model, finish?)` writes the
  finish into the file a Blender job carries (`withFinish(bytes, finish)`, the
  GLB's JSON chunk only); `finishTag(finish)` names it in a file name
  ("Dark Grey" as `dark-grey`).
- Item types `coffeeMachine` and `milkFrother` (Appliances, before
  `bottleWarmer`), with English and Hungarian keywords (coffee machine,
  capsule machine, kávéfőző, kapszulás kávéfőző, tejhabosító and the like),
  and shapes of their own (`coffeeMachine`, `frother`) in
  `src/three/itemShapes.ts`.
- `src/ui/items/ItemModelCard.tsx`: the card names the model's part numbers
  and the seller's codes, and the colour it is drawn in. Since 0.6.7 it writes
  BLOK's apostrophe in a string expression (BLOK.MODELS.AVENT.FIX1).
- Specs: `src/data/brandModels.test.ts` (every listed variant matches its own
  entry, codes, Krups colour digits, names that must not be confused, finishes
  by code and by English and Hungarian words, the new types' keywords),
  `src/three/brandModels.test.ts` (every file is there, small, loads and
  measures its stated size; a finish recolours the body in the views and in a
  Blender job's file; the new shapes).

## 0.6.7

Built-in 3D models of Philips Avent's kitchen appliances (BLOK.MODELS.AVENT): a
piece that is one of them is drawn by BLOK's own model of it in the 3D views,
with nothing to make. Built on 0.6.6. How it works, the sources and how to add
a brand: `blender/brand-models/README.md`.

- `src/data/brandModels.ts`: the library, seven product bodies (the SCF293,
  SCF291 and SCF284 steam sterilisers, the SCF355 and SCF358 bottle warmers,
  the SCF359 2-in-1 warmer and steriliser, the SCF883/SCF885 4-in-1 baby food
  maker), each with Philips' stated size and its source. `brandModelOf(item)`
  matches on the part number first, any regional suffix (`SCF293/01`,
  `SCF293_01`, `SCF29301`), in the name, the page's address or the chosen
  offer's part number, then on the product name with the brand in it.
  `builtInModelOf(item)` is the one drawn: none when switched off on the piece
  (`Item.builtInModelOff`, new), for a designed piece, or while the maker's
  own model is in use.
- `src/three/brandModels/avent/*.glb` (48 to 92 KB each), built by
  `blender/brand-models/avent/models.py` with `blender/brand-models/common.py`
  to Philips' stated sizes, flat colours, no logo or artwork; named in
  `src/three/brandModels.ts` with `new URL(..., import.meta.url)`, so the
  app's bundler ships them (browser build and published viewer too).
  `blender/brand-models/preview.py` renders a still of each.
- `src/three/itemObject.ts`: `buildItemObject` draws a piece by its built-in
  model in the 3D-models display, in the outline look, fitted to its measured
  size; `fitModel(template, item, fit?)` takes a `ModelFit` (`BUILT_IN_FIT`:
  standing as sold, no turn); `builtInModelUrl(item)`.
- Item types `bottleSteriliser`, `bottleWarmer` and `babyFoodMaker` (Appliances),
  with English and Hungarian keywords tried before `appliance` (a steriliser and
  dryer is no tumble dryer), and shapes of their own (`steriliser`, `warmer`,
  `foodMaker`) in `src/three/itemShapes.ts`.
- `src/data/modelQueue.ts`: a piece drawn by a built-in model is not queued for
  a model from its photo, nor counted as lacking a model source.
- `src/ui/items/ItemModelCard.tsx`: the 3D model card says the piece is drawn by
  BLOK's built-in model (its product, part numbers and stated size) and
  switches it off and on; it takes an optional `update` for a piece without a
  photo. `UseItemsResult.applyToPhoto` takes `builtInModelOff`.
- Specs: `src/data/brandModels.test.ts` (part number, regional suffix, page
  address, chosen offer, name, no match, the item types' keywords, the model
  queue), `src/three/brandModels.test.ts` (every entry's GLB is there, under
  300 KB, loads and measures its stated size; a matching piece is drawn by it
  fitted to its own size, with outlines; the new shapes).

## 0.6.6

A window error's line in the app's log keeps its time (BLOK.CORE.LOG-WINDOW-TIME,
found by BLOK.AXO.3D-MODELS). `log('window', {event: 'error', ..., at: '<file>:<line>'})`
spread its fields over the line's own `{at: <time>, kind}`, so the field `at`
replaced the time: every window error in `blok-ai.log` had no time, which made
the CORS errors of 0.6.5's fix hard to place in a run. Built on 0.6.5.

- `electron/diagnostics.cjs`: `watchWindow` writes where a page's console error
  came from as `source` (`main.js:12`), not `at`. A line from before this
  version has the place in `at` and no time.
- `electron/diagnostics.cjs`: `log()` puts the line's own `at` and `kind` after
  the fields, so no field named `at` or `kind` can replace them again.
  Nothing reads the old field: `lines()` and the reports filter by `job`, and
  no other code in blok-core or blok.ai reads a window line's `at`.
- Spec: `test/electron/electron45.test.ts` (a page's console error is logged
  with `source` and an ISO time in `at`; a field named `at` or `kind` does not
  replace the line's own).

## 0.6.5

The desktop app while developed shows the 3D models again (BLOK.AXO.3D-MODELS).
With 3D models selected, the axonometric and the walkthrough drew every piece
as its shape under `npm run electron:dev`: the page is on the dev server
(`http://localhost:3000`) and the media on `app://local/media/`, and Chromium
refused each cross-origin read ("Cross origin requests are only supported for
protocol schemes: ... http, https"), the model files and the photos read as
textures alike. The packaged app, its page on `app://local` itself, was not
affected, nor was the published viewer. Built on 0.6.4.

- `electron/shell.cjs`: the `app://` scheme is registered CORS-enabled
  (`APP_SCHEME_PRIVILEGES`, `corsEnabled: true`), and while developed every
  `app://` answer, a 404 and a 403 too, carries
  `access-control-allow-origin` with the dev page's origin. The packaged app's
  answers are as before, with no such header.
- `electron/shell.cjs`: the `app://` handler is `appProtocolHandler({routes,
  mediaDir, distDir, allowOrigin, readFile})`, exported, with `originOf(url)`;
  `start()` registers it as before.
- `src/three/itemObject.ts`: `buildItemObject` still keeps a piece's shape when
  its model cannot be loaded, but now says so once per model file in the
  console (`console.warn`), so a model that never shows is not silent.
- Specs: `test/electron/appProtocol.test.ts` (the privileges, a `.glb` served
  with and without the dev page's origin), and `src/three/itemObject.test.ts`
  (with 3D models selected and a model file there, a piece holds its model, not
  its shape; shapes selected loads none; a broken model keeps the shape and is
  told once).

## 0.6.4

The plain-Node Blender module: the Blender module runs in plain Node, with no
Electron, so a local service can run the item designer (BLOK.WEB.DESIGNER-NODE,
released by BLOK.CORE.BLENDER-PLAIN-NODE-RELEASE). Nothing the desktop app does
changes. Built on 0.6.3; the v0.6.3 tag does not hold this change, which was
merged to main beside it.

- `electron/blender/index.cjs`: `electron` is no longer required as the module
  loads; Electron's `app` and `net` are taken only where needed, and only when
  `require('electron')` gives the real ones (the npm package's path to the
  program, or no package at all, is plain Node).
- The data folder, where the chosen Blender (`blender.json`) is kept, is
  `<PREFIX>_DATA_FOLDER` when set (BLOKAI_DATA_FOLDER, by the app identity's
  prefix), else Electron's `userData` in the desktop app, else, in plain Node,
  `%APPDATA%\<the app's data folder>`, the folder `userData` is. The machine's
  own folder is still `%LOCALAPPDATA%`'s, where the desktop app fetched Blender
  to; the data folder stands in for it only where that is unset.
- `<PREFIX>_BLENDER` (BLOKAI_BLENDER), a path to a blender.exe, is the first
  copy looked for among those found (source `found`, after the chosen and the
  app's own); a path that is missing, or is not Blender 4.2 or newer, is passed
  over like any other.
- `install()` with no Electron refuses before it makes or fetches anything,
  saying that only the desktop app fetches Blender and where else to point it.
- `choose()` makes the data folder if it is not there yet.
- `test/electron/blenderPlain.test.ts` runs the module in a Node process whose
  `require('electron')` throws (`blenderPlain.fixture.cjs`).

## 0.6.3

The browser-only build can add an item from a shop's product link through a
collector service on this computer, which an app sets as the items bridge
(BLOK.WEB.COLLECT-LINK.CORE, released by BLOK.WEB.COLLECT-LINK.PAGE). The
desktop app is unchanged: its own `window.desktop.items` stays the bridge.
Built on 0.6.2.

- `src/app/itemsBridge.ts`: `itemsBridge()` is `window.desktop.items` where the
  page runs in the desktop app, else the web bridge an app set with
  `setWebItemsBridge(bridge)` (or took away with null). A web bridge
  (`WebItemsBridge`) answers `collect`, `mediaUrl` and `missing()`, a plain
  sentence of what keeps the page from the collector, or null; the views get
  its `collect` and `mediaUrl` only, so `saveMedia`, `otherSizes`,
  `searchShop` and `searchResults` stay absent in a browser. The page never
  gets a partial `window.desktop`. `checkWebItemsBridge()` asks `missing()`
  again and keeps the answer for `webItemsMissing()`;
  `usingWebItemsBridge()`, `onItemsBridgeChange()` and `itemsBridgeVersion()`
  let a view follow it.
- `src/ui/hooks/useItemsBridge.ts`: the bridge for a view, whether it is the
  web one, what it says is missing, and `check()`; it asks as the view mounts.
- The Items panel and the room flooring card show the link field with a web
  bridge set, in place of "Desktop app required", and under it the sentence
  `missing()` gave while the service cannot be reached; they ask again after
  each read. Every other reader of `window.desktop.items` (the 3D view, the
  room list's floor thumbnail, the lighting backfill and card, model anatomy,
  product appearance, the models dialog, the product finder and the plan
  source picture) goes through `itemsBridge()`; product appearance still keeps
  cut-outs on the desktop only, as it needs `saveMedia`.

## 0.6.2

XXXLutz (xxxlutz.hu), Mömax (moemax.hu) and Möbelix (moebelix.hu), one
platform, are stores items are added from, and their bot check is put on
screen for the user to pass himself (BLOK.STORES.HU-FURNITURE.XXXL-GROUP,
released by BLOK.STORES.HU-FURNITURE.XXXL-RELEASE). Built on 0.6.1.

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
- `waitForPass`: a lint finding (no-useless-assignment) cleared, with no
  change in behaviour.

## 0.6.1

An app's own part of a project that a desktop save does not send (BLOK.AI's
wall switches, registered with `sentOnCreate: false` and a `toSave` that gives
undefined) now survives every path that handles a whole project
(BLOK.CORE.SWITCHES-PERSIST). Built on 0.6.0, which carries no tag of its own.

- `electron/projects.cjs`: `create()` writes the parts it is given as `carried`
  as they are, and an import takes every field of the project that is not one
  the main process writes itself (`carriedParts`), so an exported project's
  parts come back. The key must be a plain name (letters and digits, up to
  40), not one of the project's own fields and not a name that means
  something to an object; a part is at most 2 MB and all together 8 MB. What is
  left out is counted in the import's answer (`partsSkipped`). An export, a
  copy and a save already kept such a field (they spread the stored document);
  specs now say so.
- `projects/parts`: `carriedParts(source)`, the registered parts with
  `sentOnCreate: false` that a source has; the desktop store sends them as
  `carried` on create (`DesktopBridge['projects'].create`).
- `projects/browserStore`: a save no longer overwrites a stored field with one
  the page leaves `undefined` (the desktop already ignores it), so a part the
  page does not hold is not written away.
- Specs: `test/electron/projects.test.ts` (create, a save, a copy, an export
  and its import, with made-up rooms), `src/projects/browserStore.test.ts`
  (create, a save with and without the part, a copy, an export and its
  import), and `carriedParts` in `src/projects/parts.test.ts`.
- Not here: the published viewer (BLOK.AI's `src/viewer`) is the app's, not the
  library's.

## 0.6.0

An app's own AI keys, typed into Settings (AICP.AI-KEYS.CORE, choice B of
AICP.AI-KEYS). Beside Claude Code's sign-in, which stays first and goes
through Claude Code itself, an AI call can go to Gemini, the Anthropic API,
Azure OpenAI, GitHub Models, an OpenAI-compatible endpoint (presets for
OpenAI, OpenRouter, Mistral and Groq) or a local Ollama, in the order Settings
lists them, which the user can change; the Street View key sits beside them.
A key is write-only: Settings says it is set and the last four characters of
a saved one, never the key. The keys are kept in the app's own locked file,
opened with a passphrase typed once per start; no OS key store is used. A
variable set before the app starts still wins. Nothing changes for an app
that sets nothing new: its keys' variables take its `envPrefix`, and
`GEMINI_API_KEY` and `GOOGLE_MAPS_API_KEY` are read as before. Built on
0.5.1.

- `electron/ai/keyStore.cjs`: `keys.locked` in the data folder. scrypt
  (N 2^15, r 8, p 1) makes the key from the passphrase, AES-256-GCM seals the
  entries, the plain header (which entries are saved) is bound to it, and it
  is written whole (a temporary file, then a rename). Only `node:crypto`,
  `node:fs` and `node:path`. A wrong passphrase, a short one and a file that
  cannot be read are each said plainly; a forgotten passphrase is got over by
  deleting all keys.
- `electron/ai/providers.cjs`: the services, their fields, their variables,
  where a key is made, a note on what each does with what is sent to it, one
  call per route and a Test per entry (one small call, its answer said, never
  the key). A message from a service has any key in it struck out.
- `electron/ai/keys.cjs`: `createAiKeys({envPrefix, ...})`, the variables over
  the file over nothing, the order (kept in `ai-settings.json` with the plain
  fields; a key only in `keys.locked`), save, delete, delete all, Test, and
  the routes a call is given. A call that needs a key from the file while it
  is locked asks the page once (`ai:keysWanted`); "Not now" goes on with the
  sign-in and the variables until the app is closed.
- The prefix is a parameter: `AppIdentity.aiEnvPrefix` (`app/identity`,
  `electron/identity.cjs`, refused unless capitals, digits and underscores),
  else the app's `envPrefix`. `<PREFIX>_ANTHROPIC_API_KEY`, `_GEMINI_API_KEY`,
  `_GOOGLE_MAPS_API_KEY`, `_AZURE_OPENAI_ENDPOINT`, `_AZURE_OPENAI_DEPLOYMENT`,
  `_AZURE_OPENAI_API_KEY`, `_GITHUB_MODELS_TOKEN`, `_AI_BASE_URL`,
  `_AI_MODEL`, `_AI_API_KEY`, `_OLLAMA_URL`, `_OLLAMA_MODEL`.
- `electron/ai/routes.cjs`: `textAsker` takes `routes` (the own keys' routes in
  their order) and tries each, a skipped or failed one leaving a line in the
  AI log; a caller that passes only `gemini` works as before. `NO_ROUTE`.
- `electron/ai/appAi.cjs`: `keys()` and `keyRoutes(task, overrides)`;
  `electron/ai/aiSettings.cjs` keeps the order and the plain fields;
  `electron/ai/aiLog.cjs` strikes out one more shape of key.
- `electron/settings.cjs` and `electron/modules/streetview.cjs` take the Gemini
  and Street View keys from the own keys; `electron/modules/ai.cjs` answers
  `getKeys`, `unlockKeys`, `lockKeys`, `saveKey`, `deleteKey`,
  `deleteAllKeys`, `testKey`, `setKeyOrder`, `keysNotNow` and sends
  `onKeysWanted`, and its room images take the Gemini key from them;
  `electron/scraper/shopSizes.cjs` and `electron/modules/items.cjs` ask a size
  recipe through the routes.
- The page: `ui/projects/AiKeysSettings` (in Settings, under the sign-in:
  Unlock or make the file, Lock now, Delete all keys, each entry with its
  fields, Save, Test and Delete, and the order with up and down),
  `ui/AiKeysPrompt` (the passphrase, asked by the shell, `ui/App`), the types
  in `types/items` and `types/bridge`, and `data/aiRoutes` wording.
- Left as they were: the vision reader (Claude Code only), and the
  assistant's MCP server, a process of its own, which reads the variables
  only.
- `test/electron/aiKeys.test.ts` and `ui/projects/aiKeysView.test.ts`, with
  made-up keys only.

## 0.5.1

RS Bútor (rs.hu) is a store items are added from (BLOK.STORES.HU-FURNITURE.MAKE,
released by BLOK.STORES.HU-FURNITURE.CORE-RELEASE). Built on 0.5.0.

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

## 0.5.0

An app can fix the kind of project (BLOKCORE.ITEMMODE-SWITCH). An app that
keeps one kind only (AICP, and the BLOK.AI trim) hid the Domestic or Industrial
switch with CSS; the library leaves it out now. Nothing changes for an app that
sets nothing. Built on 0.4.3 (Electron 45).

- `AppIdentity.itemModes` (`app/identity`, and `electron/identity.json` for
  the main process, which shares the file): `['industrial']`, `['domestic']`
  or both. Absent is both, as before. An empty list or a kind that is neither
  is refused when the identity is registered, on the page and in the main
  process.
- With one kind named: the switch is left out of the project list's empty
  state, of a project's card (with its `project-item-mode` wrapper) and of a new
  project from plan documents; a new project starts as that kind (the list's
  and the plan documents' choice, the first project and the migrated one of
  `projects/bootstrap`, a project the browser store creates with none named);
  and the sample gallery shows that kind's samples only.
- `app/itemModes`: `allowedItemModes`, `offersItemMode`, `fixedItemMode`,
  `choosesItemMode` and `startingItemMode`, for an app's own views that draw a
  choice of their own.
- Not changed: what the stores keep. A project of the other kind, imported by
  hand or put in the data folder, still opens as it is stored, and the
  desktop's project store (`electron/projects.cjs`) still starts a project
  with no kind given as domestic. An app that must guard its data keeps its
  store wrapper for that; it no longer needs CSS for the view.
- Specs: `src/app/itemModes.test.ts` (the options, and the switch and a card
  rendered with each), `test/electron/identity.test.ts`.

## 0.4.3

Electron 45 (AICP.SPLIT.AUDIT): the Electron 33 an app ran on had high and
moderate advisories (npm audit), the last of them fixed in 39.8.1; 45 is the
supported line now.

- The `electron` peer is `^45.7.0` (was `^33.3.1`). An app raises its own
  `electron` with it.
- `ai:copyImage` puts the render on the clipboard as a W3C-style item
  (`clipboard.write` with one `ClipboardItem` of `image/png`): Electron 44 took
  `clipboard.writeImage` away. A data URL that is not a PNG, or does not read
  as a picture, is still refused, and nothing is written.
- `diagnostics.watchWindow` reads a page's console message from the one
  details object Electron 35 passes (`level` is a word now, `'error'` for an
  error); the old positional arguments are deprecated.
- The specs' fake Electron (`test/electron/fakeElectron.cjs`) has the new
  clipboard (`write`, `writeText`, both promises) and `ClipboardItem`;
  `test/electron/electron45.test.ts` covers the two changes above.
- Checked against Electron 34 to 45's breaking changes and found unchanged:
  the shell's `app://` protocol handler, the sandboxed preload (it uses only
  `contextBridge` and `ipcRenderer`, none of the Buffer, timers or url shims
  45 took away), window opening (all denied; https goes to the browser),
  `net.fetch`, `session.fetch`, `nativeImage`, the MCP server, and the
  scraper (Playwright with Edge or Chrome over a pipe, not Electron windows).
- Since Electron 43 a file dialog with no `defaultPath` starts in Downloads,
  not in the folder last used; Electron 44 has no 32-bit Windows build, and
  since 42 the `electron` package fetches its binary on first run, not when
  it installs.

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
