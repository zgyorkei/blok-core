---
id: blokco.brand-models
title: Built-in models of branded products
status: live
summary: BLOK's own 3D models of branded products (Philips Avent's kitchen appliances, Nespresso's capsule machines and milk frothers), built in Blender to the maker's stated size, matched to an item by part number or name and drawn in the 3D views with nothing to make.
---

# Built-in models of branded products

BLOK's own 3D models of products it knows by brand and part number (BLOK.MODELS.AVENT). A piece that is
one of them is drawn by it in the 3D views at once, with 3D models selected, in place of a model made from
its photo: nothing to make, nothing to download, in the desktop app, the browser build and the published
viewer alike (the files ship with the page). The item editor's 3D model card says it is BLOK's built-in
model, and switches it off and on again.

## How it fits together

- `src/data/brandModels.ts`: the library. Each entry is a product body: its id, brand, name, item type,
  the maker's part numbers (any regional suffix matches: SCF293/00, SCF293/01, SCF293_01 in a page's
  address, SCF29301), the words of its product name, its outer size as the maker states it, its colours
  and the source of the size. `brandModelOf(item)` finds the entry: the part number first (in the item's
  name, its page's address, or the part number and name of the offer it was chosen from), then the name,
  which must also carry the brand. A seller's own codes (`codes`: Nespresso's GDV1 in GDV1-GB-GR-NE2) match
  only as it writes them, a two-letter region and colour after; a part ending in `#` takes a colour digit or
  letter after it, as Krups writes them (XN910# is XN9101, XN910B). `builtInModelOf(item)` is the one the views draw: none when it is
  switched off on the piece (`builtInModelOff`), for a designed piece, or while the maker's own model
  (from its product page) is in use.
- Finishes (`finishes`, BLOK.MODELS.NESPRESSO): one body sold in several colours is one file and one entry.
  `brandFinishOf(item, model)` picks the colour the piece is sold in, by its code (GDV1-\*-GR, ENV120.GY) or
  else by its colour words in English or Hungarian (each word at a word's start: "red" is not in
  "coloured"); the views draw the file's material named `body` in it (`paintFinish`, on that piece's copy
  only), and `brandModelBytes(model, finish)` writes it into the file a Blender job carries (`withFinish`).
  A piece that names no colour is drawn in the file's own.
- `src/three/brandModels.ts`: each entry's GLB, named with `new URL(..., import.meta.url)` so the app's
  bundler ships it.
- `src/three/itemObject.ts` `buildItemObject`: draws a piece by its built-in model in the 3D-models
  display, fitted to the piece's own measured size as a maker's model is (`fitModel`, `BUILT_IN_FIT`:
  standing as sold, front to the front), in BLOK's architect's-model look (flat colours, a fine dark line
  where faces meet at more than 20 degrees). The item types `bottleSteriliser`, `bottleWarmer`,
  `babyFoodMaker`, `coffeeMachine` and `milkFrother` (`src/data/itemCategories.ts`, English and Hungarian
  keywords) have shapes of their own in `src/three/itemShapes.ts` for the Shapes display.
- `src/data/modelQueue.ts`: a piece drawn by a built-in model is not queued for a model from its photo.
- blok.ai's Blender render (`src/blender/scene.ts`) carries the built-in GLB with the job.

The look: flat colours, as the models made from photos are drawn, not a maker's materials. The files'
materials are plain colours (no textures), so they read the same in the views (`'outline'` look) and in
Blender, which keeps a file's own materials for a `'product'` style piece (`electron/blender/render.py`
would otherwise take colours from vertices, which these files do not have).

## Philips Avent (December 2026)

Philips' electric kitchen appliances in the Avent range as philips.co.uk sold them, with the outer size
Philips states (width x depth x height; Philips writes three figures, at times labelled W x H x D, and the
tallest is taken as the height where reading them as labelled would leave no room for the bottles inside).
Philips' pages give no colour for the whole; the parts lists name the parts' colours (white bodies,
filters and baskets, a grey base plate; a dark grey steamer lid and blade unit, a clear jug).

