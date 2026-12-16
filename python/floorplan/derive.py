"""Derives one flat's rooms and walls from the plan's vector drawing.

Rooms: the wall outlines, window and door frames and the dashed door lines are
drawn as barriers at 0.5 cm a pixel, and each room is flood-filled from its
label. Its area is then checked against the area printed in the label.
Walls: the regions the wall outlines alone enclose that are too narrow to be
rooms.

Usage: python -I -X utf8 derive.py <outdir> <flat code> [margin pt]
Writes <flat>-derived.json and <flat>-derived.png.
"""
import json
import os
import re
import subprocess
import sys

import cv2
import numpy as np

out, flat = sys.argv[1], sys.argv[2]
margin = float(sys.argv[3]) if len(sys.argv) > 3 else 80

spans = json.load(open(f'{out}/text.json', encoding='utf-8'))
drawings = json.load(open(f'{out}/drawings.json'))


def sheet_scale(spans, default=50):
    """The drawing's scale, from its title block: "M 1:50" or "M=1:50"."""
    for s in spans:
        m = re.search(r'M\s*=?\s*1\s*:\s*(\d+)', s['text'])
        if m:
            return int(m.group(1))
    return default


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

# A prepared sheet says its scale; otherwise its title block does.
SCALE = sheetdump.scale_for(out, spans, sheet_scale(spans))
PT_TO_M = 25.4 / 72 / 1000 * SCALE       # a point on the sheet, in metres on site
CM_PER_PX = 0.5
K = PT_TO_M * 100 / CM_PER_PX            # px per pt

# ---- the flat's labels ----------------------------------------------------
labels = []
for s in spans:
    if not re.fullmatch(rf'{re.escape(flat)}(\d\d|E\d)', s['text']):
        continue
    # The label's own lines: just below the code, in the same type size, which
    # leaves out dimension figures that happen to sit close.
    below = sorted((t for t in spans if abs(t['x'] - s['x']) < 18 and 0 < t['y'] - s['y'] < 32
                    and abs(t['size'] - s['size']) < 0.3 and abs(t['dir'][0] - 1) < 0.01), key=lambda t: t['y'])
    texts = [t['text'] for t in below]
    area = next((float(t.replace(',', '.').split()[0]) for t in texts if re.match(r'^\d+,\d+ m', t)), None)
    labels.append({'code': s['text'], 'x': s['x'], 'y': s['y'], 'name': texts[0] if texts else '',
                   'finish': texts[1] if len(texts) > 1 else '', 'stated': area})

if not labels:
    sys.exit(f'No room of flat {flat} is labelled on this sheet: a room is found by a code such as {flat}01 '
             'with its name and area below it.')
xs = [l['x'] for l in labels]
ys = [l['y'] for l in labels]
x0, y0, x1, y1 = min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin
W, H = int((x1 - x0) * K) + 1, int((y1 - y0) * K) + 1

def px(p):
    return int(round((p[0] - x0) * K)), int(round((p[1] - y0) * K))

def touches(d):
    r = d['rect']
    return r[2] >= x0 and r[3] >= y0 and r[0] <= x1 and r[1] <= y1

region = [d for d in drawings if touches(d)]

def is_contour(d):
    return d['type'] == 's' and d['stroke'] == '#000000' and (abs(d['width'] - 0.425) < 0.01 or abs(d['width'] - 0.709) < 0.01)

def is_frame(d):
    return d['type'] == 's' and d['stroke'] == '#000000' and abs(d['width'] - 0.283) < 0.01

def draw(canvas, paths):
    for d in paths:
        for item in d['items']:
            if item[0] == 'l':
                cv2.line(canvas, px(item[1]), px(item[2]), 255, 1, lineType=cv2.LINE_8)
            elif item[0] == 're':
                r = item[1]
                cv2.rectangle(canvas, px((r[0], r[1])), px((r[2], r[3])), 255, 1)

contours_only = np.zeros((H, W), np.uint8)
draw(contours_only, [d for d in region if is_contour(d)])
barrier = contours_only.copy()
frames_only = np.zeros((H, W), np.uint8)
draw(frames_only, [d for d in region if is_frame(d) and all(i[0] == 'l' for i in d['items'])])
barrier |= frames_only


def arc_centre(a, b, c):
    """Centre of the circle through three points."""
    ax, ay = a
    bx, by = b
    cx, cy = c
    d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    if abs(d) < 1e-9:
        return None
    ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d
    uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d
    return ux, uy


