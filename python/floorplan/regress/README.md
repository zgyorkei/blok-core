# The regression set

Drawings the floor plan tool has read, each with the reading accepted for it. A change to the
tool is checked against every one: each must read as accepted, unless the change means to
change it.

```
npm run regress                          every case, the library's and the app's
npm run regress -- run <case> ...        those cases
npm run regress -- accept <case> "why"   the reading now taken as the accepted one, with why
npm run regress -- add-flat <pdf> <page> <flat> <case> "what it is like"
```

`npm run regress` is the app's script, and blok-core's own: `build/regress.mjs` runs
`regress.py` in the tool's Python environment (`python/floorplan/run.ps1` makes it, in the
per-machine folder), with `FLOORPLAN_STEPS` naming the app's own step folders. Each case is
read through `job.py` as the app reads a drawing: a flat's from its survey, as a page prepared
beforehand is read.

blok-core's checkout has no per-machine folder of its own: name an app's environment with
`BLOKCORE_FLOORPLAN_VENV` (an app's own setting is `<PREFIX>_FLOORPLAN_VENV`, as
`BLOKAI_FLOORPLAN_VENV`). In PowerShell, from blok-core's root:

```powershell
$env:BLOKCORE_FLOORPLAN_VENV = "$env:LOCALAPPDATA\blok-ai\floorplan-tools"
npm run regress
```

## The library's cases and the app's

The library's own cases are in `cases/` here, an app's in its own step folder's
`regress/cases/`. The harness reads both, and a case added from an app goes to the app's.

The library ships one case, `sample-flat`, made from a sheet nobody drew for a building:
[sample_sheet.py](sample_sheet.py) draws it, a flat with two bedrooms, a hall, a bathroom, a
kitchen open to the living room and a balcony, its doors, windows and fittings with their tags,
in the conventions the steps read. Every code, number and name on it is made up. The library
keeps no case made from a real drawing: those stay in the app that read them. To make the case
again, after a change to the sheet:

```powershell
cd python\floorplan\regress
python -I -X utf8 sample_sheet.py
python -I -X utf8 regress.py add-flat work\SMP-00-101_sample-flat.pdf 1 B204 sample-flat "A made-up flat drawn by sample_sheet.py: two bedrooms, a hall, a bathroom, a kitchen open to the living room and a balcony"
```

with the tool's Python, and with the old `cases/sample-flat` deleted first. A change to the
steps that changes how the case reads is accepted with `npm run regress -- accept sample-flat
"why"`, as any case's is.

An app adds kinds of case and commands from `regress/*_cases.py` in its step folder:

```python
import regress

def read_my_case(folder, case, work):
    ...                                  # the reading, as a dict
    return reading

regress.register_kind('mine', read_my_case)
regress.register_command('add-mine', 2, add_mine, 'add-mine <drawing> <case> "what it is like"')
```

`regress.case_folder(name)`, `new_case`, `write_case`, `tool` and `review` are there for it to
use. A kind or a command registered twice is an error.

## Nothing in a case says which drawing it is

An app's case is made from a real drawing and keeps only what the tool reads of it.

- **A flat's sheet** ([flatcase.py](flatcase.py)) is kept as the survey read it: texts, paths,
  layers, and the key plan's paths, cut to the flat and about 9 m round it at 1:50. The title
  block, the other flats, the rest of the floor and the dates go. Every flat code becomes A101,
  A102 and so on, with its rooms' codes after it. Drawing numbers become SHEET-1. The scale,
  the north arrow's letter and the highest level mark are kept, as the plan reads them from the
  whole sheet. No PDF is kept, and the real codes are not kept anywhere.
- **An app's kind of case** says in its own module what it keeps.

Adding a case first reads the drawing itself, then the generalized case, and writes the case
only if the two readings agree, apart from the renamed codes. It then lists the words the case
kept, in `work/<case>/words to look over.txt`. Look them over before the case is committed:
none may name a building, a place, a firm or a person. Name a case, and say what it is, by
what the drawing is like, never by what or where it is.

## A case

`cases/<case>/case.json` holds:
- what kind of case it is (`flat`, or a kind an app adds) and, for a flat, its code;
- what it is like;
- when its reading was accepted and why, with every earlier acceptance.

Its inputs are gzipped JSON for a flat. `expected.json.gz` is the accepted reading: the plan
with its rooms and warnings. Readings are compared as [compare.py](compare.py) says: item by
item by id, points by how far they moved, nothing closer than half a millimetre. What changes
with every run (when it was read, the tool's fingerprint, the stage pictures) is left out.
Work folders are in `work/`, which git leaves out.

`python -I -X utf8 python/floorplan/regress/test_flatcase.py` checks what flatcase.py keeps and
renames, on a made-up sheet.

## With a report's prompt

A report from the app carries a prompt for a coding agent. It says what the person corrected,
what the drawing is made of, and the command that adds their drawing as a case. The agent
changes the tool, runs `npm run regress` to see that nothing else changed, adds the drawing as
a case, and accepts its new reading with why. The change and the case are passed on together;
the drawing itself never is.
