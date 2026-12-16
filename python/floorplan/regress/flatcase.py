"""A flat's sheet made a regression case: what the tool reads of it, with nothing left that says which drawing it is.

A flat's sheet (the floor plan tool's survey of it: text.json, drawings.json, keyplan.json, layers.json, source.json)
is cut to the flat and what lies round it. The rest of the sheet goes: the title block, the other flats, the key
plan's other parts, the dates. Then:
  - every flat code (C305, and C30501 for its rooms) becomes A101, A102 and so on, the flat's own first;
  - drawing numbers (three or more groups joined by hyphens) become SHEET-1;
  - dates go;
  - the scale is kept in source.json, the north arrow's letter and the highest level mark are kept wherever they
    were, as the plan reads them from the whole sheet.
No PDF is kept: the case is what was read off it, which is what the steps after the survey use.

What a case keeps of the drawing's own words is listed for a person to look over before the case is added. An app's
own kinds of case (a site plan's, say) generalize in modules of their own: see regress.py.
"""
import gzip
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

# A flat's code, and a room's: the flat's code and two digits, or E and a digit.
CODE = re.compile(r'\b([A-Z]{1,2}\d{3})(\d\d|E\d)?\b')
# A drawing number: three groups or more, joined by hyphens.
SHEET_ID = re.compile(r'\b[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,6}){2,}\b')
DATE = re.compile(r'\b(?:19|20)\d\d[.\-/] ?\d\d?[.\-/] ?\d\d?\.?')
# Round the flat's labels, in sheet points: wider than the region the steps widen to.
MARGIN = 500


def write_gz(path, data):
    with gzip.open(path, 'wt', encoding='utf-8') as handle:
        json.dump(data, handle, ensure_ascii=False, separators=(',', ':'))


def read_gz(path):
    with gzip.open(path, 'rt', encoding='utf-8') as handle:
        return json.load(handle)


def _load(base, name, default=None):
    path = os.path.join(base, name)
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else default


def flat_case(base, flat, into, margin=MARGIN):
    """The survey in `base`, of `flat`, generalized into `into` (gzipped JSON). Returns the new flat code, the words kept,
    and how any text of the drawing is renamed: in memory only, as the real codes are kept nowhere."""
    import sheetdump
    spans = _load(base, 'text.json')
    drawings = _load(base, 'drawings.json')
    keyplan = _load(base, 'keyplan.json')
    layers = _load(base, 'layers.json', [])
    source = _load(base, 'source.json', {})
    labels = [s for s in spans if re.fullmatch(rf'{re.escape(flat)}(\d\d|E\d)', s['text'])]
    if not labels:
        raise SystemExit(f'No room of flat {flat} is labelled in {base}.')
    xs, ys = [s['x'] for s in labels], [s['y'] for s in labels]
    x0, y0, x1, y1 = min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin
    touches = lambda r: r[2] >= x0 and r[3] >= y0 and r[0] <= x1 and r[1] <= y1
    inside = lambda s: x0 <= s['x'] <= x1 and y0 <= s['y'] <= y1

    kept = [s for s in spans if inside(s)]
    # What the plan reads off the whole sheet: the north arrow's letter, and the highest level mark.
    north = [s for s in spans if s['text'] == 'É' and s['size'] > 15][:1]
    levels = [s for s in spans if re.fullmatch(r'\+\d+,\d\d', s['text'])]
    highest = max(levels, key=lambda s: float(s['text'][1:].replace(',', '.')), default=None)
    for s in north + ([highest] if highest else []):
        if s not in kept:
            kept.append(s)

    codes = sorted({m.group(1) for s in kept for m in CODE.finditer(s['text'])} | {m.group(1) for t in (source.get('keyPlan') or {}).get('labels', [])
                                                                                       for m in CODE.finditer(t)})
    codes = [flat] + [c for c in codes if c != flat]
    mapping = {code: f'A{101 + i}' for i, code in enumerate(codes)}
    rename = lambda text: CODE.sub(lambda m: mapping.get(m.group(1), 'A100') + (m.group(2) or ''), text)

    out_spans = []
    for s in kept:
        if DATE.search(s['text']):
            continue
        text = SHEET_ID.sub('SHEET-1', rename(s['text']))
        out_spans.append({**s, 'text': text})
    scale = sheetdump.scale_for(base, spans)
    key_info = source.get('keyPlan')
    if key_info:
        key_info = {**key_info, 'labels': [rename(t) for t in key_info.get('labels', [])]}
    out_source = {'page': 0, 'sheet': 'SHEET-1', 'scale': scale, **({'keyPlan': key_info} if key_info else {})}

    os.makedirs(into, exist_ok=True)
    write_gz(os.path.join(into, 'text.json.gz'), out_spans)
    write_gz(os.path.join(into, 'drawings.json.gz'), [d for d in drawings if touches(d['rect'])])
    if keyplan is not None:
        write_gz(os.path.join(into, 'keyplan.json.gz'), [d for d in keyplan if touches(d['rect'])])
    write_gz(os.path.join(into, 'layers.json.gz'), layers)
    write_gz(os.path.join(into, 'source.json.gz'), out_source)
    words = sorted({s['text'] for s in out_spans if re.search(r'[^\W\d_]{3,}', s['text'])})
    return mapping[flat], words, lambda text: SHEET_ID.sub('SHEET-1', rename(text))
