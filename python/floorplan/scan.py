"""A scanned plan, or a photo of one, traced with a person's help: no lines or
text to read, only a picture.

  prepare_scan(pdf, page, out)        the page's picture, straightened
  detect_walls(out, m_per_px)          the walls as a mask, once the scale is known:
                                       dark bands at least a partition thick
  synthesize(out, marks, dest)         the page as the steps read one, drawn from
                                       the person's marks in Archicad's own way:
                                       the walls' outlines, each door's swing and
                                       leaf, each window's gap, glass line and tag,
                                       each room's label, each terrace's floor

The steps then derive the plan from it as from any sheet, at a stated 1:50:
the picture's pixels are laid out in points so that 1:50 gives their true
size. The marks, in the picture's pixels:

  {"mPerPx": 0.0062, "flat": "A01", "walls": "<file in out>",
   "doors": [{"hinge": [x, y], "jamb": [x, y], "side": 1}],     side: which way it opens
   "windows": [{"a": [x, y], "b": [x, y], "kind": "window" | "glazedDoor", "height": 150, "sill": 90}],
   "rooms": [{"at": [x, y], "code": "01", "name": "Nappali", "finish": "", "area": 18.5}],
   "terraces": [{"points": [[x, y], ...], "at": [x, y], "code": "E1", "name": "Erkély", "area": 16.9}],
   "fixtures": [{"a": [x, y], "b": [x, y], "type": "bathtub"}]}
"""
import json
import math
import os
import sys

import cv2
import numpy as np
import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

SCALE = 50
PT_TO_M = 25.4 / 72 / 1000 * SCALE
MAX_PX = 4000
FIXTURE_ROOM = {'sink': 'kitchen', 'cooktop': 'kitchen', 'counter': 'kitchen'}
FIXTURE_NAME = {'sink': 'Sink', 'cooktop': 'Cooktop', 'counter': 'Kitchen worktop', 'bathtub': 'Bathtub', 'vanity_sink': 'Washbasin',
                'toilet': 'WC', 'washing_machine': 'Washing machine', 'towel_radiator': 'Towel radiator'}


def picture_file(path, page_no):
    """A picture file's page, a TIFF's for one of several, in grey at its own
    pixels, turned upright as a camera's says it was held; and the resolution
    a scanner wrote into it, in dots an inch, when it wrote one a scanner would:
    a camera's or a screenshot's 72 or 96 says nothing of the paper."""
    from PIL import Image, ImageOps
    with Image.open(path) as im:
        if getattr(im, 'n_frames', 1) >= page_no:
            im.seek(page_no - 1)
        dpi = im.info.get('dpi')
        gray = np.array(ImageOps.exif_transpose(im).convert('L'))
    try:
        dpi = float(dpi[0]) if dpi and abs(float(dpi[0]) - float(dpi[1])) <= 1 and 150 <= float(dpi[0]) <= 2400 else None
    except (TypeError, ValueError, IndexError):
        dpi = None
    return gray, dpi


def page_picture(pdf, page_no):
    """The page as a greyscale picture: a picture file as it is, a PDF page's
    one big image at its own resolution, or the page rendered at 200 dpi. With
    it, how many of its pixels make a point of the paper, when the paper's size
    is known: a scanned PDF's page is the paper scanned, a scanner writes its
    resolution into a picture, while a photo says nothing of it."""
    doc = pymupdf.open(pdf)
    if not doc.is_pdf:
        gray, dpi = picture_file(pdf, page_no)
        return gray, ({'pxPerPt': dpi / 72, 'from': 'file'} if dpi else {'pxPerPt': 1.0, 'from': 'image'})
    page = doc[page_no - 1]
    best = None
    for info in page.get_images(full=True):
        xref = info[0]
        rects = page.get_image_rects(xref)
        covered = sum(r.width * r.height for r in rects) / max(1.0, page.rect.width * page.rect.height)
        if covered > 0.6 and (best is None or covered > best[0]):
            best = (covered, xref, rects)
    if best:
        raw = doc.extract_image(best[1])
        img = cv2.imdecode(np.frombuffer(raw['image'], np.uint8), cv2.IMREAD_GRAYSCALE)
        if img is not None:
            shown = max(best[2], key=lambda r: r.width * r.height)
            paper = {'pxPerPt': img.shape[1] / shown.width, 'from': 'pdf' if best[0] > 0.9 else 'image'}
            return img, paper
    pix = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY, alpha=False)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width).copy(), {'pxPerPt': 200 / 72, 'from': 'pdf'}


