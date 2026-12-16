"""A vector sheet the tool cannot read as it is, prepared by hand: one printed
through another program, which draws the walls in other weights, or one that
shortens its room codes or has no labels at all.

  prepare_vector(pdf, page, out)    the page's dump, its picture, and its lines
                                    grouped by style and shape, each with what
                                    it is most likely to be
  apply_vector(out, choices, dest)  the page as the steps read one: every line
                                    in the pen of what it was said to be, room
                                    codes in full, rooms added by hand labelled,
                                    the scale stated

The choices are {"flat": "A12", "scale": 50, "roles": {group key: role},
"overrides": {path index: role}, "rooms": [{"at": [x, y] pt, "code": "01",
"name", "finish", "area"}]}. A role is one of ROLES.
"""
import collections
import json
import math
import os
import re
import shutil
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

ROLES = ['wall', 'frame', 'door', 'dimension', 'tick', 'concrete', 'white', 'other']
# The pens the steps read each by, as Archicad draws them.
CANON = {
    'wall': {'type': 's', 'stroke': '#000000', 'fill': None, 'width': 0.425},
    'frame': {'type': 's', 'stroke': '#000000', 'fill': None, 'width': 0.283},
    'door': {'type': 's', 'stroke': '#000000', 'fill': None, 'width': 0.3},
    'dimension': {'type': 's', 'stroke': '#000000', 'fill': None, 'width': 0.2},
    'tick': {'type': 's', 'stroke': '#000000', 'fill': None, 'width': 0.8},
    'concrete': {'type': 'f', 'stroke': None, 'fill': '#aaaaaa', 'width': 0},
    'white': {'type': 'f', 'stroke': None, 'fill': '#ffffff', 'width': 0},
}
IMAGE_PX = 4000  # the long side of the page's picture
MAX_SEGMENTS = 80000  # sent to the page to highlight and click on
SHORT_CODE = re.compile(r'\d\d|E\d')
FULL_CODE = re.compile(r'([A-Z]\d{3})(\d\d|E\d)')
AREA = re.compile(r'^(\d+),(\d+) m')


def luminance(colour):
    return sum(int(colour[i:i + 2], 16) for i in (1, 3, 5)) / 3 if colour else 255


def shape_of(path):
    kinds = {item[0] for item in path['items']}
    if kinds == {'l'}:
        return 'line'
    if 'c' in kinds:
        return 'curve'
    if kinds <= {'re', 'qu'}:
        return 'rect'
    return 'mixed'


def single_line(path):
    return len(path['items']) == 1 and path['items'][0][0] == 'l'


def seg_length(item):
    return math.hypot(item[2][0] - item[1][0], item[2][1] - item[1][1])


def group_key(path, shape):
    return f"{path['type']}|{path['stroke'] or ''}|{path['fill'] or ''}|{path['width']:.3f}|{shape}"


def is_black(colour):
    return bool(colour) and all(int(colour[i:i + 2], 16) < 0x30 for i in (1, 3, 5))


