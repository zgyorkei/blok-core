"""The electrical and mechanical sheets of a flat, as layers over its plan.

A trade sheet is the flat's architectural drawing with that trade's work drawn
over it: sockets, switches and light points, or pipes, drains and ducts. The
sheets of one set share the architectural page, so a trade's own work is what
its page has that the architectural page does not. The set is placed on the
floor plan sheet the plan was derived from by the lines they share, and its
work written into the plan in metres.

Usage: python -I -X utf8 services.py <sheets.pdf> <outdir> <flat> <base page> <page>=<layer> ...
  e.g. services.py "A12 revised plans.pdf" out A12 1 2=electrical 3=mechanical

Pages count from 1. <outdir> holds the floor plan sheet's dump (survey.py),
<flat>-derived.json (derive.py) and <flat>-plan.json (build_plan.py); the
layers go into the plan as `services`.
"""
import collections
import json
import math
import os
import re
import sys

import cv2
import numpy as np
import pymupdf
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import placement  # noqa: E402

pdf, out, flat, base_page = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
layers = dict(arg.split('=') for arg in sys.argv[5:])
doc = pymupdf.open(pdf)


def colour(c):
    return None if c is None else '#%02x%02x%02x' % tuple(round(v * 255) for v in c[:3])


def dump(page):
    paths = []
    for d in page.get_drawings():
        items = []
        for item in d['items']:
            kind = item[0]
            if kind == 'l':
                items.append(['l', [item[1].x, item[1].y], [item[2].x, item[2].y]])
            elif kind == 'c':
                items.append(['c'] + [[p.x, p.y] for p in item[1:5]])
            elif kind == 're':
                r = item[1]
                items.append(['re', [r.x0, r.y0, r.x1, r.y1]])
            elif kind == 'qu':
                q = item[1]
                items.append(['qu'] + [[p.x, p.y] for p in (q.ul, q.ur, q.lr, q.ll)])
        paths.append({'type': d['type'], 'stroke': colour(d.get('color')), 'fill': colour(d.get('fill')),
                      'width': round(d.get('width') or 0, 3), 'dashes': d.get('dashes'), 'rect': list(d['rect']), 'items': items})
    spans = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            for span in line['spans']:
                if span['text'].strip():
                    x0, y0, x1, y1 = span['bbox']
                    spans.append({'text': span['text'].strip(), 'x': (x0 + x1) / 2, 'y': (y0 + y1) / 2, 'bbox': [x0, y0, x1, y1], 'size': span['size'],
                                  'colour': colour(pymupdf.sRGB_to_pdf(span['color'])), 'dir': list(line['dir'])})
    return paths, spans


