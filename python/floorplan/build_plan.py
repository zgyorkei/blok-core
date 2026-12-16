"""Builds a full floor-plan model, in the app's FloorPlanModel shape, from
derive.py's rooms, walls and doors and the sheet's text and drawing.

Usage: python -I -X utf8 build_plan.py <outdir> <flat> <sheet name>
Writes <flat>-plan.json.
"""
import collections
import datetime
import json
import math
import os
import re
import sys
import unicodedata

import cv2
import numpy as np
from shapely.geometry import LineString, Point, Polygon
from skimage.morphology import skeletonize

out, flat, sheet = sys.argv[1], sys.argv[2], sys.argv[3]
derived = json.load(open(f'{out}/{flat}-derived.json', encoding='utf-8'))
spans = json.load(open(f'{out}/text.json', encoding='utf-8'))


def sheet_scale(spans, default=50):
    """The drawing's scale, from its title block: "M 1:50" or "M=1:50"."""
    for s in spans:
        m = re.search(r'M\s*=?\s*1\s*:\s*(\d+)', s['text'])
        if m:
            return int(m.group(1))
    return default


def north_bearing(spans):
    """Compass bearing the top of the sheet faces, from the north arrow's
    letter, which stands upright towards north: its baseline gives the turn."""
    marks = [s for s in spans if s['text'] == 'É' and s['size'] > 15]
    if not marks:
        return None
    dx, dy = marks[0]['dir']
    up = (dy, -dx)  # page y grows downwards
    north_from_top = math.degrees(math.atan2(up[0], -up[1])) % 360
    return round((360 - north_from_top) % 360)


def floor_level(spans):
    """The flat's finished floor level above the ground floor's: the highest
    level mark on the sheet, a balcony sitting a little lower."""
    values = [float(s['text'][1:].replace(',', '.')) for s in spans if re.fullmatch(r'\+\d+,\d\d', s['text'])]
    return max(values) if values else None


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

# A prepared sheet says its scale; otherwise its title block does.
SCALE = sheetdump.scale_for(out, spans, sheet_scale(spans))
PT_TO_M = 25.4 / 72 / 1000 * SCALE
drawings = json.load(open(f'{out}/drawings.json'))

CM = derived['cm_per_px']
X0, Y0 = derived['origin_pt']
K = PT_TO_M * 100 / CM          # px per pt
M_PER_PX = CM / 100


def pt_to_px(p):
    return ((p[0] - X0) * K, (p[1] - Y0) * K)


rooms_src = derived['rooms']
indoor_src = [r for r in rooms_src if not re.search(r'E\d$', r['code'])]
if not indoor_src:
    sys.exit(f'Flat {flat} has no indoor room on this sheet to build a plan from, only its terrace.')
all_px =np.array([p for r in indoor_src for p in r['polygon_px']], float)
ORIGIN_PX = all_px.min(axis=0)  # the plan's (0, 0): the top-left of its indoor rooms


def px_to_m(p):
    return [round((p[0] - ORIGIN_PX[0]) * M_PER_PX, 3), round((p[1] - ORIGIN_PX[1]) * M_PER_PX, 3)]


def pt_to_m(p):
    return px_to_m(pt_to_px(p))


def P(xy):
    return {'x': xy[0], 'y': xy[1]}


H = int(max(p[1] for r in rooms_src for p in r['polygon_px']) + 600)
W = int(max(p[0] for r in rooms_src for p in r['polygon_px']) + 600)

# ---- masks ------------------------------------------------------------------
def region_paths(test, pool=None):
    xs = (X0 - 5, X0 + W / K + 5)
    ys = (Y0 - 5, Y0 + H / K + 5)
    return [d for d in (drawings if pool is None else pool)
            if test(d) and d['rect'][2] >= xs[0] and d['rect'][0] <= xs[1] and d['rect'][3] >= ys[0] and d['rect'][1] <= ys[1]]


def outline_pts(d):
    pts = []
    for item in d['items']:
        if item[0] == 'l':
            if not pts or pts[-1] != item[1]:
                pts.append(item[1])
            pts.append(item[2])
        elif item[0] == 'c':
            if not pts or pts[-1] != item[1]:
                pts.append(item[1])
            pts.append(item[4])
        elif item[0] == 're':
            r = item[1]
            pts += [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]
    return pts


concrete = np.zeros((H, W), np.uint8)
for d in region_paths(lambda d: d['type'] == 'f' and d['fill'] in ('#aaaaaa', '#565656')):
    pts = outline_pts(d)
    if len(pts) >= 3:
        cv2.fillPoly(concrete, [np.array([pt_to_px(p) for p in pts], np.int32)], 1)

# ---- layers -----------------------------------------------------------------
# Where the drawing kept its CAD layers (survey.py, layers.py), each wall-ish layer's paths, filled and stroked,
# as a mask: a wall piece is then known by the layers it is drawn on, not only by its fill and thickness.
LAYER_ROLES = {}
if os.path.exists(f'{out}/layers.json'):
    LAYER_ROLES = {layer['name']: layer['role'] for layer in json.load(open(f'{out}/layers.json', encoding='utf-8')) if layer.get('role')}
# The layered paths: the floor plan's own, and its key plan's put on it where only the key plan kept them (keyplan.py).
LAYERED = [d for d in drawings if d.get('layer')]
if os.path.exists(f'{out}/keyplan.json'):
    LAYERED += json.load(open(f'{out}/keyplan.json'))
WALL_ROLES = ('wall_structural', 'column', 'wall_partition', 'wall_exterior')
layer_masks = {role: np.zeros((H, W), np.uint8) for role in WALL_ROLES}
layer_names = {role: collections.Counter() for role in WALL_ROLES}
for d in region_paths(lambda d: LAYER_ROLES.get(d.get('layer')) in WALL_ROLES, LAYERED):
    role = LAYER_ROLES[d['layer']]
    layer_names[role][d['layer']] += 1
    if d['type'] in ('f', 'fs'):
        pts = outline_pts(d)
        if len(pts) >= 3:
            cv2.fillPoly(layer_masks[role], [np.array([pt_to_px(p) for p in pts], np.int32)], 1)
    for line in sheetdump.polylines(d):
        if len(line) >= 2:
            cv2.polylines(layer_masks[role], [np.array([pt_to_px(p) for p in line], np.int32)], False, 1, 2)


if LAYER_ROLES:
    print(f"paths on a layer: {len(LAYERED)} on the sheet ({sum(1 for d in LAYERED if d.get('fromKeyPlan'))} from its key plan), "
          f"{len(region_paths(lambda d: True, LAYERED))} about the flat")
    print(f'wall layers about the flat: {len(LAYER_ROLES)} layers read, '
          + ', '.join(f'{role} {sum(layer_names[role].values())} paths' for role in WALL_ROLES))


def layer_shares(mask):
    """How much of a piece each wall layer covers, 0 to 1, by role."""
    area = mask.sum()
    if not area or not LAYER_ROLES:
        return {}
    return {role: round(float(layer_masks[role][mask > 0].sum() / area), 3) for role in WALL_ROLES}


def layer_of(mask):
    """The wall layer a piece is drawn on, by how much of it each covers: (role, layer name) where one clearly does, else None."""
    shares = sorted(((share, role) for role, share in layer_shares(mask).items()), reverse=True)
    if not shares:
        return None
    (best, role), (second, _) = shares[0], shares[1]
    if best < 0.12 or best < second * 1.5:
        return None
    return role, layer_names[role].most_common(1)[0][0]


# ---- walls ------------------------------------------------------------------
terrace_src = next((r for r in rooms_src if re.search(r'E\d$', r['code'])), None)
terrace_poly_px = Polygon(terrace_src['polygon_px']) if terrace_src else None


def rect_segment(poly):
    box = cv2.boxPoints(cv2.minAreaRect(np.array(poly, np.float32)))
    e0, e1 = box[1] - box[0], box[2] - box[1]
    if np.linalg.norm(e0) >= np.linalg.norm(e1):
        a, b = (box[1] + box[2]) / 2, (box[3] + box[0]) / 2   # midpoints of the short sides
        t = np.linalg.norm(e1)
    else:
        a, b = (box[0] + box[1]) / 2, (box[2] + box[3]) / 2
        t = np.linalg.norm(e0)
    return [(a, b, t)]


