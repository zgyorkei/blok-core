"""What flatcase.py keeps of a flat's sheet: the flat and what lies round it, codes renamed, nothing that says which
sheet it is.

    python -I -X utf8 python/floorplan/regress/test_flatcase.py
"""
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import flatcase  # noqa: E402

failures = []


def check(what, ok, detail=''):
    print(('ok    ' if ok else 'FAIL  ') + what + (f'  ({detail})' if detail and not ok else ''))
    if not ok:
        failures.append(what)


def span(text, x, y, size=8.0):
    return {'text': text, 'x': x, 'y': y, 'bbox': [x, y - size, x + 20, y], 'size': size, 'font': 'ArialMT', 'color': 0, 'dir': [1.0, 0.0]}


def path(x, y, w=10, h=10, layer=None):
    return {'type': 's', 'stroke': '#000000', 'width': 0.425, 'rect': [x, y, x + w, y + h], 'items': [['re', [x, y, x + w, y + h]]],
            **({'layer': layer} if layer else {})}


work = os.path.join(HERE, 'work', 'test-flatcase')
shutil.rmtree(work, ignore_errors=True)
base, into = os.path.join(work, 'survey'), os.path.join(work, 'case')
os.makedirs(base)
spans = [span('C30501', 1000, 1000), span('Előszoba', 1000, 1010), span('3,49 m²', 1000, 1020),
         span('C30502', 1200, 1100), span('Fürdőszoba', 1200, 1110),
         # A neighbour's room next door, a drawing number on the plan, and a date.
         span('C30601', 1500, 1000), span('XA-PL-02-117-R03', 1100, 1300), span('2023. 03. 10.', 1150, 1350),
         # Far off: the title block, the firm, the scale, the north arrow and the highest level mark.
         span('Példa Tervező Kft.', 3000, 3000), span('M 1:50', 3100, 3000), span('É', 3500, 200, size=31.0), span('+12,81', 3300, 500),
         span('+12,67', 1100, 1050)]
json.dump(spans, open(os.path.join(base, 'text.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump([path(1000, 1000), path(1400, 1200), path(3000, 3000)], open(os.path.join(base, 'drawings.json'), 'w'))
json.dump([path(1050, 1050, layer='C1010 | VÁLASZFALAK'), path(2900, 2900, layer='C1010 | VÁLASZFALAK')], open(os.path.join(base, 'keyplan.json'), 'w'))
json.dump([{'name': 'C1010 | VÁLASZFALAK', 'on': True, 'paths': 2, 'role': 'wall_partition'}], open(os.path.join(base, 'layers.json'), 'w', encoding='utf-8'))
json.dump({'pdf': 'C:/somewhere/XA-PL-02-117-R03_plan.pdf', 'page': 0, 'sheet': 'XA-PL-02-117-R03',
           'keyPlan': {'aligned': True, 'scale': 10.0, 'dx': 1.0, 'dy': 2.0, 'labels': ['C305', 'C306', 'C301']}},
          open(os.path.join(base, 'source.json'), 'w', encoding='utf-8'))

code, words, rename = flatcase.flat_case(base, 'C305', into)
texts = [s['text'] for s in flatcase.read_gz(os.path.join(into, 'text.json.gz'))]
everything = json.dumps({name: flatcase.read_gz(os.path.join(into, name)) for name in os.listdir(into)}, ensure_ascii=False)
check('the flat is A101, its rooms A10101 and A10102', code == 'A101' and {'A10101', 'A10102'} <= set(texts), str(texts))
# Codes are numbered in order, the flat's own first: C301 is A102, C306 A103.
check('the neighbour renamed too', 'A10301' in texts, str(texts))
check('no flat code of the sheet is left', not any(c in everything for c in ('C305', 'C306', 'C301')))
check('the drawing number is SHEET-1, the date gone', 'SHEET-1' in texts and 'XA-PL' not in everything and '2023' not in everything)
check('the title block and the firm left behind', 'Kft' not in everything and 'somewhere' not in everything)
check('the north arrow and the highest level mark kept', 'É' in texts and '+12,81' in texts)
check('the room names and areas kept', {'Előszoba', 'Fürdőszoba', '3,49 m²'} <= set(texts))
source = flatcase.read_gz(os.path.join(into, 'source.json.gz'))
check('the scale kept, the PDF and sheet not named', source == {'page': 0, 'sheet': 'SHEET-1', 'scale': 50,
                                                               'keyPlan': {'aligned': True, 'scale': 10.0, 'dx': 1.0, 'dy': 2.0,
                                                                           'labels': ['A101', 'A103', 'A102']}}, str(source))
check('paths round the flat kept, those far off not', len(flatcase.read_gz(os.path.join(into, 'drawings.json.gz'))) == 2
      and len(flatcase.read_gz(os.path.join(into, 'keyplan.json.gz'))) == 1)
check('the words to look over', words == sorted({'Előszoba', 'Fürdőszoba', 'SHEET-1'}), str(words))
check('the original renamed as the case is', rename('C305 · derived from XA-PL-02-117-R03, room C30502') == 'A101 · derived from SHEET-1, room A10102')
shutil.rmtree(work, ignore_errors=True)

print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