| Model file | Product | Part numbers (variants) | Size, mm | Source |
| --- | --- | --- | --- | --- |
| `avent/scf293.glb` | Premium steriliser and dryer | SCF293 (/00, /01, /02) | 304 x 191 x 378 | philips.co.uk/c-p/SCF293_01 and its leaflet |
| `avent/scf291.glb` | Advanced electric steam steriliser | SCF291 (/00, /01, /30) | 304 x 183 x 359 | philips.co.uk/c-p/SCF291_01 and its leaflet |
| `avent/scf284.glb` | 3-in-1 electric steam steriliser | SCF284 (/01 to /05) | 290 x 160 x 350 | Philips leaflet SCF284-287 |
| `avent/scf355.glb` | Fast bottle warmer | SCF355 (/07, /08, /09) | 160.4 x 148.55 x 139.9 | philips.co.uk/c-p/SCF355_09 |
| `avent/scf358.glb` | Premium fast bottle warmer | SCF358 (/00) | 160.4 x 148.55 x 139.9 | philips.co.uk/c-p/SCF358_00 |
| `avent/scf359.glb` | 2-in-1 warmer and steriliser Premium | SCF359 (/00, /20) | 150 x 210.5 x 260.4 | philips.co.uk/c-p/SCF359_00 |
| `avent/scf883.glb` | Premium 4-in-1 healthy baby food maker (steamer-blender) | SCF883 (/01, /02), SCF885 (/01) | 245 x 194 x 368 | philips.co.uk/c-p/SCF883_02 |