def skeleton_segments(mask):
    """A wall piece that is not a rectangle, as centreline segments: its
    skeleton traced between ends and junctions, straightened, each with the
    thickness the piece has along it."""
    skel = skeletonize(mask > 0)
    dist = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    ys, xs = np.nonzero(skel)
    pixels = set(zip(xs.tolist(), ys.tolist()))
    nbrs = lambda p: [(p[0] + dx, p[1] + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (dx or dy) and (p[0] + dx, p[1] + dy) in pixels]
    nodes = {p for p in pixels if len(nbrs(p)) != 2}
    seen_edges = set()
    segments = []
    for start in nodes or list(pixels)[:1]:
        for first in nbrs(start):
            path = [start, first]
            while path[-1] not in nodes:
                nxt = [q for q in nbrs(path[-1]) if q != path[-2] and q not in path[-3:]]
                if not nxt:
                    break
                path.append(nxt[0])
            key = frozenset((path[0], path[-1], len(path)))
            if key in seen_edges or len(path) < 6:
                continue
            seen_edges.add(key)
            curve = np.array(path, np.int32).reshape(-1, 1, 2)
            corners = cv2.approxPolyDP(curve, 3.0, False)[:, 0, :].astype(float)
            for a, b in zip(corners[:-1], corners[1:]):
                if np.linalg.norm(b - a) < 6:
                    continue
                samples = [dist[int(round(a[1] + (b[1] - a[1]) * f)), int(round(a[0] + (b[0] - a[0]) * f))] for f in np.linspace(0.2, 0.8, 7)]
                half = float(np.median(samples))
                u = (b - a) / np.linalg.norm(b - a)
                # A free end of the skeleton stops short of the wall's end by about half its thickness.
                if tuple(a.astype(int)) in nodes and len(nbrs(tuple(a.astype(int)))) == 1:
                    a = a - u * half
                if tuple(b.astype(int)) in nodes and len(nbrs(tuple(b.astype(int)))) == 1:
                    b = b + u * half
                segments.append((a, b, 2 * half))
    return segments


walls = []
dividers = []
# A piece that is not a rectangle, but whose box is wall-shaped, also stands
# for that box when looking for the gaps windows sit in: a jamb notched for a
# frame has a skeleton that runs off at angles, the box still runs along its wall.
boxes = []
for index, piece in enumerate(derived['walls']):
    poly = piece['polygon_px']
    if piece['thickness_cm'] < 5:
        dividers.append(poly)  # a balcony divider or a speck: not a wall to build
        continue
    mask = np.zeros((H, W), np.uint8)
    cv2.fillPoly(mask, [np.array(poly, np.int32)], 1)
    box = cv2.minAreaRect(np.array(poly, np.float32))
    fill = cv2.contourArea(np.array(poly, np.float32)) / max(1e-6, box[1][0] * box[1][1])
    parts = rect_segment(poly) if fill > 0.85 else skeleton_segments(mask)
    if fill <= 0.85:
        (a, b, t), = rect_segment(poly)
        if 0.18 <= t * M_PER_PX <= 0.45 and np.linalg.norm(b - a) >= 2 * t:
            boxes.append({'start': P(px_to_m(a)), 'end': P(px_to_m(b)), 'thickness': round(float(t) * M_PER_PX, 3), 'piece': f'p{index:02d}', 'box': True})
    is_concrete = (concrete[mask > 0].mean() if mask.any() else 0) > 0.4
    # Exterior where a good part of it runs along the terrace: a party wall that
    # only meets the facade at its end, by the terrace, is still a party wall.
    shape = Polygon(poly).buffer(0)
    near_terrace = (terrace_poly_px is not None and shape.area > 0
                    and shape.intersection(terrace_poly_px.buffer(0.6 / M_PER_PX)).area / shape.area > 0.3)
    drawn_on = layer_of(mask)
    for j, (a, b, t) in enumerate(parts):
        thickness = round(float(t) * M_PER_PX, 3)
        if thickness < 0.04:
            continue
        kind = 'interior_partition' if thickness <= 0.16 and not is_concrete else ('exterior' if near_terrace else 'party_wall')
        bearing = bool(is_concrete or thickness >= 0.2)
        material = 'concrete' if is_concrete else ('partition' if thickness <= 0.16 else 'masonry')
        # The layer it is drawn on says what it is, where the drawing has layers; else its fill and thickness do.
        if drawn_on:
            role = drawn_on[0]
            if role in ('wall_structural', 'column'):
                bearing = True
                kind = kind if kind != 'interior_partition' else ('exterior' if near_terrace else 'party_wall')
                material = 'concrete' if is_concrete or role == 'column' else material if material != 'partition' else 'masonry'
            elif role == 'wall_partition':
                # A wall to the neighbours drawn as a partition is still a party wall: the layer says it does not bear, not what it divides.
                bearing, material = False, 'partition'
                kind = kind if kind == 'party_wall' else 'interior_partition'
            elif role == 'wall_exterior':
                bearing, kind = False, 'exterior'
                material = material if material != 'partition' else 'masonry'
        wall = {
            'id': f'w{index:02d}{chr(97 + j) if len(parts) > 1 else ""}',
            'start': P(px_to_m(a)),
            'end': P(px_to_m(b)),
            'thickness': thickness,
            'type': kind,
            'isLoadBearing': bearing,
            'material': material,
            'piece': f'p{index:02d}',
            # How it was told: by its layer, or by its fill and thickness.
            'typedBy': 'layer' if drawn_on else 'thickness',
            **({'layer': drawn_on[1]} if drawn_on else {}),
            **({'layerShares': layer_shares(mask)} if LAYER_ROLES else {}),
        }
        if j == 0:
            wall['outline'] = [P(px_to_m(p)) for p in poly]
        walls.append(wall)

# ---- tags -------------------------------------------------------------------
def size_pair(span, near):
    """A tag's size as the sheet writes it: two numbers side by side just off
    the tag, above, below or to one side as the tag is turned, width first.
    Read by place, so a wall's thickness or a level written nearby is not."""
    for major, minor in (('y', 'x'), ('x', 'y')):
        for side in (-1, 1):
            pair = [t for t in near if re.fullmatch(r'\d{2,3}', t['text'])
                    and 11 <= side * (t[major] - span[major]) <= 17 and abs(t[minor] - span[minor]) <= 6]
            if len(pair) == 2:
                pair.sort(key=lambda t: t[minor])
                return [int(pair[0]['text']), int(pair[1]['text'])]
    return None


def tag_info(span):
    near = [t for t in spans if t is not span and abs(t['x'] - span['x']) < 24 and abs(t['y'] - span['y']) < 24]
    numbers, sill, rating = [], None, None
    for t in near:
        text = t['text']
        if re.match(r'^(DIF?|DO|WO)-\d+$', text):
            continue  # another tag, whose number is no size
        for v in re.findall(r'(?<![\d,])(\d{2,3})(?![\d,])', text if not text.startswith('pm') else ''):
            numbers.append(int(v))
        m = re.search(r'pm:?\s*(\d+)', text) or (re.fullmatch(r'\d+ pm:', text) and re.match(r'(\d+)', text))
        if m:
            sill = int(m.group(1))
        if text.startswith('EI'):
            rating = text
    numbers = size_pair(span, near) or numbers
    width = numbers[0] if numbers else None
    height = numbers[1] if len(numbers) > 1 else None
    return {'code': span['text'], 'x': span['x'], 'y': span['y'], 'width_cm': width, 'height_cm': height, 'sill_cm': sill, 'rating': rating}


tags = [tag_info(s) for s in spans if re.match(r'^(DIF?|DO|WO)-\d+$', s['text'])
        and X0 <= s['x'] <= X0 + W / K and Y0 <= s['y'] <= Y0 + H / K]


def nearest_tag(point_pt, kinds, limit_m):
    best = None
    for t in tags:
        if not t['code'].split('-')[0] in kinds:
            continue
        d = math.hypot(t['x'] - point_pt[0], t['y'] - point_pt[1]) * PT_TO_M
        if d <= limit_m and (best is None or d < best[0]):
            best = (d, t)
    return best[1] if best else None


# ---- openings ---------------------------------------------------------------
openings = []
used_tags = set()
# How each opening was found, for the stage picture: a gap in a wall, frame
# lines, or a door's swing, and the tag that gave its size.
opening_why = {}

# Exterior openings: gaps between pieces of a thick wall running in one line.
thick = [w for w in walls if w['thickness'] >= 0.18] + boxes


def line_of(w):
    a = np.array([w['start']['x'], w['start']['y']])
    b = np.array([w['end']['x'], w['end']['y']])
    u = (b - a) / max(1e-9, np.linalg.norm(b - a))
    return a, b, u


gaps = []
for i, wa in enumerate(thick):
    a1, b1, u1 = line_of(wa)
    for wb in thick[i + 1:]:
        if wa['piece'] == wb['piece'] and (wa.get('box') or wb.get('box')):
            continue  # a piece and its own box
        a2, b2, u2 = line_of(wb)
        if abs(u1[0] * u2[1] - u1[1] * u2[0]) > 0.06:
            continue  # not parallel
        n = np.array([-u1[1], u1[0]])
        if abs(np.dot(a2 - a1, n)) > 0.14:
            continue  # parallel but not in line
        t = lambda p: float(np.dot(p - a1, u1))
        s1 = sorted([t(a1), t(b1)])
        s2 = sorted([t(a2), t(b2)])
        lo, hi = (s1[1], s2[0]) if s1[1] <= s2[0] else (s2[1], s1[0])
        if 0.4 <= hi - lo <= 4.0:
            offset = np.dot(a2 - a1, n) / 2
            start = a1 + u1 * lo + n * offset
            end = a1 + u1 * hi + n * offset
            gaps.append((start, end, min(wa['thickness'], wb['thickness'])))

# Keep the narrowest gap per stretch: two pieces further along the same line
# also leave a "gap" that spans the pieces between them.
gaps.sort(key=lambda g: np.linalg.norm(g[1] - g[0]))
kept = []
for g in gaps:
    mid = (g[0] + g[1]) / 2
    if any(np.linalg.norm(mid - (k[0] + k[1]) / 2) < 0.3 for k in kept):
        continue
    if any(LineString([tuple(k[0]), tuple(k[1])]).distance(Point(*mid)) < 0.05 for k in kept):
        continue
    kept.append(g)


def m_to_pt(p):
    px_ = (p[0] / M_PER_PX + ORIGIN_PX[0], p[1] / M_PER_PX + ORIGIN_PX[1])
    return (px_[0] / K + X0, px_[1] / K + Y0)


untagged_gaps = []
# A tag sizes one opening: the gap nearest it. Another gap within reach of it
# is a doorway in a thick wall, say, and is not that window.
nearest_of = {}
for g in kept:
    tag = nearest_tag(m_to_pt((g[0] + g[1]) / 2), ('WO', 'DO'), 2.6)
    if tag:
        d = math.hypot(*(np.array(m_to_pt((g[0] + g[1]) / 2)) - (tag['x'], tag['y'])))
        if id(tag) not in nearest_of or d < nearest_of[id(tag)][0]:
            nearest_of[id(tag)] = (d, id(g))
for g in kept:
    start, end, thickness = g
    mid_pt = m_to_pt((start + end) / 2)
    tag = nearest_tag(mid_pt, ('WO', 'DO'), 2.6)
    if not tag or nearest_of[id(tag)][1] != id(g):
        untagged_gaps.append((start, end))
        continue
    used_tags.add(id(tag))
    opening_why[f"{'door' if tag['code'].startswith('DO') else 'win'}_{len(openings):02d}"] = {
        'from': 'a gap in the wall', 'tag': tag, 'gap': (start, end)}
    # The tag gives the nominal size; the gap, where it is. The gap runs a
    # little wider: it is the structural opening, the frame sits inside it.
    width = (tag['width_cm'] / 100) if tag['width_cm'] else float(np.linalg.norm(end - start))
    glazed_door = tag['code'].startswith('DO')
    openings.append({
        'id': f"{'door' if glazed_door else 'win'}_{len(openings):02d}",
        'type': 'window',
        'start': P([round(float(v), 3) for v in start]),
        'end': P([round(float(v), 3) for v in end]),
        'width': round(width, 3),
        'height': round((tag['height_cm'] or (225 if glazed_door else 150)) / 100, 2),
        'sillHeight': 0.0 if glazed_door else round((tag['sill_cm'] if tag['sill_cm'] is not None else 90) / 100, 2),
        'label': f"{tag['code']} {tag['width_cm']}×{tag['height_cm']} cm" + (' (glazed door)' if glazed_door else (f", sill {tag['sill_cm']} cm" if tag['sill_cm'] is not None else '')),
    })

# A window tag no gap answered: its window is drawn as frame lines in the
# wall, which give its extent directly. Snap their line onto the wall's.
frame_lines = []
for d in region_paths(lambda d: d['type'] == 's' and d['stroke'] == '#000000' and abs(d['width'] - 0.283) < 0.01):
    for item in d['items']:
        if item[0] == 'l':
            a, b = np.array(pt_to_m(item[1])), np.array(pt_to_m(item[2]))
            if np.linalg.norm(b - a) >= 0.35:
                frame_lines.append((a, b))
for tag in tags:
    if id(tag) in used_tags or not tag['code'].startswith(('WO', 'DO')):
        continue
    t_m = np.array(pt_to_m((tag['x'], tag['y'])))
    near = [(a, b) for a, b in frame_lines if LineString([tuple(a), tuple(b)]).distance(Point(*t_m)) < 1.6]
    if not near:
        continue
    # The window's own direction: that of its longest frame line.
    a0, b0 = max(near, key=lambda ab: np.linalg.norm(ab[1] - ab[0]))
    u = (b0 - a0) / np.linalg.norm(b0 - a0)
    n = np.array([-u[1], u[0]])
    along = [l for l in near if abs(np.dot((l[1] - l[0]) / np.linalg.norm(l[1] - l[0]), n)) < 0.05]
    ts = [float(np.dot(p - a0, u)) for l in along for p in l]
    offset = float(np.mean([np.dot(p - a0, n) for l in along for p in l]))
    host = None
    for w in thick:
        a, b, wu = line_of(w)
        if abs(wu[0] * u[1] - wu[1] * u[0]) < 0.06:
            d = abs(float(np.dot(a0 + n * offset - a, np.array([-wu[1], wu[0]]))))
            if d < 0.4 and (host is None or d < host[0]):
                host = (d, w, a, wu)
    base = a0 + n * offset
    if host:
        _, w, a, wu = host
        wn = np.array([-wu[1], wu[0]])
        base = base - wn * float(np.dot(base - a, wn))  # onto the wall's centreline
    start, end = base + u * min(ts), base + u * max(ts)
    used_tags.add(id(tag))
    glazed_door = tag['code'].startswith('DO')
    opening_why[f"{'door' if glazed_door else 'win'}_{len(openings):02d}"] = {'from': 'its frame lines', 'tag': tag, 'gap': (start, end)}
    openings.append({
        'id': f"{'door' if glazed_door else 'win'}_{len(openings):02d}",
        'type': 'window',
        'start': P([round(float(v), 3) for v in start]),
        'end': P([round(float(v), 3) for v in end]),
        'width': round((tag['width_cm'] / 100) if tag['width_cm'] else float(np.linalg.norm(end - start)), 3),
        'height': round((tag['height_cm'] or 150) / 100, 2),
        'sillHeight': 0.0 if glazed_door else round((tag['sill_cm'] if tag['sill_cm'] is not None else 90) / 100, 2),
        'label': f"{tag['code']} {tag['width_cm']}×{tag['height_cm']} cm" + (' (glazed door)' if glazed_door else (f", sill {tag['sill_cm']} cm" if tag['sill_cm'] is not None else '')),
    })

# Interior doors: from their swing.
for door in derived.get('doors', []):
    hinge, shut = door['hinge_pt'], door['shut_pt']
    mid = ((hinge[0] + shut[0]) / 2, (hinge[1] + shut[1]) / 2)
    hinge_m, shut_m = np.array(pt_to_m(hinge)), np.array(pt_to_m(shut))
    # A swing inside a gap already found belongs to that glazed door.
    owner = next((o for o in openings if LineString([(o['start']['x'], o['start']['y']), (o['end']['x'], o['end']['y'])]).distance(Point(*hinge_m)) < 0.25), None)
    if owner is not None:
        owner['hinge'] = P([round(float(v), 3) for v in hinge_m])
        continue
    tag = nearest_tag(mid, ('DI', 'DIF'), 1.8)
    width = (tag['width_cm'] / 100) if tag and tag['width_cm'] else door['leaf_cm'] / 100
    height = (tag['height_cm'] / 100) if tag and tag['height_cm'] else 2.13
    entrance = bool(tag and tag['code'].startswith('DIF'))
    opening_why[f"{'entrance' if entrance else 'door'}_{len(openings):02d}"] = {'from': 'its swing', 'tag': tag, 'door': door}
    openings.append({
        'id': f"{'entrance' if entrance else 'door'}_{len(openings):02d}",
        'type': 'door',
        'start': P([round(float(v), 3) for v in hinge_m]),
        'end': P([round(float(v), 3) for v in shut_m]),
        'width': round(width, 3),
        'height': round(height, 2),
        'hinge': P([round(float(v), 3) for v in hinge_m]),
        'leafTip': P(pt_to_m(door['open_pt'])) if door.get('open_pt') else None,
        'label': (f"{tag['code']} {tag['width_cm']}×{tag['height_cm']} cm" if tag else f"door {door['leaf_cm']} cm") + (f", {tag['rating']}" if tag and tag['rating'] else ''),
    })

# ---- rooms ------------------------------------------------------------------
ENGLISH = {'Nappali': 'Living Room', 'Konyha': 'Kitchen', 'Szoba': 'Bedroom', 'Fürdőszoba': 'Bathroom',
           'Előszoba': 'Entrance Hall', 'Erkély': 'Balcony Terrace', 'Terasz': 'Terrace', 'Wc': 'WC',
           'Közlekedő': 'Corridor', 'Közlek.': 'Corridor', 'Gardrób': 'Walk-in Wardrobe', 'Kamra': 'Pantry'}
COLOURS = ['#dedbd2', '#d9e3ea', '#e4ddd0', '#dfe6dc', '#e6dde6', '#e9e2d6', '#dde4e4']


def slug(text):
    return re.sub(r'[^a-z0-9]+', '', unicodedata.normalize('NFKD', text.lower()).encode('ascii', 'ignore').decode())


def terrace_polygon(r):
    """The balcony's floor beside this flat, closed off by the dividers to the neighbours."""
    mask = np.zeros((H, W), np.uint8)
    cv2.fillPoly(mask, [np.array(r['polygon_px'], np.int32)], 1)
    for d in dividers:
        poly = np.array(d, np.int32)
        cv2.polylines(mask, [poly], True, 0, 4)
        # A divider reaches from the building to the edge: carry it across.
        box = cv2.boxPoints(cv2.minAreaRect(poly.astype(np.float32)))
        e = box[1] - box[0] if np.linalg.norm(box[1] - box[0]) > np.linalg.norm(box[2] - box[1]) else box[2] - box[1]
        u = e / np.linalg.norm(e)
        c = np.array(cv2.minAreaRect(poly.astype(np.float32))[0])
        cv2.line(mask, tuple((c - u * 400).astype(int)), tuple((c + u * 400).astype(int)), 0, 4)
    seed = tuple(int(v) for v in pt_to_px((r['x'], r['y'])))
    n, comp = cv2.connectedComponents(mask)
    keep = (comp == comp[seed[1], seed[0]]).astype(np.uint8)
    found, _ = cv2.findContours(keep, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    outline = max(found, key=cv2.contourArea)
    return cv2.approxPolyDP(outline, 2.0, True)[:, 0, :].tolist(), float(keep.sum() * M_PER_PX ** 2)


rooms = []
terrace_m = None
for i, r in enumerate(sorted(rooms_src, key=lambda r: r['code'])):
    code = r['code'][len(flat):]
    poly_px, area = r['polygon_px'], r['derived']
    note = ''
    if re.match(r'E\d', code):
        poly_px, area = terrace_polygon(r)
        note = ' Its floor is the balcony slab beside this flat, closed off at the dividers to the neighbours.'
    elif r['source'].startswith('open space'):
        note = f" It shares one open space with the {('kitchen' if r['name'] != 'Konyha' else 'living room')}; the line between them is not drawn, and was placed so each gets its stated area."
    poly_m = [px_to_m(p) for p in poly_px]
    shape = Polygon(poly_m)
    if re.match(r'E\d', code):
        terrace_m = shape
    centroid = shape.representative_point()
    english = ENGLISH.get(r['name'], r['name'])
    rooms.append({
        'id': f'{code.lower()}_{slug(r["name"])}',
        'code': code,
        'name': r['name'],
        'englishName': english,
        'floorFinish': r['finish'],
        'polygon': [P(p) for p in poly_m],
        'statedArea': r['stated'],
        'calculatedArea': round(area, 2),
        'perimeter': round(shape.length, 2),
        'labelPosition': P([round(centroid.x, 2), round(centroid.y, 2)]),
        'color': COLOURS[i % len(COLOURS)],
        'description': f"{english}, {r['finish']}. Derived from {sheet}: the drawing gives {r['stated']} m², the outline measures {area:.2f} m².{note}",
        'windows': [], 'doors': [], 'features': [f'Floor finish: {r["finish"]}', f'Drawing area {r["stated"]} m²'],
    })

# An opening belongs to the rooms on either side of it: their outlines come
# within a wall's thickness of its middle. One that touches none of this
# flat's rooms is a neighbour's, caught by the margin round the flat.
room_shapes = [(room, Polygon([(p['x'], p['y']) for p in room['polygon']])) for room in rooms]
kept_openings = []
for o in openings:
    mid = Point((o['start']['x'] + o['end']['x']) / 2, (o['start']['y'] + o['end']['y']) / 2)
    touching = [room for room, shape in room_shapes if shape.distance(mid) < 0.3]
    if not touching:
        continue
    kept_openings.append(o)
    for room in touching:
        (room['windows'] if o['type'] == 'window' else room['doors']).append(o['id'])
    o['roomId'] = touching[0]['id']
openings = kept_openings

# ---- only this flat's walls ----------------------------------------------------
# The margin round the flat takes in pieces of the corridor and the
# neighbours' walls; keep the pieces that bound one of this flat's rooms.
from shapely.ops import unary_union
flat_shape = unary_union([shape for _, shape in room_shapes]).buffer(0.5)
pieces_near = set()
for w in walls:
    seg = LineString([(w['start']['x'], w['start']['y']), (w['end']['x'], w['end']['y'])])
    if seg.intersects(flat_shape):
        pieces_near.add(w.get('piece', w['id']))
pieces_all = {w.get('piece', w['id']) for w in walls}
walls = [w for w in walls if w.get('piece', w['id']) in pieces_near]

# ---- the terrace's edge --------------------------------------------------------
edge_trace = []  # each edge, how much of it the building covers, and whether it is a parapet
building = None
if terrace_m is not None:
    # The building as the terrace meets it: its walls, and the doors and
    # windows in them, which are facade too, not a gap in it.
    building = unary_union(
        [LineString([(w['start']['x'], w['start']['y']), (w['end']['x'], w['end']['y'])]).buffer(w['thickness'] / 2 + 0.25) for w in walls]
        + [LineString([(o['start']['x'], o['start']['y']), (o['end']['x'], o['end']['y'])]).buffer(0.4) for o in openings])
    coords = list(terrace_m.exterior.coords)
    for a, b in zip(coords[:-1], coords[1:]):
        edge = LineString([a, b])
        if edge.length < 0.3:
            continue
        # Along the facade for most of its length: the building, not the edge.
        # An outer edge meets the building only at its ends.
        covered = edge.intersection(building).length / edge.length
        edge_trace.append((a, b, covered, covered < 0.5))
        if covered >= 0.5:
            continue
        walls.append({'id': f'parapet_{len(walls):02d}', 'start': P([round(a[0], 3), round(a[1], 3)]),
                      'end': P([round(b[0], 3), round(b[1], 3)]), 'thickness': 0.15, 'type': 'balcony_parapet',
                      'isLoadBearing': False})

# ---- fixtures ---------------------------------------------------------------
appliances = []
wet = {room['id']: (room, Polygon([(p['x'], p['y']) for p in room['polygon']])) for room in rooms
       if room['name'] in ('Konyha', 'Fürdőszoba', 'Wc')}
# A kitchen in an open space with the living room: the line between them is
# inferred, and a worktop can run across it. The whole space counts.
for room in rooms:
    if room['name'] == 'Konyha' and 'open space' in room['description'] or (room['name'] == 'Konyha' and 'shares one open space' in room['description']):
        partner = next((r for r in rooms if r is not room and 'shares one open space' in r['description']), None)
        if partner:
            space = wet[room['id']][1].union(Polygon([(p['x'], p['y']) for p in partner['polygon']])).buffer(0.01)
            wet[room['id']] = (room, space)
def rect_parts(shape):
    """A worktop drawn as one L: split it at its inside corner into two runs."""
    box = shape.minimum_rotated_rectangle
    if shape.area / box.area > 0.85:
        return [shape]
    from shapely.ops import split
    best = None
    for x, y in list(shape.exterior.coords)[:-1]:
        for cut in (LineString([(x, -100), (x, 100)]), LineString([(-100, y), (100, y)])):
            pieces = [g for g in split(shape, cut).geoms if g.area > 0.05]
            if len(pieces) == 2 and all(p.area / p.minimum_rotated_rectangle.area > 0.9 for p in pieces):
                score = min(p.area for p in pieces)
                if best is None or score > best[0]:
                    best = (score, pieces)
    return best[1] if best else [shape]


curved_strokes = [d['rect'] for d in region_paths(lambda d: d['type'] == 's' and any(i[0] == 'c' for i in d['items']))]
candidates = []
for d in region_paths(lambda d: d['type'] == 'f' and d['fill'] == '#ffffff'):
    pts = outline_pts(d)
    if len(pts) < 3:
        continue
    curved = any(item[0] == 'c' for item in d['items'])
    poly_m = [pt_to_m(p) for p in pts]
    whole = Polygon(poly_m).buffer(0)
    # Down to a towel radiator's bracket, drawn as a thin U.
    if whole.is_empty or not 0.015 < whole.area < 3.0:
        continue
    # What the drawing draws inside it: an "M" marks a washing machine, and a
    # bowl's curves a basin or a WC, where size alone mixes them up.
    r = d['rect']
    marked = any(s['text'].strip() == 'M' and r[0] <= s['x'] <= r[2] and r[1] <= s['y'] <= r[3] for s in spans)
    bowls = sum(1 for c in curved_strokes if c[0] >= r[0] - 0.5 and c[2] <= r[2] + 0.5 and c[1] >= r[1] - 0.5 and c[3] <= r[3] + 0.5)
    for shape in rect_parts(whole) if not curved else [whole]:
        candidates.append((shape, curved, marked, bowls))

fixture_trace = []  # every candidate in a wet room: what it was taken for and why, or why not
for shape, curved, marked, bowls in candidates:
    poly_m = [list(c) for c in shape.exterior.coords][:-1]
    # A few centimetres' grace: a fixture on the wall, a towel radiator say,
    # can sit outside a tiling line the room's outline stops at.
    owner = next(((room, rp.buffer(0.06)) for room, rp in wet.values() if rp.buffer(0.06).contains(shape.centroid)), None)
    if not owner:
        continue
    room, rp = owner
    if shape.intersection(rp).area < 0.8 * shape.area:
        continue  # a wall piece's fill, or something reaching outside the room
    note = lambda kind, why: fixture_trace.append({'poly': poly_m, 'room': room['id'], 'kind': kind, 'why': why})
    (cx, cy), (bw, bh), angle = cv2.minAreaRect(np.array(poly_m, np.float32))
    long, short = max(bw, bh), min(bw, bh)
    kitchen = room['name'] == 'Konyha'
    if kitchen:
        if long < 0.5 or not 0.35 <= short <= 0.75:
            note(None, "not a worktop's size")
            continue
        # A worktop stands against a wall; a sofa or a table out in the room
        # is furniture the drawing sketches in, not a fixture.
        against_wall = any(
            LineString([(w['start']['x'], w['start']['y']), (w['end']['x'], w['end']['y'])]).distance(shape) < w['thickness'] / 2 + 0.06
            for w in walls if w['type'] != 'balcony_parapet'
        )
        if not against_wall:
            note(None, 'out in the room, not against a wall')
            continue
        kind, name, why = 'counter', 'Kitchen worktop', 'worktop-sized, against a wall'
    elif long >= 1.3 and 0.6 <= short <= 0.95:
        kind, name, why = 'bathtub', 'Bathtub', "a bath's size"
    elif marked and 0.5 <= short <= long <= 0.7:
        kind, name, why = 'washing_machine', 'Washing machine', 'an M drawn in it'
    elif 0.45 <= long <= 0.8 and 0.3 <= short <= 0.42 and bowls:
        kind, name, why = 'toilet', 'Wall-hung WC', f"a WC's size, {bowls} curves of a bowl in it"
    elif 0.35 <= long <= 1.0 and 0.3 <= short <= 0.6 and bowls:
        kind, name, why = 'vanity_sink', 'Washbasin', f"a basin's size, {bowls} curves of a bowl in it"
    elif 0.4 <= long <= 0.9 and 0.06 <= short <= 0.12 and wet[room['id']][1].exterior.distance(shape) < 0.1:
        kind, name, why = 'towel_radiator', 'Towel radiator', "a thin bar along the room's edge"
    else:
        note(None, "no fixture's size or marks")
        continue
    note(kind, why)
    # Which way it lies, from its long side: OpenCV's rectangle angle has
    # changed convention between versions, the box's own corners have not.
    box = cv2.boxPoints(cv2.minAreaRect(np.array(poly_m, np.float32)))
    e0, e1 = box[1] - box[0], box[2] - box[1]
    edge = e0 if np.linalg.norm(e0) >= np.linalg.norm(e1) else e1
    along = ((math.degrees(math.atan2(edge[1], edge[0])) + 90) % 180) - 90
    if abs(along) <= 45:
        width, depth, rotation = long, short, along
    else:
        width, depth, rotation = short, long, along - math.copysign(90, along)
    if abs(rotation) < 3:
        rotation = 0.0
    appliances.append({
        'id': f'fx_{len(appliances):02d}', 'name': name, 'room': 'kitchen' if kitchen else 'bathroom',
        'roomId': room['id'], 'type': kind, 'outlineColor': 'green' if kitchen else 'orange',
        'x': round(cx - width / 2, 3), 'y': round(cy - depth / 2, 3), 'width': round(width, 3), 'height': round(depth, 3),
        'rotation': round(float(rotation), 1),
        'details': {'notes': f'{name}, as drawn on {sheet}.'},
    })

# One of each per room: keep the largest.
best = {}
for a in appliances:
    if a['type'] != 'counter':
        key = (a['roomId'], a['type'])
        if key not in best or a['width'] * a['height'] > best[key]['width'] * best[key]['height']:
            best[key] = a
dropped_smaller = [a for a in appliances if a['type'] != 'counter' and best.get((a['roomId'], a['type'])) is not a]
appliances = [a for a in appliances if a['type'] == 'counter' or best.get((a['roomId'], a['type'])) is a]

# ---- dimensions ---------------------------------------------------------------
# A dimension string is a thin line through slash ticks, one at each measured
# point, with each figure beside the stretch it measures: metres with a comma
# ("5,38"), centimetres without ("10"), and a small superscript 5 for a half
# centimetre ("3,93" + "5"). A stretch is kept only if its figure agrees with
# the drawn length, which checks the geometry against the drawing's own numbers.
def figure_value(span, supers):
    text = span['text']
    value = float(text.replace(',', '.')) if ',' in text else int(text) / 100
    dx, dy = span['dir']
    x0_, y0_, x1_, y1_ = span['bbox']
    for s in supers:
        sx, sy = s['x'], s['y']
        near = max(x0_ - sx, 0, sx - x1_) + max(y0_ - sy, 0, sy - y1_) < 6
        after = (sx - span['x']) * dx + (sy - span['y']) * dy > 0
        if near and after:
            return value + int(s['text']) / 1000, f"{text}{s['text']}"
    return value, text


dimension_trace = {'ticks': [], 'inside': [], 'matched': []}  # for the stage picture


def dimension_lines():
    ticks = []
    for d in region_paths(lambda d: d['type'] == 's' and d['width'] >= 0.7 and len(d['items']) == 1 and d['items'][0][0] == 'l'):
        (ax, ay), (bx, by) = d['items'][0][1], d['items'][0][2]
        if math.hypot(bx - ax, by - ay) < 6:
            ticks.append(((ax + bx) / 2, (ay + by) / 2))
    dimension_trace['ticks'] = ticks
    in_region = lambda s: X0 <= s['x'] <= X0 + W / K and Y0 <= s['y'] <= Y0 + H / K
    figures = [s for s in spans if in_region(s) and 7.0 <= s['size'] <= 8.6 and re.fullmatch(r'\d+(,\d+)?', s['text'])]
    supers = [s for s in spans if in_region(s) and 4.5 <= s['size'] <= 5.8 and re.fullmatch(r'\d', s['text'])]

    stretches = {}
    for d in region_paths(lambda d: d['type'] == 's' and d['width'] <= 0.25 and len(d['items']) == 1 and d['items'][0][0] == 'l'):
        a, b = np.array(d['items'][0][1]), np.array(d['items'][0][2])
        length = float(np.linalg.norm(b - a))
        if length < 8:
            continue
        u = (b - a) / length
        on = sorted(float(np.dot(np.array(t) - a, u)) for t in ticks
                    if -1 <= np.dot(np.array(t) - a, u) <= length + 1 and abs(np.dot(np.array(t) - a, [-u[1], u[0]])) < 0.6)
        for t0, t1 in zip(on[:-1], on[1:]):
            if t1 - t0 < 1.5:
                continue
            p, q = a + u * t0, a + u * t1
            key = tuple(sorted([tuple(np.round(p * 2) / 2), tuple(np.round(q * 2) / 2)]))
            stretches.setdefault(key, (p, q, u))

    zone = unary_union([shape for _, shape in room_shapes]).buffer(0.35)
    found, used = [], set()
    candidates = []
    for p, q, u in stretches.values():
        length_m = float(np.linalg.norm(q - p)) * PT_TO_M
        mid = (p + q) / 2
        for i, f in enumerate(figures):
            if abs(f['dir'][0] * u[0] + f['dir'][1] * u[1]) < 0.9:
                continue  # a figure is written along its line
            rel = np.array([f['x'], f['y']]) - mid
            if abs(np.dot(rel, u)) > np.linalg.norm(q - p) / 2 + 2 or abs(np.dot(rel, [-u[1], u[0]])) > 12:
                continue
            value, text = figure_value(f, supers)
            error = abs(value - length_m)
            if error <= 0.012:
                candidates.append((error, i, p, q, u, value, text, length_m))
    candidates.sort(key=lambda c: c[0])
    taken_stretches = set()
    for error, i, p, q, u, value, text, length_m in candidates:
        key = (tuple(np.round(p, 1)), tuple(np.round(q, 1)))
        if i in used or key in taken_stretches:
            continue
        a_m, b_m = pt_to_m(p), pt_to_m(q)
        mid_m = Point((a_m[0] + b_m[0]) / 2, (a_m[1] + b_m[1]) / 2)
        if not zone.contains(mid_m):
            continue  # a dimension of the corridor or a neighbour's flat
        if LineString([a_m, b_m]).difference(zone).length > 0.3:
            continue  # one that starts here but measures something beyond
        used.add(i)
        taken_stretches.add(key)
        room = next((r for r, shape in room_shapes if shape.buffer(0.2).contains(mid_m)), None)
        horizontal, vertical = abs(u[0]) > 0.98, abs(u[1]) > 0.98
        whole, _, frac = f'{value:.3f}'.partition('.')
        formatted = f"{whole},{frac[:2] if frac[2] == '0' else frac}"
        found.append({
            'id': f'dim_{len(found):02d}',
            'p1': P(a_m),
            'p2': P(b_m),
            'offset': 0,
            'value': round(value, 3),
            'formattedValue': formatted,
            'orientation': 'horizontal' if horizontal else 'vertical' if vertical else 'aligned',
            **({'roomId': room['id']} if room else {}),
            'description': f'{text} on the drawing, measured {length_m:.3f} m',
        })
        dimension_trace['matched'].append((p, q, text, length_m))
    dimension_trace['inside'] = [(p, q) for p, q, u in stretches.values() if zone.contains(Point(*pt_to_m((p + q) / 2)))]
    unmatched = len(dimension_trace['inside'])
    return found, unmatched


dimensions, stretch_count = dimension_lines()
print(f'dimensions: {len(dimensions)} read, of {stretch_count} stretches inside the flat')

# ---- the model --------------------------------------------------------------
xs = [p['x'] for r in rooms for p in r['polygon']] + [w[k]['x'] for w in walls for k in ('start', 'end')]
ys = [p['y'] for r in rooms for p in r['polygon']] + [w[k]['y'] for w in walls for k in ('start', 'end')]
indoor = [r for r in rooms if not re.match(r'E\d', r['code'])]
outdoor = [r for r in rooms if re.match(r'E\d', r['code'])]
net = round(sum(r['statedArea'] or r['calculatedArea'] for r in indoor), 2)
gross_shape = Polygon()
for r in indoor:
    gross_shape = gross_shape.union(Polygon([(p['x'], p['y']) for p in r['polygon']]).buffer(0.25, join_style='mitre'))
# ---- what the layers add --------------------------------------------------------
# Where the drawing has layers: what each holds within the flat and its terrace, and the things the rest of the
# reading has no place for yet, columns, beams, railings, suspended ceilings, drains and fittings, as they are drawn.
FEATURE_ROLES = ('column', 'beam', 'railing', 'ceiling', 'drainage', 'sanitary', 'equipment', 'stair', 'firestop')
layer_summary = []
features = []
if LAYER_ROLES:
    zone = Polygon()
    for r in rooms:
        zone = zone.union(Polygon([(p['x'], p['y']) for p in r['polygon']]).buffer(0.4, join_style='mitre'))
    in_zone = collections.Counter()
    for d in region_paths(lambda d: True, LAYERED):
        x0, y0, x1, y1 = d['rect']
        centre = pt_to_m(((x0 + x1) / 2, (y0 + y1) / 2))
        if not zone.contains(Point(*centre)):
            continue
        in_zone[d['layer']] += 1
        role = LAYER_ROLES.get(d['layer'])
        if role not in FEATURE_ROLES:
            continue
        if role == 'drainage' and max(x1 - x0, y1 - y0) * PT_TO_M < 0.6:
            features.append({'role': role, 'layer': d['layer'], 'kind': 'point', 'points': [P(centre)]})
            continue
        for line in sheetdump.polylines(d):
            pts = [pt_to_m(p) for p in line]
            if len(pts) < 2 or max(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:])) < 0.03:
                continue
            closed = d['type'] in ('f', 'fs') or pts[0] == pts[-1]
            features.append({'role': role, 'layer': d['layer'], 'kind': 'outline' if closed else 'line', 'points': [P(p) for p in pts]})
    layer_summary = [{'name': name, 'role': LAYER_ROLES.get(name), 'paths': count} for name, count in in_zone.most_common()]
    by_layer = collections.Counter(w['typedBy'] for w in walls if w['type'] != 'balcony_parapet')
    print(f"layers: {len(layer_summary)} drawn within the flat; walls typed by their layer {by_layer.get('layer', 0)}, "
          f"by their thickness {by_layer.get('thickness', 0)}; features from the layers "
          + ', '.join(f'{role} {n}' for role, n in collections.Counter(f['role'] for f in features).most_common()))