def polylines(path, steps=8):
    """A path's pieces as point lists: curves flattened, rectangles closed."""
    lines, current = [], []
    for item in path['items']:
        kind = item[0]
        if kind in ('re', 'qu'):
            if kind == 're':
                x0, y0, x1, y1 = item[1]
                pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
            else:
                pts = item[1:] + [item[1]]
            if current:
                lines.append(current)
                current = []
            lines.append(pts)
            continue
        start = item[1]
        if current and (abs(current[-1][0] - start[0]) > 0.01 or abs(current[-1][1] - start[1]) > 0.01):
            lines.append(current)
            current = []
        if not current:
            current = [start]
        if kind == 'l':
            current.append(item[2])
        elif kind == 'c':
            p = np.array(item[1:5], float)
            for t in np.linspace(0, 1, steps + 1)[1:]:
                current.append(list((1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t ** 2 * p[2] + t ** 3 * p[3]))
    if current:
        lines.append(current)
    return [line for line in lines if len(line) > 1]


def sheet_scale(spans):
    for s in spans:
        m = re.search(r'M\s*=?\s*1\s*:\s*(\d+)', s['text'])
        if m:
            return int(m.group(1))
    return None


base_paths, base_spans = dump(doc[base_page - 1])
sheets = {name: dump(doc[int(page) - 1]) for page, name in layers.items()}

# ---- the floor plan sheet, and the plan's frame on it -------------------------
plan_sheet = json.load(open(f'{out}/drawings.json'))
plan_text = json.load(open(f'{out}/text.json', encoding='utf-8'))
derived = json.load(open(f'{out}/{flat}-derived.json', encoding='utf-8'))
plan_path = f'{out}/{flat}-plan.json'
plan = json.load(open(plan_path, encoding='utf-8'))

import sheetdump  # noqa: E402

scale = sheetdump.scale_for(out, plan_text)
if (sheet_scale(base_spans) or scale) != scale:
    sys.exit(f'The sheets of {os.path.basename(pdf)} are at 1:{sheet_scale(base_spans)} and the floor plan sheet at 1:{scale}: '
             'placing one on the other needs them at one scale.')
PT_TO_M = 25.4 / 72 / 1000 * scale
CM = derived['cm_per_px']
K = PT_TO_M * 100 / CM
X0, Y0 = derived['origin_pt']
indoor = [r for r in derived['rooms'] if not re.search(r'E\d$', r['code'])]
ORIGIN_PX = np.array([p for r in indoor for p in r['polygon_px']], float).min(axis=0)
extent = np.array([p for r in derived['rooms'] for p in r['polygon_px']], float).max(axis=0) / K + [X0, Y0]


axis_lines = placement.axis_lines

# Lines of the same length and direction on both vote for the shift between
# them; the walls they share agree on one, to a tenth of a point.
try:
    placed = placement.place(plan_sheet, (X0, Y0, extent[0], extent[1]), base_paths, f'The sheets of {os.path.basename(pdf)}')
except placement.PlacementError as error:
    sys.exit(f'{error}: they are not of this flat, or not drawn from the same model.')
DX, DY, agreeing, index, vote_count = placed['dx'], placed['dy'], placed['agreeing'], placed['index'], placed['votes']
print(f'placed on the floor plan sheet by {agreeing} shared lines of {vote_count} votes: shift ({DX:+.2f}, {DY:+.2f}) pt')
if agreeing < placement.MIN_AGREEING:
    sys.exit(f'Only {agreeing} lines of the sheets of {os.path.basename(pdf)} land on the floor plan sheet: too few to place '
             'them with confidence. They may be of another flat.')


def to_plan(p):
    """A point on the sheets, in the plan's metres."""
    px_ = ((p[0] + DX - X0) * K, (p[1] + DY - Y0) * K)
    return [round((px_[0] - ORIGIN_PX[0]) * CM / 100, 3), round((px_[1] - ORIGIN_PX[1]) * CM / 100, 3)]


# Only what lies over the flat, give or take a metre: not the title block.
margin_pt = 1.0 / PT_TO_M
inside = lambda x, y: X0 - margin_pt <= x + DX <= extent[0] + margin_pt and Y0 - margin_pt <= y + DY <= extent[1] + margin_pt
# And of that, what reaches the flat's own rooms: not the neighbour's.
flat_area = unary_union([Polygon([(p['x'], p['y']) for p in r['polygon']]) for r in plan['rooms']]).buffer(0.6)
reaches = lambda points_m: any(flat_area.contains(Point(x, y)) for x, y in points_m)

# ---- what each sheet adds ------------------------------------------------------
key = lambda p: (p['type'], p['stroke'], p['fill'], p['width'], json.dumps(p['items']))
base_keys = set(map(key, base_paths))
# Drawn on every trade sheet but not the architectural page: the set's own
# stamp or a note moved about, not any one trade's work.
own_keys = {name: {key(p) for p in paths if key(p) not in base_keys} for name, (paths, _) in sheets.items()}
common = set.intersection(*own_keys.values()) if len(own_keys) > 1 else set()

# The architectural page's ink in each line style, a little thickened: a path
# lying on ink of its own style is the base drawing drawn in other pieces, a
# hatch say. A trade's symbol over the base's furniture or grid is not: the
# style tells them apart.
S = 3
H_, W_ = int(doc[base_page - 1].rect.height * S) + 1, int(doc[base_page - 1].rect.width * S) + 1
style = lambda p: (p['type'], p['stroke'], p['fill'], p['width'])
by_style = collections.defaultdict(list)
for p in base_paths:
    by_style[style(p)].append(p)
inks = {}


def ink_of(st):
    if st not in inks:
        ink = np.zeros((H_, W_), np.uint8)
        for p in by_style.get(st, []):
            for line in polylines(p):
                q = (np.array(line) * S).round().astype(np.int32)
                if p['type'] == 'f' and len(q) > 2:
                    cv2.fillPoly(ink, [q], 255)
                cv2.polylines(ink, [q], False, 255, 1)
        inks[st] = cv2.dilate(ink, np.ones((3, 3), np.uint8))
    return inks[st]


def on_base(path, lines):
    if style(path) not in by_style:
        return False
    ink = ink_of(style(path))
    samples = []
    for line in lines:
        for a, b in zip(line, line[1:]):
            n = max(2, int(math.hypot(b[0] - a[0], b[1] - a[1]) * S / 2))
            for t in np.linspace(0, 1, n):
                samples.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    hits = sum(1 for x, y in samples if 0 <= int(y * S) < H_ and 0 <= int(x * S) < W_ and ink[int(y * S), int(x * S)])
    return hits >= 0.9 * len(samples)


base_text = {(s['text'], round(s['size'], 1), s['colour']) for s in base_spans}
title = lambda spans: next((s['text'] for s in spans if re.search(r'(?i)\bterv\b', s['text'])), None)
date = next((s['text'] for s in base_spans if re.fullmatch(r'\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?', s['text'])), None)

# A large label the architectural page also has, moved, a stamp say, and
# whatever frames it: the frame is the stamp's, not the trade's.
stamps = {name: [(s['bbox'][0] - 12, s['bbox'][1] - 12, s['bbox'][2] + 12, s['bbox'][3] + 12)
                 for s in spans if s['size'] >= 12 and (s['text'], round(s['size'], 1), s['colour']) in base_text and inside(s['x'], s['y'])]
          for name, (paths, spans) in sheets.items()}

services = {}
traces = {}  # per sheet: what was kept and what left out, and why, for the stage pictures
for name, (paths, spans) in sheets.items():
    kept, dropped = [], collections.Counter()
    trace = traces[name] = {'kept': [], 'dropped': []}

    def drop(reason, lines):
        dropped[reason] += 1
        trace['dropped'].append((lines, reason))

    for p in paths:
        k = key(p)
        if k in base_keys:
            continue
        lines = polylines(p)
        if k in common:
            drop('on every sheet', lines)
            continue
        if not lines or not all(inside(*pt) for line in lines for pt in line):
            dropped['outside the flat'] += 1
            continue
        if any(zone[0] <= x <= zone[2] and zone[1] <= y <= zone[3] for zone in stamps.get(name, []) for line in lines for x, y in line):
            drop('a moved label', lines)
            continue
        if on_base(p, lines):
            drop('the base drawing', lines)
            continue
        entry = {'lines': [[to_plan(pt) for pt in line] for line in lines]}
        if not reaches([pt for line in entry['lines'] for pt in line]):
            drop("the neighbour's", lines)
            continue
        trace['kept'].append((lines, p['stroke'] or p['fill'] or '#000000', p['type'] in ('f', 'fs') and bool(p['fill'])))
        if p['type'] in ('f', 'fs') and p['fill']:
            entry['fill'] = p['fill']
        if p['type'] in ('s', 'fs') and p['stroke']:
            entry['stroke'] = p['stroke']
            entry['width'] = round(max(p['width'], 0.1) * PT_TO_M, 4)
        if p['dashes'] and re.search(r'\[\s*\d', str(p['dashes'])):
            entry['dashed'] = True
        kept.append(entry)
    labels = []
    for s in spans:
        if (s['text'], round(s['size'], 1), s['colour']) in base_text or not inside(s['x'], s['y']):
            continue  # a room's label, the stamp: the architectural page has them
        x, y = to_plan((s['x'], s['y']))
        if not reaches([(x, y)]):
            continue
        labels.append({'text': s['text'], 'x': x, 'y': y, 'size': round(s['size'] * PT_TO_M, 4),
                       'angle': round(math.degrees(math.atan2(s['dir'][1], s['dir'][0])), 1), 'colour': s['colour'] or '#000000'})
        trace.setdefault('labels', []).append(s)
    services[name] = {'sheet': ' · '.join(t for t in (title(spans), date) if t), 'paths': kept, 'labels': labels}
    trace['counts'] = dict(dropped)
    print(f'{name}: {len(kept)} paths, {len(labels)} labels kept; left out {dict(dropped)}')

# A flat's electrical and mechanical sheets may come in separate sets: each
# run adds its own layers to those already there.
earlier_layers = sorted(plan.get('services') or {})
plan['services'] = {**(plan.get('services') or {}), **services}

# ---- pictures of these stages ---------------------------------------------------
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stages as st  # noqa: E402

source = st.source_of(out)
if source and derived.get('stage_frame_pt'):
    pics = st.Stages(out, flat, plan.get('source', {}).get('sheet', 'sheet'))
    frame = st.Frame(*derived['stage_frame_pt'], PT_TO_M)
    on_plan_sheet = lambda p: frame.pt((p[0] + DX, p[1] + DY))  # a point of the sheets, in the picture
    sheets_name = os.path.basename(pdf)
    hexrgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

    # 9. Placing the sheets: the lines that agreed on the shift.
    img = st.drawing(source['pdf'], source.get('page', 0), frame, fade=0.8)
    agreed = 0
    for kind, length, x, y in axis_lines(base_paths):
        if not inside(x, y):
            continue
        hits = [(px_, py_) for px_, py_ in index.get((kind, length), []) if abs(px_ - x - DX) <= 0.15 and abs(py_ - y - DY) <= 0.15]
        a = on_plan_sheet((x, y))
        b = on_plan_sheet((x + length, y) if kind == 'h' else (x, y + length))
        if hits:
            agreed += 1
            cv2.line(img, a, b, (22, 163, 74), 3, cv2.LINE_AA)
        else:
            cv2.line(img, a, b, (251, 146, 60), 1, cv2.LINE_AA)
    st.legend(img, [((22, 163, 74), 'a line of the sheets that lands on the same line of this drawing'),
                    ((251, 146, 60), 'a line of the sheets with no match here')])
    placed_names = ' and '.join(sorted(layers.values()))
    pics.add(
        9, 'placement' if not earlier_layers else f"placement-{'-'.join(sorted(layers.values()))}",
        'Placing the electrical and mechanical sheets' if not earlier_layers else f'Placing the {placed_names} sheet', img,
        f"The architectural page of {sheets_name}, laid on the floor plan sheet the plan was derived from: every long "
        f"straight line of it in green where it lands on a line of the same length on this drawing, orange where it does not.",
        f"The two drawings come from one model but are printed on different sheets, so they share most walls exactly, only "
        f"somewhere else on the page. Every pair of lines of the same length and direction, one on each, proposes the shift "
        f"between the sheets; {vote_count} pairs did, and {agreeing} agree on one, to a tenth of a point: "
        f"({DX:+.2f}, {DY:+.2f}) pt, which is {DX * PT_TO_M * 100:+.1f} and {DY * PT_TO_M * 100:+.1f} cm on site. Both sheets "
        f"are at 1:{scale}, so a shift is all it takes; a sheet at another scale is refused rather than stretched.",
        [('Pairs of lines compared', vote_count), ('Agreeing on the shift', agreeing),
         ('Shift', f'{DX:+.2f}, {DY:+.2f} pt'), ('Scale', f'1:{scale}')],
    )

    reasons = {'the base drawing': (148, 163, 184), 'a moved label': (244, 114, 182), "the neighbour's": (251, 191, 36),
               'on every sheet': (167, 139, 250)}
    for order, name in ((10, 'electrical'), (11, 'mechanical')):
        if name not in traces:
            continue
        trace = traces[name]
        img = st.drawing(source['pdf'], source.get('page', 0), frame, fade=0.82)
        for lines, reason in trace['dropped']:
            for line in lines:
                q = np.array([on_plan_sheet(pt) for pt in line], np.int32)
                cv2.polylines(img, [q], False, reasons.get(reason, (200, 200, 200)), 1, cv2.LINE_AA)
        for lines, colour, filled in trace['kept']:
            rgb = hexrgb(colour) if colour and colour.startswith('#') else (0, 0, 0)
            for line in lines:
                q = np.array([on_plan_sheet(pt) for pt in line], np.int32)
                if filled and len(q) > 2:
                    cv2.fillPoly(img, [q], rgb)
                cv2.polylines(img, [q], False, rgb, 2, cv2.LINE_AA)
        for s in trace.get('labels', []):
            st.label(img, on_plan_sheet((s['x'], s['y'])), s['text'], size=11, colour=hexrgb(s['colour'] or '#000000'), box=None)
        st.legend(img, [((0, 0, 0), f'the {name} sheet\'s own work, in its colours')]
                  + [(colour, f'left out: {reason}') for reason, colour in reasons.items() if trace['counts'].get(reason)])
        counts = trace['counts']
        layer = services[name]
        pics.add(
            order, name, f"The {name} sheet", img,
            f"What the {name} sheet ({layer['sheet']}) draws that its architectural page does not, in the sheet's own colours, "
            f"over this drawing; what was left out as not the trade's own is faint, coloured by why.",
            "The sheets of one set are the same architectural drawing with each trade's work added, so a trade's work is "
            "what its page has that the architectural page lacks: a path drawn identically on both is the base drawing. "
            "Some base drawing is redrawn in other pieces, a hatch split differently say, so a path lying on the "
            "architectural page's ink of its own line style is the base drawing too; a socket over the base's grey "
            "furniture lines is not, since the style differs. A stamp moved about the page, with its frame, and anything "
            "beyond 60 cm of the flat's rooms (the neighbour's) is left out as well.",
            [('Paths kept', len(layer['paths'])), ('Labels kept', len(layer['labels']))]
            + [(f'Left out: {reason}', n) for reason, n in counts.items()],
        )
    plan.setdefault('source', {})['stages'] = pics.records
    print(f'stage pictures: {len(pics.records)}, in {pics.dir}')
json.dump(services, open(f'{out}/{flat}-services.json', 'w', encoding='utf-8'), ensure_ascii=False)
json.dump(plan, open(plan_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'written into {plan_path}: {len(json.dumps(services)) // 1024} KB of layers')
