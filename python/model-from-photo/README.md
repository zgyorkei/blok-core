# 3D model from a product photo

Makes a 3D model of a product from its photo's cut-out, for an app's 3D views. The app
cuts the product out of its photo first (`blok-core/src/data/productImage.ts`); this tool turns the
cut-out into a GLB the app fits to the item's measured size.

```powershell
python model.py fetch --weights "$env:LOCALAPPDATA\<the app's data folder>\models\TripoSR"
python model.py make --weights "$env:LOCALAPPDATA\<the app's data folder>\models\TripoSR" `
  --input sofa-cutout.png --output sofa.glb --width 1.58 --depth 0.75 --form general
```

It reports in JSON lines on stdout, as the floor plan tool does: `step`, `log`, `done`,
`error`. The app runs it through [electron/models.cjs](../../electron/models.cjs).

## How

**Reconstruction** is [TripoSR](https://github.com/VAST-AI-Research/TripoSR), by Stability
AI and Tripo AI, under the MIT licence: one picture in, a mesh with its colours on its
vertices out. Its code is here, in `tsr/`, taken from its Hugging Face Space, with
blok-core's changes marked (`blok-core:` in a comment):

- marching cubes by scikit-image instead of `torchmcubes`, which builds only from GitHub;
- `rembg` and `imageio` imported only where used, which the tool never calls (rembg fetches
  its model from GitHub; the app hands over its own cut-outs);
- the image encoder's config read from a local folder, so a run needs no network once
  the weights are here.

The cut-out is put on mid grey, the product filling 85% of a 512-pixel square, as TripoSR
was trained. On an 8-core laptop CPU a model takes about 45 seconds at the resolution the
app asks for (160), most of it the reconstruction and the surface.

**Straightening.** TripoSR rebuilds the object as its own fixed camera sees it, looking
along −x with z up. A product photo is taken from a little above, so the object comes out
leaning back by that angle, and facing the camera rather than square to anything. The
tool turns it:

- the box that fits it tightest gives its own axes;
- of those, the one nearest z is up;
- of the two across, the item's width runs along the longer one when the item is wider
  than deep, the shorter otherwise, and its front is the face of the other that looks
  towards the camera;
- it is written with its width along x, up along y, front towards +z, standing on y = 0
  and centred, as the app's 3D views place a piece.

On a sofa, a KALLAX shelf, a HAUGA cabinet and a table set this put every front right.
When it does not, the app turns the model a quarter at a time.

**Simplifying** ([outline.py](outline.py), `--style outline`, the default). TripoSR's
surface reads as clay, painted with the photo's shading, and goes wrong where one photo
cannot say. So its mesh is used for the shape only:

- it is drawn from the front, the side and above, at 256 pixels along its longest side,
  384 for a round or general piece, and each silhouette cleaned of specks and pinholes, a
  real gap between legs kept;
- `--form box` (a television, soundbar, subwoofer): its box;
- `--form case` (a bookcase, cabinet, wardrobe, rack): its box; the front's
  depth, from the mesh, shows its compartments, each squared to the rectangle it mostly
  fills, their edges lined up where they nearly meet, cut to their own depth, or through
  where nothing is behind them; a strip down an outer edge is perspective, not a shelf;
- `--form round` (a pot, bowl, bin, tank): turned from its half-width at each height,
  seen from the front and the side, the profile simplified to straight lines within 0.6%
  of the size, close enough to keep a pot's rim and a saucer's lip;
- `--form general`, anything else, a surround speaker or a console among them: each
  silhouette simplified to straight lines (within 1% of the size), extruded and
  intersected with the others, the boolean work done by
  [manifold3d](https://github.com/elalish/manifold); then the front's recesses carved, as
  the seat between a sofa's arms;
- each flat face, or band of a turned thing, takes one colour from a palette of three
  found by k-means: the photo's own. TripoSR's colours come out dimmed, a white console
  grey, terracotta brown, but keep which parts are light and which dark; so each face
  takes the cut-out's colour at the same place in order of lightness, weighted by how much
  of the model it covers, its lightest and darkest 4% (glints, shadows) left out. The
  colours are written as linear light, as a GLB's vertex colours are read; written as the
  photo's values, every colour showed lighter than it is, a black speaker grey.

The tool reports which making of the style a model is (`"version"`, outline.py's
`VERSION`, now 2); the app offers models of an earlier one for making again.

A general piece that still has more than 260 flat faces came from a reconstruction too
uncertain to show, a table and four chairs in one photo; the tool reports it
(`"confident": false`) and the app draws the shape of its type instead.
`--style reconstruction` keeps TripoSR's own surface.

**Weights**, about 1.7 GB, come from Hugging Face (`stabilityai/TripoSR`, MIT, and the
image encoder's config from `facebook/dino-vitb16`) on the first `fetch`, which reports how
much has arrived every second. The app keeps them per machine under
`%LOCALAPPDATA%\<its data folder>\models\TripoSR` (or under a folder it had before, which its
identity names).

## Building

`node node_modules/blok-core/build/build-tools.mjs model-tools`, run from the app's root,
makes a Python environment for it under `%LOCALAPPDATA%\<the app's data folder>\model-build` from [requirements.txt](requirements.txt) (PyTorch
for the CPU, transformers below 5, whose checkpoint names TripoSR's weights follow) and
freezes it with PyInstaller ([model-tools.spec](model-tools.spec)) into
the app's `build/model-tools/model-tools`, and packs that into `build/model-tools/model-tools.tar`,
which the installer ships and the app unpacks on first use. The weights are not in it.