The full source of each (with the leaflets' addresses) is in its entry's `source` in
`src/data/brandModels.ts`. Not modelled: the microwave steriliser (SCF281), which is no appliance; the
2-in-1 food makers (SCF862, SCF870, SCF875), no longer sold; older warmers and sterilisers still listed
in some markets (SCF255, SCF276). Philips sells no Avent UV steriliser (its SCF291 page argues against
UV) and no formula or bottle maker.

## Nespresso (December 2026)

Nespresso's home capsule machines, both systems, and its Aeroccino milk frothers, as nespresso.com/uk sold
them (BLOK.MODELS.NESPRESSO), with the outer size Nespresso states, width x depth x height, on the product
page or in its range's comparison table. De'Longhi, Krups, Breville, Sage and Magimix build them. Part
numbers: the makers' that Nespresso's pages name (EN510, EN640, EN650, ENV300, SVE850), else as retailers
list them; Nespresso's own codes (body, region, colour, maker: GDV1-GB-GR-NE2) as its UK shop sells them,
with each colour's name and swatch (a pure black drawn as a near black).

| Model file | Product | Part numbers; Nespresso codes | Size, mm | Colours |
| --- | --- | --- | --- | --- |
| `nespresso/vertuo-next.glb` | Vertuo Next | ENV120, XN910; GCV1, GDV1 | 142 x 429 x 314 | 7 |
| `nespresso/vertuo-pop.glb` | Vertuo Pop | ENV90, XN920; GCV2, GDV2 | 136 x 426 x 250 | 5 |
| `nespresso/vertuo-pop-plus.glb` | Vertuo Pop+ (tank at its side) | ENV92; GCV6 | 219 x 356 x 265 | 1 |
| `nespresso/vertuo-plus.glb` | VertuoPlus (tank at its side) | ENV150, ENV155, XN903; GCB2, GDB2 | 220 x 349 x 325.1 | 2 |
| `nespresso/vertuo-up.glb` | Vertuo Up (tank at the back) | ENV200, XN940, BNV620; MC1, MD1 | 120 x 490 x 255 | 4 |
| `nespresso/vertuo-lattissima.glb` | Vertuo Lattissima (milk jug) | ENV300; GDV5 | 190 x 407 x 315 | 2 |
| `nespresso/vertuo-creatista.glb` | Vertuo Creatista (steam wand) | SVE850, BVE850; GCV5 | 245 x 417 x 322 | 2 |
| `nespresso/essenza-mini.glb` | Essenza Mini | EN85, XN110; C30 | 84 x 330 x 204 | 3 |
| `nespresso/pixie.glb` | Pixie | C62, D62 | 116.6 x 324.2 x 234.6 | 3 |
| `nespresso/citiz.glb` | CitiZ | EN167, XN740; C113, D113 | 130 x 372 x 278 | 5 |
| `nespresso/citiz-milk.glb` | CitiZ&Milk (an Aeroccino beside) | EN267, XN760; C123, D123 | 219 x 372 x 278 | 4 |
| `nespresso/citiz-platinum.glb` | CitiZ Platinum | D140 | 130 x 389 x 274 | 2 |
| `nespresso/lattissima-one.glb` | Lattissima One (milk jug) | EN510; F121 | 154 x 324 x 256 | 2 |
| `nespresso/gran-lattissima.glb` | Gran Lattissima (milk jug) | EN640, EN650; F531 | 203 x 367 x 276 | 2 |
| `nespresso/creatista-plus.glb` | Creatista Plus (steam wand) | BNE800; J520 | 171 x 393 x 308 | 2 |
| `nespresso/creatista-pro.glb` | Creatista Pro (steam wand) | BNE900; J620 | 196.5 x 429.4 x 327.5 | 1 |
| `nespresso/aeroccino3.glb` | Aeroccino3 | 3694 | 90 x 90 x 186 | 1 |
| `nespresso/aeroccino4.glb` | Aeroccino4 | 4192, 4194 | 100 x 100 x 170 | 1 |

Each entry's `source` in `src/data/brandModels.ts` names its page and the figures as written there. Read
with care: the Vertuo Up's tank turns to the back or the side (12 x 49 or 22 x 39 cm; drawn at the back, the
page's own figure); the Creatista Pro's page labels 429.4 x 327.5 x 196.5 as W x D x H in cm, which are its
depth, height and width in mm (its comparison table: 19.6 x 42.9 x 32.8 cm); the VertuoPlus size is a Krups
retailer's, as Nespresso's page states none. Not modelled: VertuoLine and Vertuo Evoluo, Inissia, Lattissima
Touch and Pro, Essenza Plus, CitiZ Platinum&Milk and the Barista recipe maker, none of them with a size on
Nespresso UK's pages in December 2026 (most no longer sold there).

## Building the files

The models are Blender scripts, run headless with Blender 4.5:

    blender -b --factory-startup --python blender/brand-models/<brand>/models.py -- [id ...]

Each writes `src/three/brandModels/<brand>/<id>.glb`, fitted exactly to the size in `MODELS` (the
maker's), standing on the ground, centred, its front towards Blender's -Y (glTF's +Z, a piece's front in
BLOK). `common.py` holds what every brand builds with: parts lofted through rings of one outline (a
rounded box, an oval, a circle), a knob or a light on a front face, a plain box, a loop handle, and the
export. Proportions and the maker's colours only: no logo, artwork, photo or mesh of the maker's.

A still of each, to look at it:

    blender -b --factory-startup --python blender/brand-models/preview.py -- src/three/brandModels/avent <out folder> [id ...]

## Adding a brand

1. `blender/brand-models/<brand>/models.py`, built with `common.py`, writing
   `src/three/brandModels/<brand>/<id>.glb` (each well under 1 MB; the Avent files are 48 to 92 KB, the
   Nespresso ones 42 to 151 KB). A body sold in several colours names its main material `body`.
2. Its entries in `src/data/brandModels.ts`: a `Brand` with the words its name or brand field has, and its
   models, added to `BRANDS`. Order the models so a more specific name is tried first.
3. A line per file in `src/three/brandModels.ts`.
4. An item type and a shape for a new kind of product, if it has none (`src/types/items.ts`,
   `src/data/itemCategories.ts`, `src/three/itemShapes.ts`).

The specs (`src/data/brandModels.test.ts`, `src/three/brandModels.test.ts`) check every entry's file is
there, small, loads and measures its stated size, every listed variant matches its own entry, the matching
by part number, suffix, code and name, and a finish's colour in the views and in a Blender job's file.
