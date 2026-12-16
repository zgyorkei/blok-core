"""The text of a scanned plan, read on this computer (RapidOCR, the PaddleOCR
models on ONNX Runtime), and what it gives the tracing: the rooms' labels,
and the scale.

  read(out)    reads <out>/scan.png, writes <out>/reading.json and returns it:
               every reading, the room labels put together from them, and the
               scale suggested two ways, each checking the other

The page is read twice, as it is and turned a quarter, for the dimension
figures that run up it. A reading is then cleaned as a Hungarian plan writes:
a decimal comma, "m2" off an area, and a room's name or floor snapped to the
nearest one plans use, since the model has no ő or ű.

The scale: from the paper, when its size is known (a scanned PDF's page is the
paper scanned, and a scanner writes its resolution into a picture) and the
title block says "M 1:50"; and from the dimensions, the figures of one chain
against how far apart they stand, the middle one of all those that agree.
"""
import json
import math
import os
import re
import sys
import time
import unicodedata

import cv2
import numpy as np

ROOM_WORDS = ['Előszoba', 'Nappali', 'Konyha', 'Szoba', 'Fürdőszoba', 'Erkély', 'Terasz', 'WC', 'Kamra', 'Gardrób', 'Háló', 'Hálószoba',
              'Étkező', 'Közlekedő', 'Tároló', 'Dolgozó', 'Loggia', 'Mosókonyha', 'Spájz', 'Fürdő', 'Zuhany', 'Előtér', 'Lépcső',
              'SPC', 'kerámia', 'Fagyálló kerámia', 'parketta', 'laminált', 'járólap', 'csempe', 'szőnyeg', 'PVC']
CODE = re.compile(r'\d\d|E\d')
FULL_CODE = re.compile(r'([A-Z]\d{3})(\d\d|E\d)')
AREA = re.compile(r'^(\d+),(\d+)\s*m')
METRES = re.compile(r'^\d{1,2},\d{2}\d?$')
CENTIMETRES = re.compile(r'^\d{1,2}$')
AGREE = 0.02
TITLE_SCALE = re.compile(r'M\s*[=:]?\s*1\s*:\s*(\d{2,3})')

_engine = None


def engine():
    global _engine
    if _engine is None:
        from rapidocr import RapidOCR
        # Its models are in its package: nothing is fetched.
        _engine = RapidOCR(params={'Global.log_level': 'warning'})
    return _engine


def norm(text):
    return unicodedata.normalize('NFC', text).replace(' ', '').lower()


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (ca != cb))
    return row[-1]


