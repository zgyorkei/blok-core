"""A revised architectural sheet of the flat, read against the floor plan
sheet its plan was derived from: which fittings it moves and which areas it
restates, room by room, and whether its walls are where they were.

The revised sheet is placed on the floor plan sheet by the walls they share
(placement.py). Where it draws a line the floor plan sheet draws too, the
line takes that sheet's style, which undoes whatever another program printing
it did to the line weights; a line it adds takes the style most lines of its
own weight took. The flat is then derived from it the same way, and its
fittings and stated areas compared with the plan's. Its walls are compared
but not taken: the plan's walls, doors and windows stay those measured off
the floor plan sheet, and a difference is pictured for a person to judge.

Usage: python -I -X utf8 revise.py <base out> <flat> <revision.pdf> <page, from 1> <revision out> <stage order> [sheet name]
<base out> holds the floor plan sheet's run: its dump, <flat>-derived.json
and <flat>-plan.json. Writes <revision out>/revision.json and adds the stage
picture to the base run's stages.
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import placement  # noqa: E402
import runner  # noqa: E402
import sheetdump  # noqa: E402
import stages as st  # noqa: E402

base_out, flat, pdf, page_no, rev_out, order = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5], int(sys.argv[6])
sheet = sys.argv[7] if len(sys.argv) > 7 else os.path.splitext(os.path.basename(pdf))[0]
os.makedirs(rev_out, exist_ok=True)
name = os.path.basename(pdf)

base_paths = json.load(open(f'{base_out}/drawings.json'))
base_spans = json.load(open(f'{base_out}/text.json', encoding='utf-8'))
base_der = json.load(open(f'{base_out}/{flat}-derived.json', encoding='utf-8'))
base_plan = json.load(open(f'{base_out}/{flat}-plan.json', encoding='utf-8'))

doc = pymupdf.open(pdf)
if not 1 <= page_no <= len(doc):
    sys.exit(f'{name} has no page {page_no}: it has {len(doc)}.')
page = doc[page_no - 1]
rev_spans = sheetdump.text_spans(page)
if not rev_spans:
    sys.exit(f'Page {page_no} of {name} has no text to read: it needs to be a drawing exported as a PDF, not a scan.')
rev_paths = sheetdump.paths_of(page.get_drawings())

scale = sheetdump.scale_for(base_out, base_spans)
rev_scale = sheetdump.sheet_scale(rev_spans)
if rev_scale and rev_scale != scale:
    sys.exit(f'The revised sheet ({name}, page {page_no}) is at 1:{rev_scale} and the floor plan sheet at 1:{scale}: '
             'comparing them needs one scale.')
PT_TO_M = 25.4 / 72 / 1000 * scale
CM = base_der['cm_per_px']
K = PT_TO_M * 100 / CM
X0, Y0 = base_der['origin_pt']
indoor_of = lambda der: [r for r in der['rooms'] if not re.search(r'E\d$', r['code']) and not r.get('leaked')]
origin_px = lambda der: np.array([p for r in indoor_of(der) for p in r['polygon_px']], float).min(axis=0)
BASE_O = origin_px(base_der)
extent = np.array([p for r in base_der['rooms'] for p in r['polygon_px']], float).max(axis=0) / K + [X0, Y0]
title = next((s['text'] for s in rev_spans if re.search(r'(?i)\bterv\b', s['text']) and len(s['text']) < 60), None)
date_span = next((s['text'] for s in rev_spans if re.fullmatch(r'\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?', s['text'])), None)

# ---- placing it -----------------------------------------------------------------
try:
    placed = placement.place(base_paths, (X0, Y0, extent[0], extent[1]), rev_paths, f'The revised sheet ({name}, page {page_no})')
except placement.PlacementError as error:
    sys.exit(f'{error}: it is not of this flat, or not drawn from the same model.')
DX, DY = placed['dx'], placed['dy']
print(f"placed on the floor plan sheet by {placed['agreeing']} shared lines of {placed['votes']} votes: shift ({DX:+.2f}, {DY:+.2f}) pt")
if placed['agreeing'] < placement.MIN_AGREEING:
    sys.exit(f"Only {placed['agreeing']} lines of the revised sheet ({name}, page {page_no}) land on the floor plan sheet: too few "
             'to place it with confidence. It may be of another flat.')


def moved_item(item):
    if item[0] == 're':
        r = item[1]
        return ['re', [round(r[0] + DX, 2), round(r[1] + DY, 2), round(r[2] + DX, 2), round(r[3] + DY, 2)]]
    return [item[0]] + [[round(p[0] + DX, 2), round(p[1] + DY, 2)] for p in item[1:]]


# ---- dressing it in the floor plan sheet's styles -------------------------------
Q = 0.2  # pt: two ends within half of this of each other are the same line
box = (X0 - 60, Y0 - 60, extent[0] + 60, extent[1] + 60)


def ends(item):
    if item[0] == 'l':
        return item[1], item[2]
    if item[0] == 'c':
        return item[1], item[4]
    if item[0] == 're':
        r = item[1]
        return [r[0], r[1]], [r[2], r[3]]
    if item[0] == 'qu':
        return item[1], item[3]
    return None


def base_key(a, b):
    qa, qb = (round(a[0] / Q), round(a[1] / Q)), (round(b[0] / Q), round(b[1] / Q))
    return (qa, qb) if qa <= qb else (qb, qa)


def near_keys(a, b):
    """Every key a line within half a step of a-b could have been filed under."""
    around = lambda v: {math.floor(v / Q), math.ceil(v / Q)}
    for ax in around(a[0]):
        for ay in around(a[1]):
            for bx in around(b[0]):
                for by in around(b[1]):
                    qa, qb = (ax, ay), (bx, by)
                    yield (qa, qb) if qa <= qb else (qb, qa)


segments = collections.defaultdict(set)
for i, p in enumerate(base_paths):
    r = p['rect']
    if r[2] < box[0] or r[0] > box[2] or r[3] < box[1] or r[1] > box[3]:
        continue
    for item in p['items']:
        e = ends(item)
        if e:
            segments[(item[0], base_key(*e))].add(i)

style_of = lambda p: (p['stroke'], p['fill'], p['width'], json.dumps(p['dashes']) if p['dashes'] else None)
weight_of = lambda p: (p['type'], p['stroke'], p['fill'], round(p['width'], 2))
dressed, matched = [], []
# Every piece of the revised sheet: where it is, its path, and whether the
# floor plan sheet draws it too. What a room's drawing lacks or adds is what
# the revision changed there.
rev_pieces = []
learnt = collections.defaultdict(collections.Counter)
for p in rev_paths:
    q = dict(p, items=[moved_item(i) for i in p['items']], rect=[p['rect'][0] + DX, p['rect'][1] + DY, p['rect'][2] + DX, p['rect'][3] + DY])
    # Each piece of it votes for the styles of the floor plan sheet's pieces it
    # lies on; the two programs split a drawing into paths differently, so a
    # path here may be several there.
    styles = collections.Counter()
    pieces = found = 0
    for item in q['items']:
        e = ends(item)
        if not e:
            continue
        pieces += 1
        owners = set()
        for k in near_keys(*e):
            owners |= segments.get((item[0], k), set())
        rev_pieces.append({'kind': item[0], 'ends': e, 'path': len(dressed), 'drawn': bool(owners)})
        if owners:
            found += 1
            # Where several paths of the floor plan sheet lie on this one, a
            # wall's outline and the edge of its hatch say, it is the one most
            # like it: of its colour and kind, nearest it in weight.
            twin = min((base_paths[o] for o in owners),
                       key=lambda b: (b['stroke'] != p['stroke'], b['type'] != p['type'], abs(b['width'] - p['width'])))
            styles[style_of(twin)] += 1
    if pieces and found >= 0.6 * pieces and styles:
        stroke, fill, width, dashes = styles.most_common(1)[0][0]
        q.update(stroke=stroke, fill=fill, width=width, dashes=json.loads(dashes) if dashes else None)
        learnt[weight_of(p)][styles.most_common(1)[0][0]] += 1
        matched.append(True)
    else:
        matched.append(False)
    dressed.append(q)

# A line the floor plan sheet does not have takes the style most lines of its weight took.
taught = 0
for p, q, was_matched in zip(rev_paths, dressed, matched):
    if was_matched or weight_of(p) not in learnt:
        continue
    stroke, fill, width, dashes = learnt[weight_of(p)].most_common(1)[0][0]
    q.update(stroke=stroke, fill=fill, width=width, dashes=json.loads(dashes) if dashes else None)
    taught += 1

# A thin line through two dimension ticks is a dimension line, whatever weight
# it took: as a door or window frame it would cut a room in two.
single = lambda q: len(q['items']) == 1 and q['items'][0][0] == 'l'
seg_len = lambda it: math.hypot(it[2][0] - it[1][0], it[2][1] - it[1][1])
ticks = [((q['items'][0][1][0] + q['items'][0][2][0]) / 2, (q['items'][0][1][1] + q['items'][0][2][1]) / 2)
         for q in dressed if q['type'] == 's' and single(q) and seg_len(q['items'][0]) < 6 and q['width'] >= 0.7]


def through_ticks(it):
    (ax, ay), (bx, by) = it[1], it[2]
    length = seg_len(it)
    if length < 8:
        return False
    ux, uy = (bx - ax) / length, (by - ay) / length
    return sum(1 for tx, ty in ticks if -1 <= (tx - ax) * ux + (ty - ay) * uy <= length + 1 and abs(-(tx - ax) * uy + (ty - ay) * ux) < 0.6) >= 2


dimension_lines = 0
for q, was_matched in zip(dressed, matched):
    if not was_matched and q['type'] == 's' and single(q) and q['width'] < 0.3 and through_ticks(q['items'][0]):
        q['width'] = 0.2
        dimension_lines += 1
print(f"lines: {sum(matched)} of {len(dressed)} drawn on the floor plan sheet too, styled as there; "
      f"{taught} more styled by their weight; {dimension_lines} taken as dimension lines")
for weight, taken in sorted(learnt.items(), key=lambda kv: -sum(kv[1].values()))[:8]:
    (style, n), = taken.most_common(1)
    print(f"  {weight[0]} {weight[1]} w {weight[3]} -> {style[0]} w {style[2]}  ({n} of {sum(taken.values())})")

# Its text, moved; a room's code written short, "03" over its name, in full.
texts, rewritten = [], 0
for s in rev_spans:
    t = dict(s, x=round(s['x'] + DX, 2), y=round(s['y'] + DY, 2), bbox=[round(s['bbox'][0] + DX, 2), round(s['bbox'][1] + DY, 2),
                                                                      round(s['bbox'][2] + DX, 2), round(s['bbox'][3] + DY, 2)])
    # A room's label: its name just below, and its area in the lines under that.
    under = [u for u in rev_spans if abs(u['x'] - s['x']) < 30 and 0 < u['y'] - s['y'] < 32 and abs(u['size'] - s['size']) < 0.3]
    if re.fullmatch(r'\d\d|E\d', s['text']) and box[0] <= t['x'] <= box[2] and box[1] <= t['y'] <= box[3] and any(
            u['y'] - s['y'] < 14 and re.match(r'[A-ZÁÉÍÓÖŐÚÜŰ]', u['text']) for u in under) and any(re.match(r'^\d+,\d+ m', u['text']) for u in under):
        t['text'] = flat + s['text']
        rewritten += 1
    texts.append(t)
print(f'room codes written in full: {rewritten}')

# ---- both drawings as ink ------------------------------------------------------------
# What the revision changes is read off its lines, not off the second
# derivation alone: a sheet printed through another program derives a little
# differently, and a worktop read as one piece rather than five is not a
# change. A difference counts only where the lines themselves differ, and the
# two programs split the same line into pieces differently, so the lines are
# compared as ink, not piece by piece.
R = 4  # px per pt
INK_W, INK_H = int((box[2] - box[0]) * R) + 1, int((box[3] - box[1]) * R) + 1
to_ink = lambda p: (int(round((p[0] - box[0]) * R)), int(round((p[1] - box[1]) * R)))


def polylines(path, steps=8):
    """A path's pieces as point lists: curves flattened, rectangles closed."""
    lines = []
    for item in path['items']:
        if item[0] == 'l':
            lines.append([item[1], item[2]])
        elif item[0] == 'c':
            p = np.array(item[1:5], float)
            ts = np.linspace(0, 1, steps + 1)[:, None]
            lines.append(((1 - ts) ** 3 * p[0] + 3 * (1 - ts) ** 2 * ts * p[1] + 3 * (1 - ts) * ts ** 2 * p[2] + ts ** 3 * p[3]).tolist())
        elif item[0] == 're':
            x0_, y0_, x1_, y1_ = item[1]
            lines.append([[x0_, y0_], [x1_, y0_], [x1_, y1_], [x0_, y1_], [x0_, y0_]])
        elif item[0] == 'qu':
            lines.append(item[1:] + [item[1]])
    return lines


