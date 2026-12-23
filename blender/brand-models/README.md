---
id: blokco.brand-models
title: Built-in models of branded products
status: live
summary: BLOK's own 3D models of branded products (Philips Avent's kitchen appliances first), built in Blender to the maker's stated size, matched to an item by part number or name and drawn in the 3D views with nothing to make.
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
  which must also carry the brand. `builtInModelOf(item)` is the one the views draw: none when it is
  switched off on the piece (`builtInModelOff`), for a designed piece, or while the maker's own model
  (from its product page) is in use.
- `src/three/brandModels.ts`: each entry's GLB, named with `new URL(..., import.meta.url)` so the app's
  bundler ships it.
- `src/three/itemObject.ts` `buildItemObject`: draws a piece by its built-in model in the 3D-models
  display, fitted to the piece's own measured size as a maker's model is (`fitModel`, `BUILT_IN_FIT`:
  standing as sold, front to the front), in BLOK's architect's-model look (flat colours, a fine dark line
  where faces meet at more than 20 degrees). The item types `bottleSteriliser`, `bottleWarmer` and
  `babyFoodMaker` (`src/data/itemCategories.ts`, English and Hungarian keywords) have shapes of their own
  in `src/three/itemShapes.ts` for the Shapes display.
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

## Building the files

The models are Blender scripts, run headless with Blender 4.5:

    blender -b --factory-startup --python blender/brand-models/avent/models.py -- [id ...]

Each writes `src/three/brandModels/<brand>/<id>.glb`, fitted exactly to the size in `MODELS` (the
maker's), standing on the ground, centred, its front towards Blender's -Y (glTF's +Z, a piece's front in
BLOK). `common.py` holds what every brand builds with: parts lofted through rings of one outline (a
rounded box, an oval, a circle), a knob or a light on a front face, a plain box, a loop handle, and the
export. Proportions and the maker's colours only: no logo, artwork, photo or mesh of the maker's.

A still of each, to look at it:

    blender -b --factory-startup --python blender/brand-models/preview.py -- src/three/brandModels/avent <out folder> [id ...]

## Adding a brand

1. `blender/brand-models/<brand>/models.py`, built with `common.py`, writing
   `src/three/brandModels/<brand>/<id>.glb` (each well under 1 MB; the Avent files are 48 to 92 KB).
2. Its entries in `src/data/brandModels.ts`: a `Brand` with the words its name or brand field has, and its
   models, added to `BRANDS`. Order the models so a more specific name is tried first.
3. A line per file in `src/three/brandModels.ts`.
4. An item type and a shape for a new kind of product, if it has none (`src/types/items.ts`,
   `src/data/itemCategories.ts`, `src/three/itemShapes.ts`).

The specs (`src/data/brandModels.test.ts`, `src/three/brandModels.test.ts`) check every entry's file is
there, small, loads and measures its stated size, and the matching by part number, suffix and name.