# A swing door shows only its leaf, open, and the arc it sweeps. Shut, the
# leaf lies from the hinge, the arc's centre, to the arc's far end: draw it
# there, which closes the doorway on the plan.
doors = []
for d in region:
    if not (d['type'] == 's' and d['width'] >= 0.25 and any(i[0] == 'c' for i in d['items'])):
        continue
    curves = [i for i in d['items'] if i[0] == 'c']
    start, end = curves[0][1], curves[-1][4]
    # A point on the arc itself: a curve's control points lie off it, so take
    # the curve's own midpoint, B(0.5) = (P0 + 3 P1 + 3 P2 + P3) / 8.
    mid_curve = curves[len(curves) // 2]
    middle = [(mid_curve[1][j] + 3 * mid_curve[2][j] + 3 * mid_curve[3][j] + mid_curve[4][j]) / 8 for j in (0, 1)]
    centre = arc_centre(start, middle, end)
    if centre is None:
        continue
    radius = float(np.hypot(start[0] - centre[0], start[1] - centre[1]))
    if not 25 < radius * PT_TO_M * 100 < 130:  # a door leaf: 25 cm to 1.3 m
        continue
    # The open leaf is drawn, as a thin frame, along one edge of the swing;
    # the other edge is where the leaf lies shut, across the doorway. Only
    # that one closes it: the open edge would cut the swing out of the room.
    def along_frames(tip):
        h, t = np.array(px(centre), float), np.array(px(tip), float)
        hits = 0
        for f in np.linspace(0.15, 0.85, 15):
            x, y = (h + (t - h) * f).round().astype(int)
            hits += frames_only[max(0, y - 2):y + 3, max(0, x - 2):x + 3].any()
        return hits
    shut = min((start, end), key=along_frames)
    cv2.line(barrier, px(centre), px(shut), 255, 1)
    opened = end if shut is start else start
    doors.append({'hinge_pt': [round(v, 2) for v in centre], 'shut_pt': shut, 'open_pt': opened, 'leaf_cm': round(radius * PT_TO_M * 100)})

clean = barrier.copy()
# Archicad draws a dashed line as separate dashes; bridge gaps under 6 cm.
BRIDGE = 6
barrier = cv2.dilate(barrier, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (BRIDGE + 1, BRIDGE + 1)))
cv2.imwrite(f'{out}/{flat}-barrier.png', 255 - barrier)

def to_plan(points):
    """Pixels to metres, in page orientation (x right, y down)."""
    return [[round(p[0] * CM_PER_PX / 100, 3), round(p[1] * CM_PER_PX / 100, 3)] for p in points]

def point_in(poly, x, y):
    inside = False
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % len(poly)]
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def fill_outline(d):
    """A fill path's outline, as points, when it is made of straight lines."""
    pts = []
    for item in d['items']:
        if item[0] != 'l':
            return None
        if not pts or pts[-1] != item[1]:
            pts.append(item[1])
        pts.append(item[2])
    return pts


def shoelace(pts):
    return abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2


# A balcony's edge is a railing or a parapet, not a cut wall, so it does not
# close in the flood fill. Its floor is drawn as a filled polygon, though:
# take the largest fill under the label.
terrace_fill = {}
for label in labels:
    if not re.search(r'E\d$', label['code']):
        continue
    best = None
    for d in region:
        if d['type'] != 'f' or d['fill'] != '#ffffff':
            continue
        pts = fill_outline(d)
        if not pts or len(pts) < 4 or not point_in(pts, label['x'], label['y']):
            continue
        area = shoelace(pts) * PT_TO_M ** 2
        if best is None or area > best[0]:
            best = (area, pts)
    if best:
        terrace_fill[label['code']] = best