def ink(paths, keep):
    canvas = np.zeros((INK_H, INK_W), np.uint8)
    for p in paths:
        r = p['rect']
        if not keep(p) or r[2] < box[0] or r[0] > box[2] or r[3] < box[1] or r[1] > box[3]:
            continue
        for line in polylines(p):
            cv2.polylines(canvas, [np.array([to_ink(pt) for pt in line], np.int32)], False, 255, 1)
    return canvas


def grow(raster, cm):
    n = int(cm / 100 / PT_TO_M * R)
    return cv2.dilate(raster, np.ones((2 * n + 1, 2 * n + 1), np.uint8))


is_wall_line = lambda p: p['type'] == 's' and p['stroke'] == '#000000' and (abs(p['width'] - 0.425) < 0.01 or abs(p['width'] - 0.709) < 0.01)
plan_wall_ink, rev_wall_ink = ink(base_paths, is_wall_line), ink(dressed, is_wall_line)

# Where the revised sheet draws the flat, less 40 cm round its edge, a wall's
# thickness: a sheet of one flat is cropped to it, past the crop it shows
# nothing, and a wall the crop cuts through is cut off, not moved. Sketched
# coarse, at 2 pt a pixel: all its ink, closed across a metre, its holes
# filled, then pulled in.
LOW = 0.5  # px per pt
sketch = cv2.resize(ink(dressed, lambda p: True), (int(INK_W * LOW / R) + 1, int(INK_H * LOW / R) + 1), interpolation=cv2.INTER_AREA)
sketch = (sketch > 0).astype(np.uint8) * 255
metre = int(1.0 / PT_TO_M * LOW)
sketch = cv2.morphologyEx(sketch, cv2.MORPH_CLOSE, np.ones((metre, metre), np.uint8))
blobs, _ = cv2.findContours(sketch, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
sketch = cv2.fillPoly(np.zeros_like(sketch), blobs, 255)
inset = int(0.4 / PT_TO_M * LOW)
sketch = cv2.erode(sketch, np.ones((2 * inset + 1, 2 * inset + 1), np.uint8))
covered = cv2.resize(sketch, (INK_W, INK_H), interpolation=cv2.INTER_NEAREST)


json.dump(dressed, open(f'{rev_out}/drawings.json', 'w'), separators=(',', ':'))
json.dump(texts, open(f'{rev_out}/text.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ---- the flat as the revised sheet has it -----------------------------------------
try:
    runner.derive_flat(rev_out, flat, 150, step='revise')
    runner.run_script('build_plan.py', [rev_out, flat, sheet], step='revise')
except runner.StepError as error:
    sys.exit(f'The rooms of the revised sheet ({name}, page {page_no}) could not be read: {error}')
rev_der = json.load(open(f'{rev_out}/{flat}-derived.json', encoding='utf-8'))
rev_plan = json.load(open(f'{rev_out}/{flat}-plan.json', encoding='utf-8'))

# Both plans are in metres from the top-left of their own indoor rooms, on the
# same sheet's frame now: what is between those corners is all that differs.
delta = (np.array(rev_der['origin_pt']) - np.array(base_der['origin_pt'])) * PT_TO_M + (origin_px(rev_der) - BASE_O) * CM / 100
print(f'revised plan to the plan: {delta[0]:+.3f}, {delta[1]:+.3f} m')
# The plan's metres, on the floor plan sheet.
m_to_pt = lambda p: ((p[0] / (CM / 100) + BASE_O[0]) / K + X0, (p[1] / (CM / 100) + BASE_O[1]) / K + Y0)

# ---- what it changes -------------------------------------------------------------
room_name = {r['id']: f"{r['code']} {r['name']}" for r in base_plan['rooms']}
rev_rooms = {r['id']: r for r in rev_plan['rooms']}


def footprint(a):
    """Centre, size and turn of a fitting, the size along its own axes."""
    w, h, rot = a['width'], a['height'], a.get('rotation', 0) % 180
    if abs(rot - 90) < 2:
        w, h, rot = h, w, 0.0
    return (a['x'] + a['width'] / 2, a['y'] + a['height'] / 2), (w, h), rot


def same(a, b, tolerance=0.03):
    (ca, sa, ra), (cb, sb, rb) = footprint(a), footprint(b)
    return (a['type'] == b['type'] and math.dist(ca, cb) <= tolerance and abs(sa[0] - sb[0]) <= tolerance
            and abs(sa[1] - sb[1]) <= tolerance and min(abs(ra - rb), 180 - abs(ra - rb)) <= 2)


def size_text(a):
    return f"{a['width'] * 100:.0f} × {a['height'] * 100:.0f} cm"


def corners_m(a):
    (cx, cy), _, _ = footprint(a)
    r = math.radians(a.get('rotation', 0))
    half = [(-a['width'] / 2, -a['height'] / 2), (a['width'] / 2, -a['height'] / 2), (a['width'] / 2, a['height'] / 2), (-a['width'] / 2, a['height'] / 2)]
    return [(cx + x * math.cos(r) - y * math.sin(r), cy + x * math.sin(r) + y * math.cos(r)) for x, y in half]


def shifted(a):
    out = dict(a, x=round(a['x'] + delta[0], 3), y=round(a['y'] + delta[1], 3))
    out['details'] = {'notes': f"{a['name']}, as drawn on {sheet}"}
    return out


before_all = collections.defaultdict(list)
for a in base_plan['appliances']:
    before_all[a['roomId']].append(a)
after_all = collections.defaultdict(list)
for a in rev_plan['appliances']:
    after_all[a['roomId']].append(shifted(a))

changes, warnings, unchanged_total, compared = [], [], 0, 0
for room in base_plan['rooms']:
    rid = room['id']
    if rid not in rev_rooms:
        if before_all.get(rid):
            warnings.append(f"{room_name[rid]} was not found on the revised sheet, so its fittings were not compared.")
        continue
    before, after = list(before_all.get(rid, [])), list(after_all.get(rid, []))
    compared += len(before)
    still = []
    for a in list(before):
        twin = next((b for b in after if same(a, b)), None)
        if twin:
            still.append(a)
            before.remove(a)
            after.remove(twin)
    unchanged_total += len(still)
    if before or after:
        moves = []
        for a in list(before):
            twin = min((b for b in after if b['type'] == a['type']), key=lambda b: math.dist(footprint(a)[0], footprint(b)[0]), default=None)
            if twin:
                after.remove(twin)
                how = f"moved {math.dist(footprint(a)[0], footprint(twin)[0]):.2f} m".replace('.', ',')
                if size_text(a) != size_text(twin):
                    how += f" · {size_text(a)} → {size_text(twin)}"
                moves.append(f"{twin['name']}: {how}")
            else:
                moves.append(f"{a['name']}: no longer drawn")
        moves += [f"{b['name']}: new, {size_text(b)}" for b in after]
        # The same fittings, moved or resized, is a rearrangement and safe to
        # take. Fittings that appear or vanish may only be read differently
        # off the other sheet, a worktop as one piece rather than five: those
        # are offered, not suggested, for a person to judge by the picture.
        kinds = lambda fs: collections.Counter(f['type'] for f in fs)
        rearranged = kinds(before_all.get(rid, [])) == kinds(after_all.get(rid, []))
        change = {'kind': 'fittings', 'roomId': rid, 'room': room_name[rid], 'unchanged': len(still),
                  'before': before_all.get(rid, []), 'after': after_all.get(rid, []), 'moves': moves, 'suggested': rearranged}
        if not rearranged:
            change['note'] = (f"The revised sheet reads {len(change['after'])} fitting{'s' if len(change['after']) != 1 else ''} here where "
                              f"the plan has {len(change['before'])}. It may only read them differently: check the picture before taking it.")
        changes.append(change)
    was, now = room.get('statedArea'), rev_rooms[rid].get('statedArea')
    if was is not None and now is not None and abs(now - was) > 0.004:
        changes.append({'kind': 'area', 'roomId': rid, 'room': room_name[rid], 'before': was, 'after': now, 'suggested': True})

if compared and not unchanged_total:
    warnings.append('No fitting of the revised sheet lands where the plan has one, so it may not sit right on the floor plan '
                    'sheet: check the picture before taking its changes.')

# ---- its walls, against the plan's ---------------------------------------------------
# The cut outlines of the walls, as ink, within 3 cm of each other: a wall
# line only one sheet draws, where the revised page shows the flat at all.
only_plan = ((plan_wall_ink > 0) & (grow(rev_wall_ink, 3) == 0) & (covered > 0)).astype(np.uint8)
only_rev = ((rev_wall_ink > 0) & (grow(plan_wall_ink, 3) == 0) & (covered > 0)).astype(np.uint8)
to_m = lambda p: (((p[0] - X0) * K - BASE_O[0]) * CM / 100, ((p[1] - Y0) * K - BASE_O[1]) * CM / 100)
ink_to_m = lambda p: to_m((p[0] / R + box[0], p[1] / R + box[1]))
room_shapes = [(r, Polygon([(p['x'], p['y']) for p in r['polygon']])) for r in base_plan['rooms']]
wall_changes = collections.defaultdict(lambda: {'onlyPlan': 0.0, 'onlyRevision': 0.0})
counted = {'onlyPlan': np.zeros_like(only_plan), 'onlyRevision': np.zeros_like(only_rev)}
for mask, side in ((only_plan, 'onlyPlan'), (only_rev, 'onlyRevision')):
    # A wall line is a pixel thick here: its extent, end to end, is its length.
    n, labelled, stats, centres = cv2.connectedComponentsWithStats(cv2.dilate(mask, np.ones((3, 3), np.uint8)), connectivity=8)
    for i in range(1, n):
        length = max(stats[i][2], stats[i][3]) / R * PT_TO_M
        if length < 0.5:  # under 50 cm: a corner, a sill or a grid mark drawn a little differently
            continue
        at = Point(*ink_to_m(centres[i]))
        room, shape = min(room_shapes, key=lambda rs: rs[1].distance(at))
        if shape.distance(at) > 0.5:
            continue  # the neighbour's
        wall_changes[room['id']][side] = round(wall_changes[room['id']][side] + length, 2)
        counted[side][labelled == i] = 1
walls_same = not wall_changes
for rid, lengths in wall_changes.items():
    warnings.append(f"The walls of the revised sheet differ from the plan's by {room_name[rid]}: "
                    f"{lengths['onlyPlan']:.2f} m of wall line only on the plan, {lengths['onlyRevision']:.2f} m only on the revision. "
                    "The plan keeps its own walls: check the picture.".replace('.00 m', ' m'))

# ---- notes of a room's ceiling height -----------------------------------------------
ceilings = []
for s in texts:
    m = re.search(r'(?i)magass[aá]g\s*:?\s*(\d+[,.]\d+)\s*m', s['text'])
    if not m:
        continue
    at = Point(*to_m((s['x'], s['y'])))
    room = next((r for r, shape in room_shapes if shape.contains(at)), None)
    height = float(m.group(1).replace(',', '.'))
    if room and 2 <= height <= 6:
        suspended = any(re.search(r'(?i)álmennyezet', u['text']) and math.dist((u['x'], u['y']), (s['x'], s['y'])) < 40 for u in texts)
        ceilings.append({'roomId': room['id'], 'room': room_name[room['id']], 'height': height, 'suspended': suspended,
                         'text': s['text'] + (' · Álmennyezet' if suspended and 'lmennyezet' not in s['text'] else '')})
print(f"changes: {len(changes)}; walls {'as on the plan' if walls_same else 'differ'}; ceiling notes: {len(ceilings)}")

# ---- the picture ----------------------------------------------------------------------
frame = st.Frame(*base_der['stage_frame_pt'], PT_TO_M)
rev_frame = st.Frame(frame.rect[0] - DX, frame.rect[1] - DY, frame.rect[2] - DX, frame.rect[3] - DY, PT_TO_M)
img = st.drawing(pdf, page_no - 1, rev_frame, fade=0.6)
img = cv2.resize(img, (frame.width, frame.height)) if img.shape[:2] != (frame.height, frame.width) else img
# Where the revised page does not reach, greyed: nothing there was compared.
st.blend(img, ~st.raster_in_frame(covered, (box[0], box[1]), R, frame), (148, 163, 184), 0.35)
thick = np.ones((7, 7), np.uint8)
st.blend(img, st.raster_in_frame(cv2.dilate(counted['onlyPlan'] * 255, thick), (box[0], box[1]), R, frame), (220, 38, 38), 0.9)
st.blend(img, st.raster_in_frame(cv2.dilate(counted['onlyRevision'] * 255, thick), (box[0], box[1]), R, frame), (37, 99, 235), 0.9)


def outline(a):
    return [frame.pt(m_to_pt(c)) for c in corners_m(a)]


changed_rooms = {c['roomId'] for c in changes}
for room, shape in room_shapes:
    if room['id'] in changed_rooms:
        cv2.polylines(img, [np.array([frame.pt(m_to_pt((p['x'], p['y']))) for p in room['polygon']], np.int32)], True, (217, 119, 6), 2, cv2.LINE_AA)
for c in changes:
    if c['kind'] != 'fittings':
        continue
    for a in c['before']:
        st.dashed(img, outline(a), (220, 38, 38), 2, closed=True)
    for b in c['after']:
        cv2.polylines(img, [np.array(outline(b), np.int32)], True, (22, 163, 74), 2, cv2.LINE_AA)
        st.label(img, frame.pt(m_to_pt(footprint(b)[0])), b['name'], size=12, bold=True, colour=(21, 128, 61))
for c in changes:
    if c['kind'] == 'area':
        room = next(r for r in base_plan['rooms'] if r['id'] == c['roomId'])
        at = frame.pt(m_to_pt((room['labelPosition']['x'], room['labelPosition']['y'])))
        st.label(img, (at[0], at[1] + 30), f"{st.m2(c['before'])} → {st.m2(c['after'])}", size=13, bold=True, colour=(180, 83, 9))
st.legend(img, [((22, 163, 74), 'a fitting as the revised sheet draws it'), ((220, 38, 38), 'where the plan has it, dashed; or a wall only on the plan'),
                ((37, 99, 235), 'a wall only on the revised sheet'), ((217, 119, 6), 'a room the revision changes'),
                ((148, 163, 184), 'not on the revised page, or by its edge: not compared')])

fittings = [c for c in changes if c['kind'] == 'fittings']
areas = [c for c in changes if c['kind'] == 'area']
when = f', dated {date_span}' if date_span else ''
said = []
if fittings:
    said.append('it moves fittings in ' + ', '.join(c['room'] for c in fittings))
if areas:
    said.append('it states other areas for ' + ', '.join(c['room'] for c in areas))
said = '; '.join(said) if said else 'it changes no fitting and no stated area'
pics = st.Stages(base_out, flat, base_plan.get('source', {}).get('sheet', 'sheet'))
record = pics.add(
    order, f'revision-{order}', f"The revised sheet: {title or sheet}", img,
    f"The revised sheet ({name}, page {page_no}{when}) over the flat, where it lands on the floor plan sheet: its fittings "
    "in green where they differ from the plan's, the plan's dashed red; walls only one of the two has in red (the plan) "
    "and blue (the revision).",
    f"It was placed on the floor plan sheet by its {placed['agreeing']} lines that land on lines of that sheet "
    f"({DX:+.2f}, {DY:+.2f} pt). Where it draws a line the floor plan sheet has too, the line took that sheet's style, so "
    f"line weights changed in printing read as the architect's; {sum(matched)} of its {len(dressed)} lines did. The flat was "
    f"then derived from it the same way and compared room by room: {said}. "
    + (f"{unchanged_total} fittings land within 3 cm of where the plan has them, which confirms the placing. " if unchanged_total else '')
    + ("Where the same fittings are only moved or resized, the change is suggested; where fittings appear or vanish, it may be "
       "the second reading that differs rather than the room, so it is offered for a person to judge by this picture. "
       if any(c['kind'] == 'fittings' and not c['suggested'] for c in changes) else '')
    + ("Its walls are where the plan's are, to 3 cm. " if walls_same else "Its walls differ from the plan's in places, pictured; the plan keeps its own. ")
    + "The plan's walls, doors, windows and dimensions stay those of the floor plan sheet.",
    [(c['room'], '; '.join(c['moves'])) for c in fittings]
    + [(f"Area of {c['room']}", f"{st.m2(c['before'])} → {st.m2(c['after'])}") for c in areas]
    + [(f"Ceiling of {c['room']}", f"{c['height']:.2f} m".replace('.', ',') + (', suspended' if c['suspended'] else '')) for c in ceilings]
    + [('Placed by', f"{placed['agreeing']} shared lines"), ('Walls', 'as on the plan' if walls_same else 'differ, see the picture')],
)

json.dump({
    'pdf': name,
    'page': page_no,
    'sheet': sheet,
    'title': title,
    'date': date_span,
    'placement': {'dx': DX, 'dy': DY, 'agreeing': placed['agreeing'], 'votes': placed['votes']},
    'delta': [round(float(delta[0]), 4), round(float(delta[1]), 4)],
    'changes': changes,
    'unchangedFittings': unchanged_total,
    'walls': {'same': walls_same, 'differences': [{'roomId': rid, 'room': room_name[rid], **cm2} for rid, cm2 in wall_changes.items()]},
    'ceilings': ceilings,
    'warnings': warnings,
    'stage': {'id': record['id'], 'order': order},
}, open(f'{rev_out}/revision.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('written', f'{rev_out}/revision.json')
