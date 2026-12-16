"""Survey of a floor-plan PDF: text with positions, and the vector drawing
summarised by style, written as JSON for the next steps.

Usage: python -I survey.py <plan.pdf> <outdir> [page, from 1] [sheet name]
The sheet name, by default the file's name up to its first "_", names the
drawing in the plan and its stage pictures.
"""
import collections
import json
import os
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

pdf, out = sys.argv[1], sys.argv[2]
page_no = int(sys.argv[3]) - 1 if len(sys.argv) > 3 else 0
sheet = sys.argv[4] if len(sys.argv) > 4 else None
doc = pymupdf.open(pdf)
if not 0 <= page_no < len(doc):
    sys.exit(f'{os.path.basename(pdf)} has no page {page_no + 1}: it has {len(doc)}.')
page = doc[page_no]
print('page', page.rect, 'rotation', page.rotation)
# Which drawing this is, for the steps that picture their work over it.
json.dump({'pdf': os.path.abspath(pdf), 'page': page_no, **({'sheet': sheet} if sheet else {})},
          open(f'{out}/source.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ---- text ---------------------------------------------------------------
spans = sheetdump.text_spans(page)
print('text spans', len(spans))
if not spans:
    sys.exit(f'Page {page_no + 1} of {os.path.basename(pdf)} has no text to read: it needs to be a drawing exported from '
             'CAD as a PDF, not a scan or a photo of one.')
json.dump(spans, open(f'{out}/text.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ---- drawings -----------------------------------------------------------
drawings = page.get_drawings()
print('drawings (paths)', len(drawings))

styles = collections.Counter()
for d in drawings:
    kinds = ''.join(sorted(set(item[0] for item in d['items'])))
    styles[(d['type'], sheetdump.colour(d.get('fill')), sheetdump.colour(d.get('color')), round(d.get('width') or 0, 2), kinds)] += 1

print('\ntop styles: (type, fill, stroke, width, item kinds) count')
for style, count in styles.most_common(40):
    print(f'  {style}  {count}')

json.dump(sheetdump.paths_of(drawings), open(f'{out}/drawings.json', 'w'), separators=(',', ':'))

# ---- layers ---------------------------------------------------------------
# What each of the drawing's layers is, by its name (layers.py), and where only a key plan kept them, its paths
# scaled onto the floor plan beside the floor plan's own (keyplan.py).
import keyplan  # noqa: E402

keyplan.write_layers(out, doc, drawings, json.load(open(f'{out}/drawings.json')), spans, list(page.rect))
print('\nwritten', out)