def snap(text):
    """A room's name or floor, as the nearest word plans use, when it is near one."""
    best = min(ROOM_WORDS, key=lambda w: distance(norm(w), norm(text)))
    return best if distance(norm(best), norm(text)) <= max(1, len(best) // 5) else text


def clean(text):
    t = unicodedata.normalize('NFC', text.strip())
    t = re.sub(r'(?<=\d)\.(?=\d)', ',', t)
    t = re.sub(r'(?<=\d)\s*m\s*[2²]$', ' m', t)
    return re.sub(r'\s+', ' ', t)


def _pass(gray, turned):
    h = gray.shape[0]
    seen = cv2.rotate(gray, cv2.ROTATE_90_CLOCKWISE) if turned else gray
    result = engine()(cv2.cvtColor(seen, cv2.COLOR_GRAY2BGR))
    readings = []
    for box, text, score in zip(result.boxes if result.boxes is not None else [], result.txts or [], result.scores or []):
        b = np.array(box, float)
        if turned:  # a point (x, y) of the turned page is (y, h - 1 - x) of the page
            b = np.stack([b[:, 1], h - 1 - b[:, 0]], axis=1)
        readings.append({'text': clean(text), 'raw': text, 'box': b.round(1).tolist(), 'score': round(float(score), 3), 'upright': bool(turned)})
    return readings


def _overlap(a, b):
    ax, ay = np.array(a['box'])[:, 0], np.array(a['box'])[:, 1]
    bx, by = np.array(b['box'])[:, 0], np.array(b['box'])[:, 1]
    w = min(ax.max(), bx.max()) - max(ax.min(), bx.min())
    h = min(ay.max(), by.max()) - max(ay.min(), by.min())
    if w <= 0 or h <= 0:
        return 0.0
    return w * h / min((ax.max() - ax.min()) * (ay.max() - ay.min()), (bx.max() - bx.min()) * (by.max() - by.min()))


def read_page(gray):
    """Every reading of the page, from both passes: text that runs up the page
    from the turned one, the rest from the page as it is; where both read the
    same place, the surer one."""
    flat, turned = _pass(gray, False), _pass(gray, True)
    tall = lambda r: (np.ptp(np.array(r['box'])[:, 1]) > 1.3 * np.ptp(np.array(r['box'])[:, 0]))
    level = [r for r in flat if not tall(r)]
    # Only the two passes stand in for each other: a reading of one pass is
    # never dropped for another of the same, a slanting note over a label say.
    upright = [r for r in turned if tall(r) and not any(_overlap(r, f) > 0.5 and f['score'] >= r['score'] for f in level)]
    level = [f for f in level if not any(_overlap(f, r) > 0.5 and r['score'] > f['score'] for r in upright)]
    return level + upright


def centre(r):
    b = np.array(r['box'])
    return float(b[:, 0].mean()), float(b[:, 1].mean())


def size(r):
    b = np.array(r['box'])
    return float(np.ptp(b[:, 1] if not r['upright'] else b[:, 0]))


def rooms_from(readings):
    """The rooms' labels: a code, and under it its name, floor and area."""
    level = [r for r in readings if not r['upright']]
    codes = [r for r in level if CODE.fullmatch(r['text']) or FULL_CODE.fullmatch(r['text'].replace(' ', ''))]
    # A label's lines stand centred under its code: each line goes to the code
    # nearest above it, so a dimension figure beside a label takes none of it.
    owner = {}
    for u in level:
        if u in codes:
            continue
        ux, uy = centre(u)
        above = [(math.hypot(ux - centre(c)[0], (uy - centre(c)[1]) / 2), i) for i, c in enumerate(codes)
                 if 0 < uy - centre(c)[1] < 4.5 * max(4.0, size(c)) and abs(ux - centre(c)[0]) < 2.5 * max(4.0, size(c))]
        if above:
            owner.setdefault(min(above)[1], []).append(u)
    found = []
    flats = {}
    for i, r in enumerate(codes):
        full = FULL_CODE.fullmatch(r['text'].replace(' ', ''))
        x, y = centre(r)
        under = sorted(owner.get(i, []), key=lambda u: centre(u)[1])[:4]
        names = [u for u in under if re.match(r'[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű]{3}', u['text']) and not AREA.match(u['text'])]
        areas = [u for u in under if AREA.match(u['text'])]
        area = None
        if areas:
            m = AREA.match(areas[0]['text'])
            area = float(f'{m.group(1)}.{m.group(2)}')
        # A room's label names a room, or states an area: a note under a figure does neither.
        if not names or (snap(names[0]['text']) not in ROOM_WORDS and area is None):
            continue
        code = full.group(2) if full else r['text']
        if full:
            flats[full.group(1)] = flats.get(full.group(1), 0) + 1
        parts = [r] + names[:2] + areas[:1]
        found.append({'at': [round(x, 1), round(y, 1)], 'code': code, 'name': snap(names[0]['text']),
                      'finish': snap(names[1]['text']) if len(names) > 1 else '', 'area': area,
                      'score': round(min(p['score'] for p in parts), 3), 'terrace': code.startswith('E')})
    # One label a code: the surer.
    best = {}
    for room in found:
        if room['code'] not in best or room['score'] > best[room['code']]['score']:
            best[room['code']] = room
    flat = max(flats, key=flats.get) if flats else None
    return sorted(best.values(), key=lambda r: r['code']), flat


def scale_from_paper(readings, paper):
    """From the paper's size, a scanned PDF's page or the resolution a scanner
    wrote into its picture, and the title block's scale."""
    if not paper or paper.get('from') not in ('pdf', 'file'):
        return None
    for r in readings:
        m = TITLE_SCALE.search(r['text'].replace(' ', ''))
        if m:
            scale = int(m.group(1))
            if 10 <= scale <= 500:
                return {'mPerPx': round(25.4 / 72 / 1000 * scale / paper['pxPerPt'], 7), 'scale': scale,
                        'dpi': round(paper['pxPerPt'] * 72), 'text': r['raw']}
    return None


def scale_from_dimensions(readings):
    """From the dimension chains, without finding a line: a chain's figures
    stand centred on their stretches one after another, so two neighbours' centres
    are half their stretches apart, (a + b) / 2, and a wall's "10" between
    them, a stretch too short to hold its figure centred, adds its length. Every
    such pair along a row, or up a column for upright figures, gives a scale;
    anything else between two figures, a window's tag or a level, breaks the
    pair. The middle of those that agree with each other is the scale, and how
    many agree says how sure it is: a pair that is not neighbours in one chain
    falls out as disagreeing."""
    marks = []
    for r in readings:
        x, y = centre(r)
        if METRES.fullmatch(r['text']):
            kind, v = 'figure', float(r['text'].replace(',', '.'))
        elif CENTIMETRES.fullmatch(r['text']):
            kind, v = 'short', int(r['text']) / 100
        else:
            kind, v = 'other', 0.0
        marks.append({'kind': kind, 'v': v, 'x': x, 'y': y, 'h': max(4.0, size(r)), 'up': r['upright'], 'text': r['raw']})
    estimates = []
    for up in (False, True):
        group = [m for m in marks if m['up'] == up]
        along = (lambda m: m['y']) if up else (lambda m: m['x'])
        across = (lambda m: m['x']) if up else (lambda m: m['y'])
        for a in (m for m in group if m['kind'] == 'figure'):
            row = sorted((b for b in group if b is not a and abs(across(b) - across(a)) < 0.4 * a['h'] and along(b) > along(a)), key=along)
            between = 0.0
            for b in row:
                if b['kind'] == 'short':
                    between += b['v']
                    continue
                gap = along(b) - along(a)
                if b['kind'] == 'figure' and gap > 2 * a['h']:
                    estimates.append({'mPerPx': ((a['v'] + b['v']) / 2 + between) / gap, 'pair': f"{a['text']} | {b['text']}"})
                break
    if os.environ.get('OCR_DEBUG'):
        for e in estimates:
            print(f"  {e['pair']:<16} {e['mPerPx'] * 100:.4f} cm a pixel")
    if not estimates:
        return None
    values = np.array([e['mPerPx'] for e in estimates])
    # The value most others agree with: three to 2%, or two to half a percent,
    # which pairs that are not one chain's neighbours hardly ever do.
    for within, needed in ((AGREE, 3), (0.005, 2)):
        support = [int((np.abs(values - v) / v < within).sum()) for v in values]
        anchor = values[int(np.argmax(support))]
        agree = values[np.abs(values - anchor) / anchor < within]
        if len(agree) >= needed:
            return {'mPerPx': round(float(np.median(agree)), 7), 'used': len(estimates), 'agreeing': int(len(agree))}
    loose = max(int((np.abs(values - v) / v < AGREE).sum()) for v in values)
    return {'mPerPx': None, 'used': len(estimates), 'agreeing': loose}


def read(out):
    info = json.load(open(os.path.join(out, 'prepare.json'), encoding='utf-8'))
    gray = cv2.imread(os.path.join(out, 'scan.png'), cv2.IMREAD_GRAYSCALE)
    started = time.time()
    readings = read_page(gray)
    rooms, flat = rooms_from(readings)
    paper = scale_from_paper(readings, info.get('paper'))
    dims = scale_from_dimensions(readings)
    # The suggestion: both agreeing, or the one there is, said how sure it is.
    # When they disagree, the dimensions: they measure the drawing itself,
    # while the paper is only right for a print at 100%.
    suggested, how = None, None
    if paper and dims and dims['mPerPx']:
        if abs(paper['mPerPx'] - dims['mPerPx']) / paper['mPerPx'] < AGREE:
            suggested, how = paper['mPerPx'], 'agree'
        else:
            suggested, how = dims['mPerPx'], 'disagree'
    elif paper:
        suggested, how = paper['mPerPx'], 'paper'
    elif dims and dims['mPerPx']:
        suggested, how = dims['mPerPx'], 'dimensions'
    result = {
        'engine': 'local',
        'seconds': round(time.time() - started, 1),
        'readings': readings,
        'rooms': rooms,
        'flat': flat,
        'scale': {'paper': paper, 'dimensions': dims, 'mPerPx': suggested, 'how': how},
    }
    json.dump(result, open(os.path.join(out, 'reading.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f"read {len(readings)} texts in {result['seconds']} s: {len(rooms)} room labels"
          f"{f', flat {flat}' if flat else ''}; scale {how or 'not found'}"
          f"{f' ({suggested * 100:.3f} cm a pixel)' if suggested else ''}")
    return result


if __name__ == '__main__':
    r = read(sys.argv[1])
    print(json.dumps({k: v for k, v in r.items() if k != 'readings'}, ensure_ascii=False, indent=1)[:3000])