def shapes(paths):
    """Each path's shape, with dimension ticks and the thin lines through them
    told apart. A dimension line may be drawn in many short pieces end to end,
    so the pieces are joined into chains first and each chain is tried whole."""
    black = lambda p: p['type'] in ('s', 'fs') and is_black(p['stroke'])
    tick = lambda p: black(p) and single_line(p) and seg_length(p['items'][0]) < 6 and p['width'] >= 0.6
    ticks = [((p['items'][0][1][0] + p['items'][0][2][0]) / 2, (p['items'][0][1][1] + p['items'][0][2][1]) / 2) for p in paths if tick(p)]
    cell = 40.0
    grid = collections.defaultdict(list)
    for t in ticks:
        grid[(int(t[0] // cell), int(t[1] // cell))].append(t)

    # Thin black straight pieces, joined where one ends at another's start and
    # they run the same way. Thin for this sheet: up to 1.7 times its
    # commonest black line, the frames' pen, whatever pens it was printed in.
    widths = collections.Counter(round(p['width'], 3) for p in paths if black(p) and single_line(p) and not tick(p) and p['width'] > 0.05)
    limit = max(0.35, 1.7 * widths.most_common(1)[0][0]) if widths else 0.35
    thin = [i for i, p in enumerate(paths) if black(p) and single_line(p) and p['width'] < limit and not tick(p) and seg_length(p['items'][0]) > 0.2]
    parent = {i: i for i in thin}

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def direction(i):
        (ax, ay), (bx, by) = paths[i]['items'][0][1], paths[i]['items'][0][2]
        length = math.hypot(bx - ax, by - ay)
        return ((bx - ax) / length, (by - ay) / length)

    ends = collections.defaultdict(list)
    for i in thin:
        for p in paths[i]['items'][0][1:3]:
            ends[(round(p[0] / 0.5), round(p[1] / 0.5))].append(i)
    for bucket in ends.values():
        for a in bucket:
            for b in bucket:
                if a < b:
                    da, db = direction(a), direction(b)
                    if abs(da[0] * db[1] - da[1] * db[0]) < 0.05:
                        parent[root(a)] = root(b)
    chains = collections.defaultdict(list)
    for i in thin:
        chains[root(i)].append(i)

    def through_ticks(members):
        points = [p for i in members for p in paths[i]['items'][0][1:3]]
        ux, uy = direction(members[0])
        along = [p[0] * ux + p[1] * uy for p in points]
        lo, hi = min(along), max(along)
        if hi - lo < 8:
            return False
        a = points[along.index(lo)]
        near = set()
        xs, ys = [p[0] for p in points], [p[1] for p in points]
        for gx in range(int(min(xs) // cell) - 1, int(max(xs) // cell) + 2):
            for gy in range(int(min(ys) // cell) - 1, int(max(ys) // cell) + 2):
                near.update(grid.get((gx, gy), []))
        on = sum(1 for tx, ty in near if lo - 1 <= tx * ux + ty * uy <= hi + 1 and abs(-(tx - a[0]) * uy + (ty - a[1]) * ux) < 0.6)
        return on >= 2

    dimension = set()
    for members in chains.values():
        if through_ticks(members):
            dimension.update(members)
    found = []
    for i, p in enumerate(paths):
        found.append('tick' if tick(p) else 'dimline' if i in dimension else shape_of(p))
    return found


def suggest(groups):
    """What each group most likely is. A sheet drawn in Archicad's own pens is
    read as it always is; another is read by weight: its commonest thin black
    line is a frame, lines nearly twice as heavy or more are walls."""
    def black(g):
        return g['type'] in ('s', 'fs') and is_black(g['stroke'])

    archicad = sum(g['count'] for g in groups if black(g) and any(abs(g['width'] - w) < 0.01 for w in (0.425, 0.709))) >= 20
    lines = [g for g in groups if black(g) and g['shape'] in ('line', 'mixed')]
    thin = max(lines, key=lambda g: g['count'])['width'] if lines else 0.25
    for g in groups:
        role = 'other'
        if g['shape'] == 'tick':
            role = 'tick'
        elif g['shape'] == 'dimline':
            role = 'dimension'
        elif g['type'] in ('f', 'fs') and g['fill'] == '#ffffff':
            role = 'white'
        elif archicad:
            if g['type'] == 'f' and g['fill'] in ('#aaaaaa', '#565656'):
                role = 'concrete'
            elif black(g) and any(abs(g['width'] - w) < 0.01 for w in (0.425, 0.709)):
                role = 'wall'
            elif black(g) and g['shape'] == 'line' and abs(g['width'] - 0.283) < 0.01:
                role = 'frame'
            elif black(g) and g['shape'] == 'curve' and g['width'] >= 0.25:
                role = 'door'
        elif black(g):
            if g['shape'] == 'curve' and g['width'] >= thin * 0.9:
                role = 'door'
            elif g['shape'] in ('line', 'mixed', 'rect') and g['width'] >= thin * 1.8:
                role = 'wall'
            elif g['shape'] == 'line' and abs(g['width'] - thin) < 0.02:
                role = 'frame'
        g['role'] = role
    return archicad


def labels_on(spans):
    """The room labels: full codes by flat, and codes written short with a name and area under them."""
    def under(s):
        return sorted((t for t in spans if abs(t['x'] - s['x']) < 30 and 0 < t['y'] - s['y'] < 32 and abs(t['size'] - s['size']) < 0.3),
                      key=lambda t: t['y'])

    def entry(s, code):
        lines = [t['text'] for t in under(s)]
        area = next((float(f'{m.group(1)}.{m.group(2)}') for m in (AREA.match(t) for t in lines) if m), None)
        return {'code': code, 'name': lines[0] if lines else '', 'finish': lines[1] if len(lines) > 1 and not AREA.match(lines[1]) else '',
                'area': area, 'x': s['x'], 'y': s['y']}

    full = collections.defaultdict(list)
    short = []
    for s in spans:
        m = FULL_CODE.fullmatch(s['text'])
        if m:
            full[m.group(1)].append(entry(s, m.group(2)))
        elif SHORT_CODE.fullmatch(s['text']):
            e = entry(s, s['text'])
            if e['name'] and re.match(r'[A-ZÁÉÍÓÖŐÚÜŰ]', e['name']) and e['area']:
                short.append(e)
    return {'flats': {code: rooms for code, rooms in full.items() if len(rooms) >= 2}, 'short': short}


def prepare_vector(pdf, page_no, out):
    os.makedirs(out, exist_ok=True)
    doc = pymupdf.open(pdf)
    page = doc[page_no - 1]
    spans = sheetdump.text_spans(page)
    raw = page.get_drawings()
    paths = sheetdump.paths_of(raw)
    json.dump(spans, open(f'{out}/text.json', 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(paths, open(f'{out}/drawings.json', 'w'), separators=(',', ':'))
    # Its layers too, as the survey keeps them, so a page prepared first is read by them as well.
    import keyplan
    keyplan.write_layers(out, doc, raw, paths, spans, list(page.rect), log=lambda *_: None)

    zoom = min(4.0, IMAGE_PX / max(page.rect.width, page.rect.height))
    page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False).save(f'{out}/page.png')

    kinds = shapes(paths)
    groups = {}
    for i, (p, shape) in enumerate(zip(paths, kinds)):
        key = group_key(p, shape)
        g = groups.setdefault(key, {'key': key, 'type': p['type'], 'stroke': p['stroke'], 'fill': p['fill'], 'width': p['width'],
                                    'shape': shape, 'count': 0, 'paths': []})
        g['count'] += 1
        g['paths'].append(i)
    listed = sorted(groups.values(), key=lambda g: -g['count'])
    archicad = suggest(listed)

    # The lines, to highlight and click on: each piece with its path, every
    # path if they are not too many, an even share of each group if they are.
    total = sum(sum(len(line) - 1 for line in sheetdump.polylines(p, 4)) for p in paths)
    step = max(1, math.ceil(total / MAX_SEGMENTS))
    segments = []
    for g in listed:
        for i in g['paths'][::step]:
            for line in sheetdump.polylines(paths[i], 4):
                for a, b in zip(line, line[1:]):
                    segments.append([i, round(a[0], 1), round(a[1], 1), round(b[0], 1), round(b[1], 1)])
    for g in listed:
        del g['paths']
    info = {
        'kind': 'vector',
        'page': {'width': round(page.rect.width, 2), 'height': round(page.rect.height, 2)},
        'image': {'file': 'page.png', 'pxPerPt': zoom},
        'scale': sheetdump.sheet_scale(spans),
        'archicad': archicad,
        'groups': listed,
        'labels': labels_on(spans),
        'pathCount': len(paths),
        'pathOf': [group_key(p, shape) for p, shape in zip(paths, kinds)],
    }
    json.dump({**info, 'pdf': os.path.abspath(pdf), 'pageNo': page_no}, open(f'{out}/prepare.json', 'w', encoding='utf-8'), ensure_ascii=False)
    return {**info, 'segments': segments}


def restyle(path, role):
    if role in CANON:
        return {**path, **CANON[role]}
    # Something else: kept, but in nothing the steps would read as one of them.
    out = dict(path)
    if out.get('stroke') == '#000000':
        out['stroke'] = '#0b0b0b'
    if out.get('fill') in ('#ffffff', '#aaaaaa', '#565656'):
        out['fill'] = '#fefefe' if out['fill'] == '#ffffff' else '#a9a9a9'
    return out


def apply_vector(out, choices, dest):
    """The prepared page as the steps read one, in `dest`."""
    os.makedirs(dest, exist_ok=True)
    info = json.load(open(f'{out}/prepare.json', encoding='utf-8'))
    paths = json.load(open(f'{out}/drawings.json'))
    spans = json.load(open(f'{out}/text.json', encoding='utf-8'))
    flat = choices['flat']
    roles = choices.get('roles') or {}
    overrides = {int(k): v for k, v in (choices.get('overrides') or {}).items()}
    default = {g['key']: g['role'] for g in info['groups']}
    restyled = []
    for i, p in enumerate(paths):
        key = info['pathOf'][i]
        role = overrides.get(i) or roles.get(key) or default.get(key, 'other')
        restyled.append(restyle(p, role if role in ROLES else 'other'))

    # Room codes written short take the flat's; rooms added by hand get labels.
    texts = []
    for s in spans:
        t = dict(s)
        if SHORT_CODE.fullmatch(s['text']) and any(e['x'] == s['x'] and e['y'] == s['y'] for e in info['labels']['short']):
            t['text'] = flat + s['text']
        texts.append(t)
    for room in choices.get('rooms') or []:
        x, y = room['at']
        texts += sheetdump.label_spans(flat + room['code'], room.get('name'), room.get('finish'), room.get('area'), x, y, 6.0)

    # Windows and doors marked by hand, in the sheet's points: a sheet with no
    # window tags has its windows only so.
    import scan
    scale = choices.get('scale') or info.get('scale') or 50
    m_per_pt = 25.4 / 72 / 1000 * scale
    same = lambda p: [round(float(p[0]), 2), round(float(p[1]), 2)]
    window_paths, window_texts = scan.window_marks(choices.get('windows') or [], same, m_per_pt, 0.05 / m_per_pt)
    restyled += window_paths + scan.door_marks(choices.get('doors') or [], same, m_per_pt)
    texts += window_texts

    json.dump(restyled, open(f'{dest}/drawings.json', 'w'), separators=(',', ':'))
    json.dump(texts, open(f'{dest}/text.json', 'w', encoding='utf-8'), ensure_ascii=False)
    # The page's layers come along (prepare_vector wrote them), and where only its key plan has them, that plan's fit.
    for name in ('layers.json', 'keyplan.json'):
        if os.path.exists(f'{out}/{name}'):
            shutil.copyfile(f'{out}/{name}', f'{dest}/{name}')
    key_plan = json.load(open(f'{out}/source.json', encoding='utf-8')).get('keyPlan') if os.path.exists(f'{out}/source.json') else None
    json.dump({'pdf': info['pdf'], 'page': info['pageNo'] - 1, 'sheet': choices.get('sheet') or os.path.splitext(os.path.basename(info['pdf']))[0],
               'scale': choices.get('scale') or info.get('scale') or 50, 'prepared': 'by hand', **({'keyPlan': key_plan} if key_plan else {})},
              open(f'{dest}/source.json', 'w', encoding='utf-8'), ensure_ascii=False)
    counts = collections.Counter(restyled[i]['width'] if restyled[i]['stroke'] == '#000000' else 'other' for i in range(len(restyled)))
    print('prepared:', {k: v for k, v in counts.items() if k != 'other'}, f"{len(choices.get('rooms') or [])} rooms added by hand")


if __name__ == '__main__':
    if sys.argv[1] == 'vector':
        result = prepare_vector(sys.argv[2], int(sys.argv[3]), sys.argv[4])
        print(json.dumps({k: v for k, v in result.items() if k not in ('segments', 'pathOf')}, ensure_ascii=False)[:3000])
    elif sys.argv[1] == 'apply':
        apply_vector(sys.argv[2], json.load(open(sys.argv[3], encoding='utf-8')), sys.argv[4])