def skew_of(gray):
    """How far the drawing is turned off square, in degrees, from its long straight lines."""
    edges = cv2.Canny(gray, 60, 180)
    lines = cv2.HoughLinesP(edges, 1, np.pi / 720, threshold=120, minLineLength=max(60, gray.shape[1] // 25), maxLineGap=6)
    if lines is None:
        return 0.0
    angles = []
    for x1, y1, x2, y2 in np.asarray(lines).reshape(-1, 4):
        a = math.degrees(math.atan2(y2 - y1, x2 - x1))
        a = (a + 45) % 90 - 45  # off the nearest of horizontal and vertical
        if abs(a) < 8:
            angles.append(a)
    return float(np.median(angles)) if len(angles) >= 5 else 0.0


def prepare_scan(pdf, page_no, out):
    os.makedirs(out, exist_ok=True)
    gray, paper = page_picture(pdf, page_no)
    factor = min(1.0, MAX_PX / max(gray.shape))
    if factor < 1:
        gray = cv2.resize(gray, None, fx=factor, fy=factor, interpolation=cv2.INTER_AREA)
        paper['pxPerPt'] *= factor
    skew = skew_of(gray)
    if abs(skew) > 0.1:
        h, w = gray.shape
        turn = cv2.getRotationMatrix2D((w / 2, h / 2), skew, 1.0)
        gray = cv2.warpAffine(gray, turn, (w, h), flags=cv2.INTER_LINEAR, borderValue=255)
    cv2.imwrite(f'{out}/scan.png', gray)
    info = {'kind': 'scan', 'image': {'file': 'scan.png', 'width': int(gray.shape[1]), 'height': int(gray.shape[0])},
            'skew': round(skew, 2), 'pdf': os.path.abspath(pdf), 'pageNo': page_no,
            'paper': {'pxPerPt': round(paper['pxPerPt'], 5), 'from': paper['from']}}
    json.dump(info, open(f'{out}/prepare.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print(f"scan {gray.shape[1]} x {gray.shape[0]} px, straightened by {skew:+.2f}°")
    return info


def detect_walls(out, m_per_px):
    """The walls, two ways a plan draws them, as a mask a person then corrects:
    - a band of solid ink at least a partition thick, a concrete wall's fill,
      which survives thin lines and lettering being opened away;
    - two lines with paper between, a partition's outline or a hatched wall's:
      the narrow, long strips of paper between lines, 3 to 30 cm across, with
      the lines along them. A room's floor is wider than that, a letter's
      hole smaller; a window's frame lines across the wall come in too, as
      the wall it is in, which the window's own mark then opens."""
    gray = cv2.imread(f'{out}/scan.png', cv2.IMREAD_GRAYSCALE)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    _, ink = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    px = lambda metres: max(1, int(round(metres / m_per_px)))
    disc = lambda metres: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * px(metres / 2) + 1, 2 * px(metres / 2) + 1))
    solid = cv2.morphologyEx(ink, cv2.MORPH_OPEN, disc(0.06))

    paper = (ink == 0).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    distance = cv2.distanceTransform(paper, cv2.DIST_L2, 3)
    widest = np.zeros(n, np.float32)
    np.maximum.at(widest, labels.ravel(), distance.ravel())
    across = 2 * widest * m_per_px
    area = stats[:, cv2.CC_STAT_AREA] * m_per_px ** 2
    elongation = stats[:, cv2.CC_STAT_AREA] / np.maximum(1.0, (2 * widest) ** 2)
    strip = (across >= 0.03) & (across <= 0.30) & (area >= 0.01) & (elongation >= 3)
    strip[0] = False
    interiors = strip[labels].astype(np.uint8) * 255
    between = cv2.dilate(interiors, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    walls = cv2.bitwise_or(solid, cv2.bitwise_or(interiors, cv2.bitwise_and(between, ink)))
    walls = cv2.morphologyEx(walls, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))

    n, labels, stats, _ = cv2.connectedComponentsWithStats(walls, connectivity=8)
    keep = np.zeros_like(walls)
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        area_m2 = area * m_per_px ** 2
        if area_m2 >= 0.04 and max(w, h) * m_per_px >= 0.5:
            keep[labels == i] = 255
    cv2.imwrite(f'{out}/walls.png', keep)
    print(f"walls: {int((keep > 0).sum() * m_per_px ** 2 * 100) / 100} m² of wall found")
    return 'walls.png'


def path(kind, items, stroke=None, fill=None, width=0.0):
    pts = [p for item in items for p in (item[1:] if item[0] != 're' else [item[1][:2], item[1][2:]])]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return {'type': kind, 'fill': fill, 'stroke': stroke, 'width': width, 'opacity': None, 'dashes': None,
            'rect': [round(min(xs), 2), round(min(ys), 2), round(max(xs), 2), round(max(ys), 2)], 'items': items}


def polyline(points, closed=False):
    pts = [[round(p[0], 2), round(p[1], 2)] for p in points] + ([[round(points[0][0], 2), round(points[0][1], 2)]] if closed else [])
    return [['l', a, b] for a, b in zip(pts, pts[1:])]


def window_marks(windows, pt, m_per_unit, reach):
    """A glass line across each window marked, and the tag that sizes it, as a
    sheet's window schedule would: a WO code (DO for a glazed door) with its
    width, height and sill. In the marks' own units, `m_per_unit` metres each."""
    paths, texts = [], []
    for n, window in enumerate(windows, start=1):
        a, b = np.array(window['a'], float), np.array(window['b'], float)
        u = (b - a) / max(1e-9, np.linalg.norm(b - a))
        paths.append(path('s', polyline([pt(a - u * reach), pt(b + u * reach)]), '#000000', None, 0.283))
        glazed = window.get('kind') == 'glazedDoor'
        width_cm = int(round(np.linalg.norm(b - a) * m_per_unit * 100))
        height_cm = int(window.get('height') or (225 if glazed else 150))
        sill_cm = 0 if glazed else int(window.get('sill') if window.get('sill') is not None else 90)
        mid = pt((a + b) / 2)
        texts.append(sheetdump.span(f"{'DO' if glazed else 'WO'}-{8000 + n}", mid[0], mid[1], 3.0))
        texts.append(sheetdump.span(f'{width_cm} {height_cm}', mid[0], mid[1] + 4, 3.0))
        if not glazed:
            texts.append(sheetdump.span(f'pm: {sill_cm}', mid[0], mid[1] + 8, 3.0))
    return paths, texts


def door_marks(doors, pt, m_per_unit):
    """For each door marked, its leaf drawn open and its swing, a quarter circle
    from the leaf's tip to the far jamb; a doorway wider than one leaf takes two."""
    paths = []

    def door(hinge, jamb, side):
        width = np.linalg.norm(jamb - hinge)
        u = (jamb - hinge) / max(1e-9, width)
        tip = hinge + np.array([-u[1], u[0]]) * side * width
        paths.append(path('s', polyline([pt(hinge), pt(tip)]), '#000000', None, 0.283))
        k = 0.5523
        c1, c2 = tip + (jamb - hinge) * k, jamb + (tip - hinge) * k
        paths.append(path('s', [['c', pt(tip), pt(c1), pt(c2), pt(jamb)]], '#000000', None, 0.3))

    for d in doors:
        h, j = np.array(d['hinge'], float), np.array(d['jamb'], float)
        side = 1 if d.get('side', 1) >= 0 else -1
        if np.linalg.norm(j - h) * m_per_unit > 1.3:
            middle = (h + j) / 2
            door(h, middle, side)
            door(j, middle, -side)
        else:
            door(h, j, side)
    return paths


def synthesize(out, marks, dest):
    os.makedirs(dest, exist_ok=True)
    info = json.load(open(f'{out}/prepare.json', encoding='utf-8'))
    m_per_px = float(marks['mPerPx'])
    f = m_per_px / PT_TO_M  # points per pixel, at 1:50
    pt = lambda p: [p[0] * f, p[1] * f]
    flat = marks['flat']
    # The walls as the person left them: painted where its alpha is, as the
    # app's editor saves them, or white on black, as detect_walls does.
    raw = cv2.imread(os.path.join(out, marks.get('walls') or 'walls.png'), cv2.IMREAD_UNCHANGED)
    if raw is None:
        raise ValueError('The walls have not been found or painted yet.')
    channel = raw[:, :, 3] if raw.ndim == 3 and raw.shape[2] == 4 else (raw if raw.ndim == 2 else cv2.cvtColor(raw, cv2.COLOR_BGR2GRAY))
    walls = (channel > 127).astype(np.uint8) * 255
    if walls.shape != cv2.imread(f'{out}/scan.png', cv2.IMREAD_GRAYSCALE).shape:
        raise ValueError('The walls were painted on a picture of another size.')
    px = lambda metres: max(1, int(round(metres / m_per_px)))
    paths, texts, fixtures = [], [], []

    # Windows: a gap cut through the wall, a glass line across it, and a tag
    # that says its size, as the architect's schedule would.
    for window in marks.get('windows') or []:
        a, b = np.array(window['a'], float), np.array(window['b'], float)
        u = (b - a) / max(1e-9, np.linalg.norm(b - a))
        # The gap through the wall: square to it, from one end of the window
        # to the other and no further, so the walls beside it stay closed.
        n_ = np.array([-u[1], u[0]]) * px(0.35)
        cv2.fillConvexPoly(walls, np.array([a + n_, b + n_, b - n_, a - n_]).round().astype(np.int32), 0)
    marked_paths, marked_texts = window_marks(marks.get('windows') or [], pt, m_per_px, px(0.05))
    paths += marked_paths
    texts += marked_texts

    # The walls, as their cut outlines.
    found, _ = cv2.findContours(walls, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    for contour in found:
        if len(contour) < 3:
            continue
        simple = cv2.approxPolyDP(contour, 1.0, True)[:, 0, :]
        paths.append(path('s', polyline([pt(p) for p in simple], closed=True), '#000000', None, 0.425))

    # Doors: the leaf drawn open along one edge of its swing, and the swing.
    paths += door_marks(marks.get('doors') or [], pt, m_per_px)

    # Rooms: a label where each was clicked; terraces, a floor under theirs.
    for room in marks.get('rooms') or []:
        x, y = pt(room['at'])
        texts += sheetdump.label_spans(flat + room['code'], room.get('name'), room.get('finish'), room.get('area'), x, y, 6.0)
    for terrace in marks.get('terraces') or []:
        points = [pt(p) for p in terrace['points']]
        if len(points) >= 3:
            paths.append(path('f', polyline(points, closed=True), None, '#ffffff', 0))
            x, y = pt(terrace.get('at') or np.mean(np.array(terrace['points'], float), axis=0))
            texts += sheetdump.label_spans(flat + terrace.get('code', 'E1'), terrace.get('name') or 'Terrace', terrace.get('finish'), terrace.get('area'), x, y, 6.0)

    for fixture in marks.get('fixtures') or []:
        if fixture.get('type') in FIXTURE_NAME:
            fixtures.append({'a': pt(fixture['a']), 'b': pt(fixture['b']), 'type': fixture['type'], 'name': FIXTURE_NAME[fixture['type']],
                             'room': FIXTURE_ROOM.get(fixture['type'], 'bathroom')})

    json.dump(paths, open(f'{dest}/drawings.json', 'w'), separators=(',', ':'))
    json.dump(texts, open(f'{dest}/text.json', 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(fixtures, open(f'{dest}/fixtures.json', 'w', encoding='utf-8'), ensure_ascii=False)

    # The scan laid out at that size, for the stage pictures to draw over.
    gray = cv2.imread(f'{out}/scan.png', cv2.IMREAD_GRAYSCALE)
    doc = pymupdf.open()
    page = doc.new_page(width=gray.shape[1] * f, height=gray.shape[0] * f)
    page.insert_image(page.rect, filename=os.path.abspath(f'{out}/scan.png'))
    doc.save(f'{dest}/scan.pdf')
    json.dump({'pdf': os.path.abspath(f'{dest}/scan.pdf'), 'page': 0, 'scale': SCALE, 'prepared': 'traced from a scan',
               'sheet': marks.get('sheet') or os.path.splitext(os.path.basename(info['pdf']))[0]},
              open(f'{dest}/source.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print(f"traced: {len(found)} wall outlines, {len(marks.get('doors') or [])} doors, {len(marks.get('windows') or [])} windows, "
          f"{len(marks.get('rooms') or [])} rooms, {len(marks.get('terraces') or [])} terraces, {len(fixtures)} fittings")


def add_fixtures(run, flat):
    """The fittings marked on a scan, put into the plan built from it, each in the room it stands in."""
    path_ = f'{run}/fixtures.json'
    if not os.path.exists(path_):
        return 0
    marked = json.load(open(path_, encoding='utf-8'))
    if not marked:
        return 0
    from shapely.geometry import Point, Polygon
    import re
    derived = json.load(open(f'{run}/{flat}-derived.json', encoding='utf-8'))
    plan_file = f'{run}/{flat}-plan.json'
    plan = json.load(open(plan_file, encoding='utf-8'))
    cm = derived['cm_per_px']
    k = PT_TO_M * 100 / cm
    x0, y0 = derived['origin_pt']
    indoor = [r for r in derived['rooms'] if not re.search(r'E\d$', r['code'])]
    origin = np.array([p for r in indoor for p in r['polygon_px']], float).min(axis=0)
    to_m = lambda p: (((p[0] - x0) * k - origin[0]) * cm / 100, ((p[1] - y0) * k - origin[1]) * cm / 100)
    shapes = [(r, Polygon([(p['x'], p['y']) for p in r['polygon']])) for r in plan['rooms']]
    sheet = plan.get('source', {}).get('sheet', 'the scan')
    for n, fx in enumerate(marked):
        (ax, ay), (bx, by) = to_m(fx['a']), to_m(fx['b'])
        x, y, w, h = min(ax, bx), min(ay, by), abs(bx - ax), abs(by - ay)
        centre = Point(x + w / 2, y + h / 2)
        room = min(shapes, key=lambda rs: rs[1].distance(centre))[0]
        plan['appliances'].append({
            'id': f'fx_m{n:02d}', 'name': fx['name'], 'room': fx['room'], 'roomId': room['id'], 'type': fx['type'],
            'outlineColor': 'green' if fx['room'] == 'kitchen' else 'orange',
            'x': round(x, 3), 'y': round(y, 3), 'width': round(w, 3), 'height': round(h, 3), 'rotation': 0.0,
            'details': {'notes': f"{fx['name']}, marked by hand on {sheet}."},
        })
    json.dump(plan, open(plan_file, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return len(marked)