plan = {
    'apartmentCode': flat,
    'unitTitle': f'{flat} · derived from {sheet}',
    'rooms': rooms,
    'walls': walls,
    'openings': openings,
    'appliances': appliances,
    'dimensions': dimensions,
    'boundingBox': {'minX': round(min(xs), 3), 'maxX': round(max(xs), 3), 'minY': round(min(ys), 3), 'maxY': round(max(ys), 3),
                    'width': round(max(xs) - min(xs), 3), 'height': round(max(ys) - min(ys), 3)},
    'ceilingHeight': 2.65,
    'grossArea': round(gross_shape.area, 1),
    'netLivingArea': net,
    'balconyArea': round(sum(r['statedArea'] or r['calculatedArea'] for r in outdoor), 2),
    'source': {
        'sheet': sheet,
        'scale': f'1:{SCALE}',
        'derivedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        **({'northBearing': north_bearing(spans)} if north_bearing(spans) is not None else {}),
        **({'floorLevel': floor_level(spans)} if floor_level(spans) is not None else {}),
        **({'layers': layer_summary} if layer_summary else {}),
    },
    **({'layerFeatures': features} if features else {}),
}
for o in plan['openings']:
    if o.get('leafTip') is None:
        o.pop('leafTip', None)
json.dump(plan, open(f'{out}/{flat}-plan.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

print(f"rooms {len(rooms)}, walls {len([w for w in walls if w['type'] != 'balcony_parapet'])} + parapets {len([w for w in walls if w['type'] == 'balcony_parapet'])}, openings {len(openings)}, fixtures {len(appliances)}")
for r in rooms:
    print(f"  {r['id']:<16} {r['statedArea'] if r['statedArea'] is not None else '-':>6} m² drawn, {r['calculatedArea']:>6} m² derived   windows {r['windows']} doors {r['doors']}")
for o in openings:
    print(f"  {o['id']:<12} {o['type']:<6} {o['width']:.2f} m  h {o.get('height')}  sill {o.get('sillHeight', '-')}  {o['label']}")
for a in appliances:
    print(f"  {a['id']} {a['roomId']:<14} {a['type']:<12} {a['width']:.2f} x {a['height']:.2f} m  rot {a['rotation']}")
print('bounding box', plan['boundingBox'], 'net', net, 'gross', plan['grossArea'], 'terrace', plan['balconyArea'])

# ---- pictures of these stages ---------------------------------------------------
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stages as st  # noqa: E402

source = st.source_of(out)
if source and derived.get('stage_frame_pt'):
    pics = st.Stages(out, flat, sheet)
    frame = st.Frame(*derived['stage_frame_pt'], PT_TO_M)
    room_name = {r['id']: f"{r['code']} {r['name']}" for r in rooms}
    page_no = source.get('page', 0)
    fm = lambda p: frame.pt(m_to_pt(p))  # plan metres -> picture pixel
    poly_of = lambda points: np.array([fm((q['x'], q['y']) if isinstance(q, dict) else q) for q in points], np.int32)
    faded = lambda: st.drawing(source.get('pdf'), page_no, frame, fade=0.75)

    # 4. Walls.
    img = faded()
    tone = {'concrete': (75, 85, 99), 'masonry': (180, 83, 9), 'partition': (234, 179, 8)}
    solid = [w for w in walls if w['type'] != 'balcony_parapet']
    for w in solid:
        if 'outline' in w:
            mask = np.zeros(img.shape[:2], np.uint8)
            cv2.fillPoly(mask, [poly_of(w['outline'])], 1)
            st.blend(img, mask, tone.get(w.get('material'), (120, 120, 120)), 0.55)
    kept_pieces = {w.get('piece') for w in solid}
    for index, piece in enumerate(derived['walls']):
        if f'p{index:02d}' not in kept_pieces and piece['thickness_cm'] >= 5:
            st.dashed(img, [frame.pt((p[0] / K + X0, p[1] / K + Y0)) for p in piece['polygon_px']], (120, 120, 120), 1, dash=6, gap=5, closed=True)
    for w in solid:
        a, b = fm((w['start']['x'], w['start']['y'])), fm((w['end']['x'], w['end']['y']))
        cv2.line(img, a, b, (220, 38, 38), 2, cv2.LINE_AA)
        if math.hypot(b[0] - a[0], b[1] - a[1]) > 60:
            st.label(img, ((a[0] + b[0]) // 2, (a[1] + b[1]) // 2), f"{w['thickness'] * 100:.0f}", size=12, colour=(150, 20, 20))
    st.legend(img, [(tone['concrete'], 'concrete (solid fill on the drawing)'), (tone['masonry'], 'masonry'),
                    (tone['partition'], 'partition, 16 cm or thinner'), ((220, 38, 38), 'centreline, thickness in cm'),
                    ((120, 120, 120), 'pieces left out: the corridor\'s, the neighbours\'')])
    materials = collections.Counter(w.get('material', 'wall') for w in solid)
    pieces_left_out = len([1 for i, p in enumerate(derived['walls']) if f'p{i:02d}' not in kept_pieces and p['thickness_cm'] >= 5])
    pics.add(
        4, 'walls', 'Walls', img,
        "The wall pieces as the drawing outlines them, coloured by what they are made of, with the centreline each became "
        "and its thickness in centimetres. Dashed grey pieces lie in the margin round the flat and were left out.",
        f"A wall piece is a region the cut outlines enclose that is too narrow to be a room: under 64 cm across, the width "
        f"of the widest circle that fits it. {len(derived['walls'])} were found. Concrete is told from masonry by the solid "
        f"fill the drawing puts in it; a piece 16 cm thick or less that is not concrete is a partition. A rectangular piece "
        f"becomes one centreline directly, any other shape follows its skeleton, each stretch with the thickness the piece "
        f"has along it. Pieces that do not bound one of the flat's rooms belong to the corridor or the neighbours and were "
        f"left out ({pieces_left_out}).",
        [('Wall segments', len(solid))] + [(m.capitalize(), n) for m, n in sorted(materials.items())]
        + [('Pieces left out', pieces_left_out)],
    )

    # 5. Openings.
    img = faded()
    figures = []
    for o in openings:
        why = opening_why.get(o['id'], {})
        a, b = fm((o['start']['x'], o['start']['y'])), fm((o['end']['x'], o['end']['y']))
        mid = ((a[0] + b[0]) // 2, (a[1] + b[1]) // 2)
        tag = why.get('tag')
        if tag:
            tp = frame.pt((tag['x'], tag['y']))
            st.dashed(img, [mid, tp], (100, 116, 139), 1, dash=5, gap=4)
            cv2.rectangle(img, (tp[0] - 26, tp[1] - 9), (tp[0] + 26, tp[1] + 9), (100, 116, 139), 1, cv2.LINE_AA)
        if o['type'] == 'door':
            door = why.get('door', {})
            cv2.line(img, a, b, (147, 51, 234), 4, cv2.LINE_AA)
            cv2.circle(img, a, 5, (147, 51, 234), -1, cv2.LINE_AA)
            if door.get('open_pt'):
                cv2.line(img, a, frame.pt(door['open_pt']), (196, 181, 253), 2, cv2.LINE_AA)
        else:
            cv2.line(img, a, b, (14, 165, 233), 6, cv2.LINE_AA)
        size = f"{o['width'] * 100:.0f}×{o['height'] * 100:.0f}"
        st.label(img, (mid[0], mid[1] - 14), size, size=12, colour=(30, 30, 30))
        kind = 'glazed door' if o['id'].startswith('door') and o['type'] == 'window' else ('entrance door' if o['id'].startswith('entrance') else o['type'])
        sill = f", sill {o['sillHeight'] * 100:.0f}" if o['type'] == 'window' and o.get('sillHeight') else ''
        figures.append((o['id'], f"{kind} {size} cm{sill} · from {why.get('from', '?')} · tag {tag['code'] if tag else 'none, its leaf'}"
                        + (f" · {room_name.get(o['roomId'], '')}" if o.get('roomId') else '')))
    for start, end in untagged_gaps:
        st.dashed(img, [fm(start), fm(end)], (249, 115, 22), 3)
    st.legend(img, [((14, 165, 233), 'window or glazed door, in a wall gap'), ((147, 51, 234), 'door, shut leaf and hinge'),
                    ((196, 181, 253), 'door leaf, open'), ((100, 116, 139), 'the tag that sized it'),
                    ((249, 115, 22), 'a gap no tag answered: not an opening')])
    pics.add(
        5, 'openings', 'Windows and doors', img,
        "Every opening of the flat with its size in centimetres, joined by a dashed line to the tag on the drawing that "
        "gave it. Windows and glazed doors are blue, doors purple with their hinge.",
        "Windows and glazed doors are the gaps between pieces of one thick wall running in one line, from 40 cm to 4 m long. "
        "Each is sized from the nearest window or door tag within 2.6 m (a code such as W-12 with its width, height and "
        "sill, 'pm'), not from the gap, which is the structural opening and runs a little wider. A tag no gap answered is "
        "placed by its window's frame lines instead. Doors come from their swings (the previous stage closed them): the "
        "arc's centre is the hinge, its radius the leaf, sized from the nearest door tag (DI or, for the entrance, DIF with "
        "its fire rating). Openings that touch none of the flat's rooms are the neighbours' and were left out.",
        figures,
    )

    # 6. Fixtures.
    img = faded()
    colour_of = lambda kind: (22, 163, 74) if kind == 'counter' else (234, 88, 12)
    for t in fixture_trace:
        poly = poly_of(t['poly'])
        if t['kind'] is None:
            st.dashed(img, poly.tolist(), (148, 163, 184), 1, dash=5, gap=4, closed=True)
            continue
        mask = np.zeros(img.shape[:2], np.uint8)
        cv2.fillPoly(mask, [poly], 1)
        st.blend(img, mask, colour_of(t['kind']), 0.3)
        cv2.polylines(img, [poly], True, colour_of(t['kind']), 2, cv2.LINE_AA)
    for a in dropped_smaller:
        p0, p1 = fm((a['x'], a['y'])), fm((a['x'] + a['width'], a['y'] + a['height']))
        cv2.line(img, p0, p1, (220, 38, 38), 2, cv2.LINE_AA)
    for a in appliances:
        c = fm((a['x'] + a['width'] / 2, a['y'] + a['height'] / 2))
        st.label(img, c, a['name'], size=12, colour=(30, 30, 30))
    st.legend(img, [((234, 88, 12), 'bathroom fitting'), ((22, 163, 74), 'kitchen worktop'),
                    ((148, 163, 184), 'a shape looked at and turned down'), ((220, 38, 38), 'a second of its kind in the room, left out')])
    whys = {}
    for t in fixture_trace:
        if t['kind']:
            whys.setdefault(t['kind'], t['why'])
    rejected = collections.Counter(t['why'] for t in fixture_trace if t['kind'] is None)
    pics.add(
        6, 'fixtures', 'Kitchen and bathroom fittings', img,
        "The fittings found in the kitchen and the wet rooms, filled and named; every other shape that was looked at is "
        "dashed grey.",
        "The drawing fills each fitting's outline white, so every white-filled shape of 0.015 to 3 m² lying in a kitchen, "
        "bathroom or WC is a candidate; an L-shaped worktop is split at its inside corner. Size alone mixes things up — a "
        "60 × 60 cm washing machine is the size of a basin — so the drawing's own marks decide where it has them: an M "
        "drawn inside marks a washing machine, the curves of a bowl drawn inside a basin or a WC, and a thin bar along a "
        "wet room's edge is a towel radiator. In the kitchen a worktop must stand against a wall: a table out in the room is "
        "furniture the architect sketched in. One of each kind is kept per room, the largest.",
        [(a['name'], f"{a['width'] * 100:.0f} × {a['height'] * 100:.0f} cm · {whys.get(a['type'], '')} · {room_name.get(a['roomId'], '')}")
         for a in appliances] + [(f'Turned down: {why}', n) for why, n in rejected.most_common()],
    )

    # 7. Dimensions.
    img = faded()
    for p, q in dimension_trace['inside']:
        cv2.line(img, frame.pt(p), frame.pt(q), (239, 68, 68), 1, cv2.LINE_AA)
    for p, q, text, length_m in dimension_trace['matched']:
        a, b = frame.pt(p), frame.pt(q)
        cv2.line(img, a, b, (22, 163, 74), 3, cv2.LINE_AA)
    for tx, ty in dimension_trace['ticks']:
        c = frame.pt((tx, ty))
        if 0 <= c[0] < frame.width and 0 <= c[1] < frame.height:
            cv2.circle(img, c, 2, (30, 41, 59), -1)
    st.legend(img, [((22, 163, 74), 'a stretch whose figure agrees with its length'), ((239, 68, 68), 'a stretch no figure agrees with'),
                    ((30, 41, 59), 'a slash tick')])
    matched = len(dimension_trace['matched'])
    worst = max((abs(float(f['value']) - math.hypot(f['p2']['x'] - f['p1']['x'], f['p2']['y'] - f['p1']['y'])) for f in dimensions), default=0)
    pics.add(
        7, 'dimensions', 'Dimension strings', img,
        "The flat's dimension strings: every stretch between two slash ticks, green where the figure written beside it "
        "agrees with its drawn length, red where none does.",
        f"A dimension string is a thin line (0.25 pt or less) through slash ticks, short heavy strokes; every stretch "
        f"between two ticks is a candidate. A figure counts for a stretch if it is written along it, beside it, and agrees "
        f"with its length on the sheet to 12 mm: metres with a comma ('5,38'), centimetres without ('10'), a small raised 5 "
        f"for half a centimetre. Each figure goes to one stretch, the closest match first. Stretches that measure the "
        f"corridor or a neighbour, or reach beyond the flat, were left out. {matched} of the {len(dimension_trace['inside'])} "
        f"stretches inside the flat were read; the worst agrees with its figure to {worst * 1000:.0f} mm.",
        [('Read', matched), ('Stretches inside the flat', len(dimension_trace['inside'])), ('Ticks', len(dimension_trace['ticks'])),
         ('Largest disagreement', f'{worst * 1000:.0f} mm')],
    )

    # 8. The terrace's edge.
    if edge_trace:
        img = faded()
        terrace_room = next(r for r in rooms if re.match(r'E\d', r['code']))
        mask = np.zeros(img.shape[:2], np.uint8)
        cv2.fillPoly(mask, [poly_of(terrace_room['polygon'])], 1)
        st.blend(img, mask, (20, 184, 166), 0.25)
        zone = np.zeros(img.shape[:2], np.uint8)
        for geometry in getattr(building, 'geoms', [building]):
            if geometry.geom_type == 'Polygon':
                cv2.fillPoly(zone, [poly_of(list(geometry.exterior.coords))], 1)
        st.blend(img, zone, (100, 116, 139), 0.25)
        figures = []
        for n, (a, b, covered, is_edge) in enumerate(edge_trace, start=1):
            pa, pb = fm(a), fm(b)
            if is_edge:
                cv2.line(img, pa, pb, (6, 182, 212), 6, cv2.LINE_AA)
            else:
                st.dashed(img, [pa, pb], (30, 41, 59), 3)
            st.label(img, ((pa[0] + pb[0]) // 2, (pa[1] + pb[1]) // 2), str(n), size=13, bold=True, colour=(255, 255, 255),
                     box=(6, 182, 212) if is_edge else (30, 41, 59))
            figures.append((f'Edge {n}', f"{math.dist(a, b):.2f} m · the building along {covered * 100:.0f}% of it · "
                                         f"{'balustrade' if is_edge else 'facade'}"))
        st.legend(img, [((20, 184, 166), 'the terrace'), ((100, 116, 139), 'the building: walls, doors, windows'),
                        ((6, 182, 212), 'an outer edge: the balustrade'), ((30, 41, 59), 'along the facade: not an edge')])
        pics.add(
            8, 'terrace', 'The terrace\'s edge', img,
            "The terrace with each side of its outline numbered: blue where it is an outer edge and so the balustrade, dark "
            "dashed where it runs along the building.",
            "The terrace's outline comes from its floor (stage 3), closed off at the dividers to the neighbours. A side of it is "
            "along the facade if the building covers at least half its length, the building being the walls widened by half "
            "their thickness and 25 cm, and the doors and windows in them, which are facade too: a terrace door is not a gap "
            "in it. Every other side is an outer edge, and becomes a 15 cm balustrade.",
            figures,
        )

    plan['source']['stages'] = pics.records
    json.dump(plan, open(f'{out}/{flat}-plan.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'stage pictures: {len(pics.records)}, in {pics.dir}')