rooms = []
cut_off = False
room_mask = np.zeros((H, W), np.uint8)
for label in sorted(labels, key=lambda l: l['code']):
    if label['code'] in terrace_fill:
        area, pts = terrace_fill[label['code']]
        poly = np.array([px(p) for p in pts], np.int32)
        mask = np.zeros((H, W), np.uint8)
        cv2.fillPoly(mask, [poly], 1)
        simple = cv2.approxPolyDP(poly.reshape(-1, 1, 2), 2.0, True)[:, 0, :]
        rooms.append({**label, 'derived': round(float(area), 2), 'leaked': False, 'source': 'floor fill',
                      'polygon_px': simple.tolist()})
        continue
    seed = px((label['x'], label['y']))
    mask = np.zeros((H + 2, W + 2), np.uint8)
    work = barrier.copy()
    cv2.floodFill(work, mask, seed, 128)
    region_px = (work == 128)
    area = region_px.sum() * (CM_PER_PX / 100) ** 2
    oversize = area > 3 * (label['stated'] or 30)
    at_edge = bool(region_px[0, :].any() or region_px[-1, :].any() or region_px[:, 0].any() or region_px[:, -1].any())
    leaked = oversize or at_edge
    # Give back what the bridging took, up to the lines as drawn.
    grown = cv2.dilate(region_px.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (BRIDGE + 3, BRIDGE + 3)))
    grown[clean > 0] = 0
    found, _ = cv2.findContours(grown, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    outline = max(found, key=cv2.contourArea)
    simple = cv2.approxPolyDP(outline, 2.0, True)[:, 0, :]
    if not leaked:
        room_mask |= grown
    rooms.append({**label, 'derived': round(float(grown.sum() * (CM_PER_PX / 100) ** 2), 2),
                  'leaked': bool(leaked), 'source': 'flood fill', 'polygon_px': simple.tolist()})
    if at_edge and not oversize:
        cut_off = True

# A room of about its size that runs to the edge of the region was cut off by
# the region, not by a wall: its label sits further from its walls than the
# margin reaches. Start again with a wider one.
if cut_off and margin < 500:
    print(f'a room runs to the edge of the region {margin:.0f} pt round the labels: again, {margin + 100:.0f} pt')
    # Run from job.py, in its own process, the caller starts it again.
    if os.environ.get('FLOORPLAN_RERUN') == 'exit':
        sys.exit(75)
    sys.exit(subprocess.call([sys.executable, '-I', '-X', 'utf8', __file__, out, flat, str(margin + 100)]))

# ---- rooms that share one open space ----------------------------------------
# Labels in one flood region are one open space, divided by the drawing's
# areas only. Divide it with straight lines: across the widest gap between the
# labels, placed so each side gets the area its labels state, then again
# within each side. Inferred, and marked so. Only a region that is the labels'
# areas together is divided; one that ran out of the flat is a leak.
def split_open_space(mask, group):
    if len(group) == 1:
        return [(group[0], mask)]
    at = {id(r): px((r['x'], r['y'])) for r in group}
    best = None
    for axis in (0, 1):
        ordered = sorted(group, key=lambda r: at[id(r)][axis])
        for i in range(1, len(ordered)):
            gap = at[id(ordered[i])][axis] - at[id(ordered[i - 1])][axis]
            if best is None or gap > best[0]:
                best = (gap, axis, ordered[:i], ordered[i:])
    _, axis, first, second = best
    # Columns (axis 0) or rows (axis 1), from the first group's side.
    profile = mask.sum(axis=axis).astype(float) * (CM_PER_PX / 100) ** 2
    # The smaller side gets its stated area exactly; what the drawing's areas
    # and the drawn space disagree by stays with the larger, where it shows.
    near_area, far_area = sum(r['stated'] for r in first), sum(r['stated'] for r in second)
    small_near = near_area <= far_area
    order = range(len(profile)) if small_near else range(len(profile) - 1, -1, -1)
    total, cut = 0.0, order[-1]
    for i in order:
        total += profile[i]
        if total >= (near_area if small_near else far_area):
            cut = i
            break
    # The cut row or column goes to the smaller side.
    edge = cut + 1 if small_near else cut
    sl = (slice(None), slice(None, edge)) if axis == 0 else (slice(None, edge), slice(None))
    near, far = np.zeros_like(mask), mask.copy()
    near[sl] = mask[sl]
    far[sl] = 0
    # Where the line runs, across the space, for the stage picture.
    across = np.nonzero(mask[:, min(edge, mask.shape[1] - 1)] if axis == 0 else mask[min(edge, mask.shape[0] - 1), :])[0]
    line = [axis, int(edge), int(across.min()), int(across.max())] if len(across) else None
    for r in first + second:
        r.setdefault('cuts', []).append(f"{'x' if axis == 0 else 'y'} {cut * CM_PER_PX / 100:.2f} m")
        if line and line not in r.setdefault('cut_lines', []):
            r['cut_lines'].append(line)
    return split_open_space(near, first) + split_open_space(far, second)


by_region = {}
for r in rooms:
    if r['source'] == 'flood fill':
        by_region.setdefault(r['derived'], []).append(r)
for group in by_region.values():
    if len(group) < 2 or not all(g['stated'] for g in group):
        continue
    stated = sum(g['stated'] for g in group)
    if abs(group[0]['derived'] - stated) / stated > 0.12:
        continue
    mask = np.zeros((H, W), np.uint8)
    cv2.fillPoly(mask, [np.array(group[0]['polygon_px'])], 1)
    for room, part in split_open_space(mask, group):
        found, _ = cv2.findContours(part, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        outline = max(found, key=cv2.contourArea)
        room['polygon_px'] = cv2.approxPolyDP(outline, 2.0, True)[:, 0, :].tolist()
        room['derived'] = round(float(part.sum() * (CM_PER_PX / 100) ** 2), 2)
        room['leaked'] = False
        others = ', '.join(g['code'] for g in group if g is not room)
        room['source'] = f"open space with {others}, split by area at {', '.join(room.pop('cuts'))}"
        room_mask |= part

# The terrace's floor runs on past the flat, along the neighbours' balconies.
# Keep the part beside this flat: along the facade, no further than its rooms
# reach, out to the far face of the outer wall.
indoor = [r for r in rooms if r['source'] != 'floor fill' and not r['leaked']]
if indoor:
    all_px = np.array([p for r in indoor for p in r['polygon_px']])
    lo, hi = all_px.min(axis=0), all_px.max(axis=0)
    reach = int(0.45 * 100 / CM_PER_PX)
    for r in rooms:
        if r['source'] != 'floor fill':
            continue
        mask = np.zeros((H, W), np.uint8)
        cv2.fillPoly(mask, [np.array(r['polygon_px'])], 1)
        lx, ly = px((r['x'], r['y']))
        # The floor may reach past the flat only on the side, or the two sides
        # of a corner, its label is on: along the facade it stops with the flat.
        left, right, above, below = lx < lo[0], lx > hi[0], ly < lo[1], ly > hi[1]
        if not below:
            mask[hi[1] + reach:, :] = 0
        if not above:
            mask[:max(lo[1] - reach, 0), :] = 0
        if not right:
            mask[:, hi[0] + reach:] = 0
        if not left:
            mask[:, :max(lo[0] - reach, 0)] = 0
        found, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        outline = max(found, key=cv2.contourArea)
        # What the floor fill was before the clipping, and where it was clipped,
        # for the stage picture.
        r['unclipped_px'] = r['polygon_px']
        r['unclipped_area'] = r['derived']
        r['kept_sides'] = [side for side, kept in (('left', left), ('right', right), ('above', above), ('below', below)) if kept]
        r['polygon_px'] = cv2.approxPolyDP(outline, 2.0, True)[:, 0, :].tolist()
        r['derived'] = round(float(mask.sum() * (CM_PER_PX / 100) ** 2), 2)
        r['source'] = 'floor fill, clipped to the flat'

# ---- walls ------------------------------------------------------------------
free = (contours_only == 0).astype(np.uint8)
n, components, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
distance = cv2.distanceTransform(free, cv2.DIST_L2, 3)
walls = []
wall_mask = np.zeros((H, W), np.uint8)
# A wall that runs on out of the region, a party wall carrying on along the
# corridor into the next flat say, is still a wall where it runs along this
# flat's rooms: the part of it within this reach of them is kept. The outside
# runs off the region too, but is far wider than any wall.
WALL_REACH = int(0.5 * 100 / CM_PER_PX)
near_rooms = cv2.dilate(room_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * WALL_REACH + 1, 2 * WALL_REACH + 1))) > 0
for i in range(1, n):
    x, y, w, h, count = stats[i]
    piece = components == i
    if x == 0 or y == 0 or x + w >= W or y + h >= H:
        if distance[piece].max() * CM_PER_PX > 32:
            continue  # runs off the region and is wide: the outside, not a wall
        parts_n, parts = cv2.connectedComponents((piece & near_rooms).astype(np.uint8), connectivity=4)
        candidates = [parts == k for k in range(1, parts_n)]
    else:
        candidates = [piece]
    for piece in candidates:
        count = int(piece.sum())
        half_width_cm = distance[piece].max() * CM_PER_PX
        if half_width_cm > 32 or count < 40:
            continue  # a room, a fixture's hole, or a speck
        if (room_mask[piece] > 0).mean() > 0.5:
            continue
        wall_mask[piece] = 255
        found, _ = cv2.findContours(piece.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        simple = cv2.approxPolyDP(max(found, key=cv2.contourArea), 1.5, True)[:, 0, :]
        walls.append({'thickness_cm': round(half_width_cm * 2), 'polygon_px': simple.tolist()})

# ---- report -----------------------------------------------------------------
print(f'region {W}x{H} px at {CM_PER_PX} cm/px')
print(f"{'room':<8} {'name':<12} {'finish':<18} {'stated':>7} {'derived':>8} {'diff':>6}")
for r in rooms:
    diff = '' if r['stated'] is None else f"{(r['derived'] - r['stated']) / r['stated'] * 100:+.1f}%"
    print(f"{r['code']:<8} {r['name']:<12} {r['finish']:<18} {r['stated'] or 0:7.2f} {r['derived']:8.2f} {diff:>6}{'  LEAKED' if r['leaked'] else ''}")
thick = {}
for w in walls:
    thick[w['thickness_cm']] = thick.get(w['thickness_cm'], 0) + 1
print('wall pieces', len(walls), 'by inscribed thickness (cm):', dict(sorted(thick.items())))

# The window the stage pictures show: the flat's rooms and a metre round them,
# in sheet points, shared with the later steps.
drawn = [p for r in rooms if not r['leaked'] for p in r['polygon_px']]
if drawn:
    lo_px, hi_px = np.array(drawn).min(axis=0) - 1.0 * 100 / CM_PER_PX, np.array(drawn).max(axis=0) + 1.0 * 100 / CM_PER_PX
    lo_px, hi_px = np.maximum(lo_px, 0), np.minimum(hi_px, [W - 1, H - 1])
    stage_frame_pt = [float(lo_px[0] / K + x0), float(lo_px[1] / K + y0), float(hi_px[0] / K + x0), float(hi_px[1] / K + y0)]
else:
    stage_frame_pt = [x0, y0, x1, y1]

json.dump({'flat': flat, 'origin_pt': [x0, y0], 'cm_per_px': CM_PER_PX, 'rooms': rooms, 'walls': walls, 'doors': doors,
           'stage_frame_pt': stage_frame_pt},
          open(f'{out}/{flat}-derived.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ---- preview ----------------------------------------------------------------
preview = np.full((H, W, 3), 255, np.uint8)
palette = [(222, 236, 250), (226, 245, 226), (250, 236, 214), (240, 226, 250), (250, 226, 226), (226, 246, 246), (246, 246, 214), (236, 236, 236)]
for i, r in enumerate(rooms):
    if r['leaked']:
        continue
    cv2.fillPoly(preview, [np.array(r['polygon_px'])], palette[i % len(palette)])
    cv2.polylines(preview, [np.array(r['polygon_px'])], True, (120, 120, 120), 1)
preview[wall_mask > 0] = (60, 60, 60)
for d in region:
    if any(i[0] == 'c' for i in d['items']) and d['type'] == 's' and d['width'] >= 0.25:
        for item in d['items']:
            if item[0] == 'c':
                pts = np.array([px(p) for p in item[1:5]], np.float32)
                ts = np.linspace(0, 1, 16)[:, None]
                curve = ((1 - ts) ** 3) * pts[0] + 3 * ((1 - ts) ** 2) * ts * pts[1] + 3 * (1 - ts) * ts ** 2 * pts[2] + ts ** 3 * pts[3]
                cv2.polylines(preview, [curve.astype(np.int32)], False, (40, 140, 40), 1)
for r in rooms:
    sx, sy = px((r['x'], r['y']))
    text = f"{r['code'][-2:]} {r['name']}"
    cv2.putText(preview, text, (sx - 60, sy), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (20, 20, 20), 2)
    cv2.putText(preview, f"{r['derived']:.2f} / {r['stated']} m2", (sx - 60, sy + 34), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (20, 20, 160), 2)
cv2.imwrite(f'{out}/{flat}-derived.png', preview)
print('preview written')

# ---- pictures of these stages ---------------------------------------------------
# Kept with the plan, so the app can show how each step went. Only when the
# dump says which drawing it came from: the pictures are drawn over it.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stages as st  # noqa: E402

source = st.source_of(out)
if source:
    sheet = source.get('sheet') or os.path.splitext(os.path.basename(source.get('pdf') or 'sheet'))[0].split('_')[0]
    pics = st.Stages(out, flat, sheet)
    frame = st.Frame(*stage_frame_pt, PT_TO_M)
    in_frame = lambda raster: st.raster_in_frame(raster, (x0, y0), K, frame)
    fpx = lambda p: frame.pt((p[0] / K + x0, p[1] / K + y0))  # region pixel -> picture pixel
    span_m = ((stage_frame_pt[2] - stage_frame_pt[0]) * PT_TO_M, (stage_frame_pt[3] - stage_frame_pt[1]) * PT_TO_M)

    # 1. The drawing, and the labels the flat was found by.
    img = st.drawing(source.get('pdf'), source.get('page', 0), frame)
    for n, l in enumerate(sorted(labels, key=lambda l: l['code']), start=1):
        a, b = frame.pt((l['x'] - 24, l['y'] - 8)), frame.pt((l['x'] + 24, l['y'] + 34))
        cv2.rectangle(img, a, b, (225, 29, 72), 2, cv2.LINE_AA)
        st.label(img, (a[0], a[1] - 2), str(n), size=13, colour=(255, 255, 255), bold=True, box=(225, 29, 72), anchor='lb')
    area_text = lambda l: st.m2(l['stated']) if l['stated'] else 'no area'
    pics.add(
        1, 'drawing', 'The drawing and the flat\'s labels', img,
        f"The part of sheet {sheet} (1:{SCALE}) the flat is on, as the architect drew it: {span_m[0]:.1f} × {span_m[1]:.1f} m "
        f"round its rooms. Each of the flat's room labels is boxed and numbered.",
        f"The flat is found by its room labels: every label whose code starts {flat}, {len(labels)} of them. The lines below a "
        f"code, in the same type size, give the room's name, floor finish and area as the architect states it. Everything "
        f"the next steps do happens within {margin * PT_TO_M:.1f} m of these labels.",
        [(f"{n}. {l['code']}", f"{l['name']} · {l['finish']} · {area_text(l)}") for n, l in enumerate(sorted(labels, key=lambda l: l['code']), start=1)],
    )

    # 2. What a room's floor stops at.
    img = st.drawing(source.get('pdf'), source.get('page', 0), frame, fade=0.72)
    st.blend(img, in_frame(contours_only), (200, 30, 30), 1.0)
    st.blend(img, in_frame(frames_only), (30, 90, 220), 1.0)
    for d in doors:
        cv2.line(img, frame.pt(d['hinge_pt']), frame.pt(d['shut_pt']), (192, 38, 211), 3, cv2.LINE_AA)
        cv2.circle(img, frame.pt(d['hinge_pt']), 4, (192, 38, 211), -1, cv2.LINE_AA)
    st.legend(img, [((200, 30, 30), 'cut outlines of walls'), ((30, 90, 220), 'window and door frames'),
                    ((192, 38, 211), 'doors closed along the shut leaf')])
    count = lambda test: sum(1 for d in region if test(d))
    pics.add(
        2, 'barriers', 'What closes a room', img,
        "The lines a room's floor stops at, over the faded drawing: the cut outlines of the walls in red, the frames of "
        "the windows and doors in blue, and each swing door closed along its shut leaf in purple, with its hinge as a dot.",
        f"The cut outlines ({count(is_contour)} paths, drawn 0.425 and 0.709 pt wide on this sheet) and the frames "
        f"({count(lambda d: is_frame(d) and all(i[0] == 'l' for i in d['items']))} paths, 0.283 pt) are drawn onto a raster "
        f"at {CM_PER_PX} cm a pixel. A swing door shows only its open leaf and the arc it sweeps: {len(doors)} arcs of 25 cm "
        f"to 1.3 m radius were found, and each is closed from the arc's centre to the end with no leaf drawn along it, "
        f"which shuts the doorway. Dashed lines are bridged across gaps under {BRIDGE} cm so they hold like solid ones.",
        [('Cut outline paths', count(is_contour)), ('Frame paths', count(lambda d: is_frame(d) and all(i[0] == 'l' for i in d['items']))),
         ('Doors closed', len(doors)), ('Raster', f'{W} × {H} px at {CM_PER_PX} cm')],
    )

    # 3. The rooms, traced.
    img = st.drawing(source.get('pdf'), source.get('page', 0), frame, fade=0.75)
    tints = [(59, 130, 246), (16, 185, 129), (245, 158, 11), (168, 85, 247), (239, 68, 68), (20, 184, 166), (234, 179, 8), (99, 102, 241)]
    for i, r in enumerate(sorted(rooms, key=lambda r: r['code'])):
        poly = np.array([fpx(p) for p in r['polygon_px']], np.int32)
        if r['leaked']:
            st.dashed(img, poly.tolist(), (220, 38, 38), 2, closed=True)
            continue
        mask = np.zeros(img.shape[:2], np.uint8)
        cv2.fillPoly(mask, [poly], 1)
        st.blend(img, mask, tints[i % len(tints)], 0.35)
        cv2.polylines(img, [poly], True, tuple(int(v * 0.7) for v in tints[i % len(tints)]), 2, cv2.LINE_AA)
        if 'unclipped_px' in r:
            st.dashed(img, [fpx(p) for p in r['unclipped_px']], (13, 148, 136), 2, closed=True)
        for axis, edge, a, b in r.get('cut_lines', []):
            ends = [(edge, a), (edge, b)] if axis == 0 else [(a, edge), (b, edge)]
            st.dashed(img, [fpx(p) for p in ends], (15, 23, 42), 3, dash=14, gap=8)
    for r in rooms:
        cx, cy = frame.pt((r['x'], r['y']))
        st.label(img, (cx, cy - 10), f"{r['code'][len(flat):]} {r['name']}", size=15, bold=True)
        diff = f" ({(r['derived'] - r['stated']) / r['stated'] * 100:+.1f}%)" if r['stated'] else ''
        st.label(img, (cx, cy + 12), f"{st.m2(r['derived'])} / {st.m2(r['stated']) if r['stated'] else '—'}{diff}", size=13,
                 colour=(150, 20, 40) if r['leaked'] else (30, 30, 30))
    st.legend(img, [((59, 130, 246), 'each room as filled from its label'), ((15, 23, 42), 'a line placed by area, not drawn'),
                    ((13, 148, 136), 'the terrace floor before clipping to the flat')])
    splits = [r for r in rooms if r['source'].startswith('open space')]
    terraces = [r for r in rooms if 'unclipped_px' in r]
    leaks = [r for r in rooms if r['leaked']]
    how = []
    if splits:
        how.append(f"{len(splits)} labels share open space with no line drawn between them ({', '.join(r['code'] for r in splits)}); "
                   "it is divided by straight lines across the widest gaps between the labels, each placed so the smaller side "
                   "gets exactly the area its labels state, which leaves any disagreement with the larger room, where it shows")
    for r in terraces:
        how.append(f"the terrace's edge is a railing, not a cut wall, so it does not close a fill: its floor is the largest "
                   f"filled polygon under its label, {st.m2(r['unclipped_area'])}, which runs on along the neighbours' "
                   f"balconies; it is kept beside this flat, on the side{'s' if len(r['kept_sides']) > 1 else ''} its label is on "
                   f"({', '.join(r['kept_sides']) or 'none'}), {st.m2(r['derived'])}")
    if leaks:
        how.append(f"{len(leaks)} fill{'s' if len(leaks) > 1 else ''} ran out of the flat through a gap and {'were' if len(leaks) > 1 else 'was'} left out: {', '.join(r['code'] for r in leaks)}")
    pics.add(
        3, 'rooms', 'The rooms, traced', img,
        "Each room as filled from its label up to those lines, over the faded drawing, with the area its outline measures "
        "and the area its label prints. Dashed dark lines divide an open space; the dashed teal line is the terrace's "
        "floor before it was cut back to this flat.",
        "Each room is flood-filled from its label's position on the raster, then grown back over the bridged dashes to the "
        "lines as drawn, and its area is counted in pixels. " + ('; '.join(how) + '.' if how else ''),
        [(f"{r['code'][len(flat):]} {r['name']}",
          f"{st.m2(r['derived'])} traced · {st.m2(r['stated']) if r['stated'] else '—'} printed"
          + (f" · {(r['derived'] - r['stated']) / r['stated'] * 100:+.1f}%" if r['stated'] else '')
          + (' · left out' if r['leaked'] else ''))
         for r in sorted(rooms, key=lambda r: r['code'])],
    )
    print(f'stage pictures: {len(pics.records)} so far, in {pics.dir}')
