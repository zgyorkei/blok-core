# Floor plan from a PDF drawing

Derives one flat's floor plan, in the app's `FloorPlanModel` shape, from an architect's
floor plan sheet exported from CAD as a PDF. It was written against Archicad's export
of a residential floor at 1:50, which is a vector drawing with a real text layer. A scanned drawing has neither: it is traced with a person, its text read
by OCR to help (below).

```powershell
.\run.ps1 -Pdf 'C:\drawings\floor-plan.pdf' -Flat A101 -Machine "$env:LOCALAPPDATA\<the app's data folder>"
```

The first run makes a Python environment of its own, `<Machine>\floorplan-tools`, and installs
[requirements.txt](requirements.txt) into it. `<Machine>` defaults to `%LOCALAPPDATA%\blok-core`;
an app runs the tool from its sources in the environment under its own per-machine folder, so
give it that one. The result is `<Out>\<Flat>-plan.json`;
`<Out>` defaults to `%TEMP%\floorplan-from-pdf` and also holds the intermediate files.

An app no longer ships a derived plan: a new project starts on a made-up sample flat
([scripts/make-sample-plan.mjs](https://github.com/zgyorkei/blok-core/blob/v0.1.0/scripts/make-sample-plan.mjs)), and a real flat's
plan is derived in the app from its documents. Projects made on a derived plan keep their
own copy of it.

## In the app

The desktop app runs the tool through [job.py](job.py), which reports in JSON lines on
stdout (`step`, `log`, `done`, `error`) so the app can show it as it goes:

```powershell
python -I -X utf8 job.py inspect <a.pdf> [<b.pdf> ...]   # what each page is
python -I -X utf8 job.py derive <spec.json>              # a flat's plan from the chosen pages
```

`inspect` ([inspect_documents.py](inspect_documents.py)) gives each page's title, paper,
scale, date, the flats labelled on it, whether its walls are in Archicad's pens, and a small
picture, for choosing what each page is taken as.

A floor plan sheet the steps cannot read as it is is prepared first, with a person:

```powershell
python -I -X utf8 job.py prepare <pdf> <page> <dir> vector|scan   # the page, readied
python -I -X utf8 job.py walls <dir> <metres per pixel>            # a scan's walls, found
python -I -X utf8 job.py read <dir>                                # a scan's text, read
python -I -X utf8 job.py trial <dir> <choices.json>                # traced as far as its rooms
```

- [prepare.py](prepare.py), for a drawing in other pens: its lines grouped by style and
  shape, each group with what it most likely is (`wall`, `frame`, `door`, `dimension`,
  `tick`, `concrete`, `white`, `other`); the person's choices then rewrite every line in the
  pen the steps read that role by, write short room codes in full, and add the rooms,
  windows and doors they marked.
- [scan.py](scan.py), for a scan: its picture straightened; its walls found once the scale
  is known; and the person's marks written out as a drawing in Archicad's pens at 1:50
  (walls as their outlines, windows as a gap, a glass line and a tag, doors as a swing and a
  leaf, rooms as labels, terraces as a floor fill), with the scan as a PDF of that size for
  the stage pictures. Fittings marked go into the plan after build_plan.py. A picture file is
  taken at its own pixels, with the resolution a scanner wrote into it.
- [ocr.py](ocr.py), a scan's text: read by RapidOCR, flat and turned a quarter, and cleaned
  as a Hungarian plan writes it; the rooms' labels put together from it (a code, then the
  name, floor and area under it); and the scale, from the paper's size and the title block's
  "M=1:50", and from the dimension chains, neighbouring figures against how far apart they
  stand. Writes `reading.json`; `OCR_DEBUG=1` prints each pair of figures and its scale.
  Its models come in the `rapidocr` package, so nothing is downloaded. RapidOCR asks for the
  full OpenCV, which shares the headless one's `cv2` folder: run.ps1 and the build put the
  headless one back.

The prepared page, in `<dir>/ready`, is what `derive` starts from (`"prepared"` in the
spec's `floorPlan`), skipping survey.py. A prepared sheet states its scale in `source.json`,
which every step takes over its title block's. `derive` runs the steps below in one process ([runner.py](runner.py)): the floor
plan sheet, then each trade set (services.py), then each revised sheet (revise.py), and
writes `result.json` with the plan, the room report, the revisions' changes and warnings.
The spec names the work folder, the flat and the pages; see job.py's docstring.

## An app's own steps

An app adds commands of its own (BLOK.AI reads site plans) in a folder of its own, named in
its package.json as `"blokCore": {"floorplanSteps": ["<folder>"]}`. Every `*_steps.py` there
is imported as job.py starts and registers its commands:

```python
import runner

def site(spec):
    runner.run_script('sitedxf.py', [spec], 'site')   # its own scripts, found in its folder
    runner.emit('done', result=...)

runner.register_command('site', 1, lambda args: site(*args), 'site <spec.json>')
```

From the sources, the app passes its folders in `FLOORPLAN_STEPS` (os.pathsep apart):
[runner.py](runner.py) puts them on the module path and finds a step's script in the first
folder that has it, the library's first. A command registered twice is an error. The
fingerprint kept with a reading hashes the library's modules and the app's, so a change to
either tells a reading apart. ezdxf is bundled for an app's steps that read CAD drawings.

The installer ships the tool frozen by PyInstaller ([plan-tools.spec](plan-tools.spec), built
by blok-core's `build/build-tools.mjs`), with the app's step folders' modules bundled beside the
library's, so the steps also run as scripts from inside the bundle.

## Steps

1. [survey.py](survey.py) dumps the sheet: every text span with its position, size and
   direction, and every vector path with its fill, stroke and width
   ([sheetdump.py](sheetdump.py)). A page number (from 1) and a sheet name may follow the
   output folder.
2. [derive.py](derive.py) finds the flat by its room labels (`A10105 · Nappali · SPC ·
   17,23 m2`), then:
   - draws the cut wall outlines, the window and door frames and the dashed door lines
     onto a 0.5 cm raster, bridging the gaps Archicad leaves between dashes;
   - closes each swing door along its shut leaf, the line from the arc's centre to the
     end that has no leaf drawn along it;
   - flood-fills each room from its label and checks the area against the label's. A
     room cut off by the edge of the region around the labels starts the run again
     with a wider one;
   - takes a balcony from its floor polygon, since its edge is a railing, not a cut
     wall. The floor runs on along the neighbours' balconies, so it is clipped to the
     flat on every side but the one, or the corner, its label is on;
   - divides an open space holding several labels with straight lines across the widest
     gaps between them, each placed so the smaller side gets its stated area;
   - keeps the regions the wall outlines enclose that are too narrow to be rooms, as
     wall pieces. A narrow region that runs off the edge of the derived area, such as a
     party wall whose outline runs on into the building's corridor, keeps its parts
     within half a metre of the flat's rooms; a wide one is the outside.
3. [build_plan.py](build_plan.py) turns that into the model:
   - wall pieces become centreline segments: a rectangle directly, any other shape by
     its skeleton;
   - concrete is told from masonry by the solid fill, and anything 16 cm or thinner is
     a partition. A thick piece is exterior when at least 30% of it lies within 60 cm
     of the terrace, otherwise a party wall;
   - exterior openings are the gaps between pieces of a thick wall in one line, sized
     from the nearest door or window tag (`W-12 135 135 pm: 90`); a tag sizes only
     the gap nearest it. A piece that is not a rectangle, such as a jamb notched for a
     frame, also stands for its box when its box is wall-shaped. A tag's size is the
     pair of figures written side by side just off it, width first, read by their
     place so a wall thickness or level nearby is not taken for it. A tag no gap
     answers falls back to its window's frame lines;
   - interior doors come from their swings, sized from their tags;
   - kitchen and bathroom fixtures are found by size and by what is drawn inside them:
     an "M" marks a washing machine, a bowl's curves a basin or a WC, and a thin bar
     along a wet room's wall is a towel radiator. Worktops count only against a wall;
   - dimension strings become the plan's dimensions: a thin line through slash ticks,
     each stretch kept only if the figure beside it agrees with its drawn length to
     12 mm, and only if it lies on the flat;
   - the balcony's outer edges become its parapet;
   - the scale, the north arrow and the floor level are read off the sheet.
4. [services.py](services.py) adds a flat's electrical and mechanical sheets as layers,
   where it has them:

   ```powershell
   python -I -X utf8 services.py '<sheets.pdf>' <Out> A101 1 2=electrical 3=mechanical
   ```

   The sheets of one set share the flat's architectural page (page 1 here), so a
   trade's work is what its page has that the architectural page does not. Run again for
   another set, it adds its layers to those already in the plan. Moved
   copies of base content are left out too: a path lying on the architectural page's
   ink of its own line style, a stamp and its frame, the room labels. The set is placed
   on the floor plan sheet by voting ([placement.py](placement.py)): every pair of
   equally long lines on the two proposes a shift, and the walls they share agree on one
   to a tenth of a point. Both sheets must be at the same scale. The layers go into the
   plan as `services`, in metres, with the sheets' own colours; the app recolours them
   for its dark plan.
5. [revise.py](revise.py) reads a revised architectural sheet of the flat against the
   floor plan sheet:

   ```powershell
   python -I -X utf8 revise.py <Out> A101 '<revision.pdf>' 1 <revision out> 12
   ```

   - it is placed as the trade sheets are;
   - each line it shares with the floor plan sheet takes that sheet's style, which undoes
     a program that printed it in other weights; a line it adds takes the style most of
     its weight took, and a thin line through dimension ticks is a dimension line;
   - room codes written short ("03") are written in full;
   - the flat is derived from it the same way, and compared room by room: the fittings
     it moves (suggested when the same fittings are only moved or resized), the areas it
     restates, notes of a room's ceiling height; and its wall lines against the floor
     plan sheet's, as ink, to 3 cm, where its page shows the flat;
   - it writes `revision.json` with the changes, and its stage picture, for a person to
     take or leave each; it changes nothing in the plan itself.

## Pictures of each stage

Each step pictures its own work, so a plan can show how it was produced. The pictures
are drawn over the drawing itself, at 1 cm a pixel, in the window of the flat's rooms
and a metre round them, by [stages.py](stages.py). Each comes with what it shows, what was
derived at that stage and how, and the run's own figures:

| # | Stage | By | Shows |
| --- | --- | --- | --- |
| 1 | The drawing and the flat's labels | derive.py | the sheet, each room label boxed |
| 2 | What closes a room | derive.py | wall outlines, frames, doors closed along their shut leaf |
| 3 | The rooms, traced | derive.py | each room filled, measured against its label; area-placed split lines; the terrace before clipping |
| 4 | Walls | build_plan.py | wall pieces by material, their centrelines and thicknesses; pieces left out |
| 5 | Windows and doors | build_plan.py | each opening, its size, and the tag that sized it; gaps no tag answered |
| 6 | Kitchen and bathroom fittings | build_plan.py | the fittings and why each is what it is; shapes turned down |
| 7 | Dimension strings | build_plan.py | stretches whose figure agrees, and those none does |
| 8 | The terrace's edge | build_plan.py | each side of the terrace: balustrade, or along the building and by how much |
| 9 | Placing the trade sheets | services.py | the lines of the sheets that landed on the drawing's |
| 10, 11 | The electrical and mechanical sheets | services.py | each sheet's own work, and what was left out and why |
| 12 on | A revised sheet | revise.py | its fittings where they differ from the plan's, the areas it restates, walls only one of the two has |

They go to `<Out>\<Flat>-stages\`, with `stages.json` listing them, and into the plan as
`source.stages`, each naming its picture. A picture is named after its content, so running
the tool again on the same drawing makes the same names. The app keeps the pictures in its
media folder beside the product images and shows them under **Blueprint Interpretation**.
They show the architect's drawing, so they stay with the projects on the machine and out
of the repository: the plan the app ships carries the explanations without them. The
pictures need the drawing they were made from; survey.py records it as
`<Out>\source.json`, and a dump without it gets no pictures.

## What it does not do yet

- Hatch patterns are read but not used; the geometry is the drawing's own.
- Ceiling heights are not on a plan; 2.65 m is assumed. A note such as "Magasság
  2,40 m Álmennyezet" is for the project's room heights, set by hand.
- The electrical and mechanical layers are the sheets' drawing, not parsed into
  sockets, switches and pipes with their heights.
- Showers are not recognised as fixtures; a bathroom with one shows its other fittings.
- A revised sheet's walls, doors and windows are compared, not taken. A revision that
  moves a wall is flagged for a person; the plan keeps the floor plan sheet's.
- It has been tuned on one architect's sheet set, a residential floor and one flat's
  modified plans; another architect's pen widths and label layout are what preparing a page by hand
  is for, but its other constants (label layout, tag format, fixture sizes) may need
  changing too.
- A scan's text is read for its rooms' labels and its scale only. Its window tags and its
  dimension strings go no further: windows are marked and sized by hand, and the plan has no
  dimensions from a scan. The models have no ő or ű, so names are snapped to a list of the
  ones plans use; a name not on it keeps what was read.
- Upright figures whose short "10" is too small to read throw their pair's scale off; such
  pairs fall out as disagreeing, so a scan with few horizontal chains may get no scale from
  its dimensions.
