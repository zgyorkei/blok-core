"""A made-up floor plan sheet: the drawing the library's own flat case is made from.

Every case an app keeps is made from a real drawing, which a public library cannot ship. This sheet is drawn here
instead: one flat, B204, with an entrance hall, two bedrooms, a bathroom, a kitchen open to the living room and a
balcony, on an A3 sheet at 1:50, in the conventions the floor plan steps read (derive.py, build_plan.py):

  - walls as their cut outlines (stroke 0.425), one outline for each kind of wall, each kind on its own CAD layer
    (named the UniFormat way, see LAYERS); the concrete wall is also filled grey;
  - a glass line (0.283) across each window and glazed door, with its tag (WO-, DO-), size and sill beside it;
  - each door's leaf drawn open (0.283) and its swing (0.3), with its tag (DI-, DIF-) where the schedule has one;
  - each room's label: its code, name, floor finish and area, one under the other; the balcony's floor a white fill;
  - the fittings in the kitchen and the bathroom as white fills, a basin's and a WC's bowl drawn in them;
  - level marks, the north arrow's letter and a title block that gives the scale.

Nothing on it is from a real building: the codes, the sheet number, the title and the sizes are made up. The room names
are Hungarian, as the sheets the steps were written for are; the font is MuPDF's own, which has their letters.

Usage: python -I sample_sheet.py [out.pdf]
The PDF goes to regress/work/ by default, which git ignores: the case keeps what was read off it, not the PDF.
The case (cases/sample-flat) was made from it with, in this folder (see README.md):
  python -I -X utf8 regress.py add-flat work/SMP-00-101_sample-flat.pdf 1 B204 sample-flat "A made-up flat ..."
"""
import os
import sys

import numpy as np
import pymupdf
from shapely.geometry import MultiPolygon, box
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'work', 'SMP-00-101_sample-flat.pdf')

SCALE = 50
PT_PER_M = 1000 / SCALE / 25.4 * 72      # a metre on site, in points on the sheet: 56.69 at 1:50
ORIGIN = np.array([150.0, 140.0])        # the page point the plan's (0, 0) sits at: the flat's inner north-west corner
FLAT = 'B204'                            # a made-up flat code
# MuPDF's own Droid Sans Fallback: it has the Hungarian letters (ő, ű) the PDF base 14 fonts lack.
FONT = pymupdf.Font('cjk')


def pt(p):
    """A plan point in metres (x to the east, y to the south), on the page."""
    return pymupdf.Point(*(ORIGIN + np.asarray(p, float) * PT_PER_M))


# ---- the flat, in metres ------------------------------------------------------
def wall(axis, at, start, end, thickness, gaps=()):
    """A straight wall as its pieces between openings: along x (at its y) or along y (at its x)."""
    cuts = [start] + [v for gap in sorted(gaps) for v in gap] + [end]
    pieces = []
    for a, b in zip(cuts[::2], cuts[1::2]):
        pieces.append(box(a, at - thickness / 2, b, at + thickness / 2) if axis == 'x'
                      else box(at - thickness / 2, a, at + thickness / 2, b))
    return pieces


EXTERIOR = (wall('x', -0.15, -0.3, 10.3, 0.3, [(4.0, 5.0)])                       # north, the entrance
            + wall('y', -0.15, -0.3, 7.3, 0.3, [(1.0, 2.4), (4.6, 5.8)])          # west, two windows
            + wall('y', 10.15, -0.3, 7.3, 0.3, [(0.8, 2.0), (4.0, 5.6)])          # east, two windows
            + wall('x', 7.15, -0.3, 10.3, 0.3, [(1.2, 2.2), (7.0, 8.6)]))         # south, the balcony doors
BEARING = wall('y', 5.6, 0.0, 7.0, 0.2, [(3.2, 4.1)])                             # concrete, the living room door
PARTITIONS = (wall('y', 3.45, 0.0, 7.0, 0.1, [(2.3, 3.2), (3.5, 4.3)])           # the hall's west side
              + wall('x', 3.35, 0.0, 3.4, 0.1)                                     # between the bedrooms
              + wall('x', 4.45, 3.5, 5.5, 0.1, [(3.9, 4.7)]))                      # the bathroom's north side

# (tag, a, b on the wall's middle line, outward, width and height in cm, sill in cm or None for a glazed door)
WINDOWS = [
    ('WO-8001', (-0.15, 1.0), (-0.15, 2.4), (-1, 0), 140, 150, 90),
    ('WO-8002', (-0.15, 4.6), (-0.15, 5.8), (-1, 0), 120, 150, 90),
    ('WO-8003', (10.15, 0.8), (10.15, 2.0), (1, 0), 120, 120, 105),
    ('WO-8004', (10.15, 4.0), (10.15, 5.6), (1, 0), 160, 150, 90),
    ('DO-8001', (1.2, 7.15), (2.2, 7.15), (0, 1), 100, 225, None),
    ('DO-8002', (7.0, 7.15), (8.6, 7.15), (0, 1), 160, 225, None),
]

# (hinge, far jamb, side the leaf opens to, tag, where the tag is, its lines under it)
DOORS = [
    ((4.0, -0.15), (5.0, -0.15), 1, 'DIF-01', (4.5, -0.8), ['100 210', 'EI30']),
    ((3.45, 2.3), (3.45, 3.2), 1, 'DI-01', (3.85, 2.75), ['90 210']),
    ((3.45, 4.3), (3.45, 3.5), -1, 'DI-02', (3.85, 3.9), ['80 210']),
    ((3.9, 4.45), (4.7, 4.45), 1, 'DI-02', (4.6, 4.05), ['80 210']),
    ((5.6, 3.2), (5.6, 4.1), -1, 'DI-01', (5.15, 3.65), ['90 210']),
]

# (code, name, floor finish, stated area, where the label is)
ROOMS = [
    ('01', 'Előszoba', 'járólap', 8.80, (4.5, 1.45)),
    ('02', 'Szoba', 'parketta', 11.22, (1.7, 1.4)),
    ('03', 'Szoba', 'parketta', 12.24, (1.7, 5.0)),
    ('04', 'Fürdőszoba', 'járólap', 5.00, (4.5, 5.45)),
    ('05', 'Konyha', 'járólap', 12.47, (7.8, 1.3)),
    ('06', 'Nappali', 'parketta', 17.63, (7.8, 4.6)),
    ('E1', 'Erkély', 'fagyálló burkolat', 14.10, (4.7, 7.75)),
]
BALCONY = [(0.3, 7.3), (5.0, 7.3), (9.7, 7.3), (9.7, 8.8), (0.3, 8.8)]   # a point on its long side keeps it a polygon

# (x0, y0, x1, y1, what is drawn in it)
FITTINGS = [
    (6.1, 0.0, 9.4, 0.6, 'worktop'),
    (3.8, 6.3, 5.5, 7.0, 'bath'),
    (5.05, 4.95, 5.5, 5.55, 'bowl'),       # a washbasin
    (4.9, 5.62, 5.5, 6.22, 'M'),           # a washing machine
    (3.5, 5.4, 3.85, 5.96, 'bowl'),        # a WC
    (3.5, 4.65, 3.59, 5.15, None),         # a towel radiator
]
LEVELS = [('+6,30', (8.9, 6.3)), ('+6,27', (8.6, 8.4))]

# The CAD layers, named the UniFormat way with Hungarian words, as the sheets the steps were written for are (see
# layers.py). Not the US National CAD Standard's names: flatcase.py takes three groups joined by hyphens, as in
# A-WALL-PRTN, for a drawing number, and the case would then not read as the drawing does.
LAYERS = {
    'exterior': 'B2010 | Külső falak',
    'bearing': 'B10 | Teherhordó falak',
    'partition': 'C1010 | Válaszfalak',
    'glazing': 'B2020 | Ablakok',
    'door': 'C1020 | Ajtók',
    'railing': 'B20 | Korlátok',
    'fitting': 'E10 | Berendezések',
    'label': 'Helyiség feliratok',
    'text': 'Feliratok',
    'title': 'Rajzfej',
}


# ---- drawing ------------------------------------------------------------------
def stroke(page, points, width, layer, closed=False):
    """One path of straight lines. A closed one repeats its first point rather than closing the path, and gets a point
    in the middle of its first side, so it is read back as lines, as a CAD export's are: four sides alone are read
    back as a quad, which the steps do not draw as a wall."""
    points = [tuple(p) for p in points]
    if closed:
        middle = tuple((np.asarray(points[0], float) + np.asarray(points[1], float)) / 2)
        points = [points[0], middle] + points[1:] + [points[0]]
    shape = page.new_shape()
    shape.draw_polyline([pt(p) for p in points])
    shape.finish(color=(0, 0, 0), width=width, closePath=False, oc=layer)
    shape.commit()


def fill(page, points, colour, layer):
    shape = page.new_shape()
    shape.draw_polyline([pt(p) for p in list(points) + [points[0]]])
    shape.finish(color=None, fill=colour, width=0, closePath=False, oc=layer)
    shape.commit()


def write(page, layer, text, at, size):
    """One line of text whose span, read back, has its middle at `at` (page points)."""
    x = at[0] - FONT.text_length(text, fontsize=size) / 2
    baseline = at[1] + (FONT.ascender + FONT.descender) / 2 * size
    writer = pymupdf.TextWriter(page.rect)
    writer.append((x, baseline), text, font=FONT, fontsize=size)
    writer.write_text(page, oc=layer)


def outlines(pieces):
    """The cut outline of a kind of wall: the pieces merged where they meet, each outline a ring of points."""
    merged = unary_union(pieces)
    polygons = merged.geoms if isinstance(merged, MultiPolygon) else [merged]
    rings = []
    for polygon in polygons:
        polygon = polygon.simplify(0.001)
        rings += [list(polygon.exterior.coords)[:-1]] + [list(ring.coords)[:-1] for ring in polygon.interiors]
    return rings


def draw_sheet():
    doc = pymupdf.open()
    width, height = pymupdf.paper_size('a3-l')
    page = doc.new_page(width=width, height=height)
    layer = {key: doc.add_ocg(name, on=True) for key, name in LAYERS.items()}

    # The balcony's floor and the fittings first: white fills, which the lines and text go over.
    fill(page, BALCONY, (1, 1, 1), layer['railing'])
    for x0, y0, x1, y1, inside in FITTINGS:
        corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        fill(page, corners, (1, 1, 1), layer['fitting'])
        stroke(page, corners, 0.18, layer['fitting'], closed=True)
        if inside in ('bowl', 'bath'):
            inset = 0.06 if inside == 'bowl' else 0.1
            shape = page.new_shape()
            shape.draw_oval(pymupdf.Rect(pt((x0 + inset, y0 + inset)), pt((x1 - inset, y1 - inset))))
            shape.finish(color=(0, 0, 0), width=0.18, oc=layer['fitting'])
            shape.commit()
        elif inside == 'M':
            write(page, layer['fitting'], 'M', pt(((x0 + x1) / 2, (y0 + y1) / 2)), 6.0)
        elif inside == 'worktop':
            stroke(page, [(6.6, 0.1), (7.3, 0.1), (7.3, 0.5), (6.6, 0.5)], 0.18, layer['fitting'], closed=True)
            for cx, cy in ((8.55, 0.18), (8.85, 0.18), (8.55, 0.42), (8.85, 0.42)):
                shape = page.new_shape()
                shape.draw_circle(pt((cx, cy)), 0.08 * PT_PER_M)
                shape.finish(color=(0, 0, 0), width=0.18, oc=layer['fitting'])
                shape.commit()

    # The concrete wall's fill, then every wall's cut outline.
    for ring in outlines(BEARING):
        fill(page, ring, (2 / 3, 2 / 3, 2 / 3), layer['bearing'])
    for pieces, key in ((EXTERIOR, 'exterior'), (BEARING, 'bearing'), (PARTITIONS, 'partition')):
        for ring in outlines(pieces):
            stroke(page, ring, 0.425, layer[key], closed=True)

    # The balcony's edge, a railing: thin lines, not a cut wall.
    edge = [(0.3, 7.3), (0.3, 8.8), (9.7, 8.8), (9.7, 7.3)]
    stroke(page, edge, 0.35, layer['railing'])
    stroke(page, [(0.36, 7.3), (0.36, 8.74), (9.64, 8.74), (9.64, 7.3)], 0.18, layer['railing'])

    # Windows and glazed doors: a glass line along the wall's middle, 5 cm into the jambs, and the tag outside.
    for tag, a, b, outward, w, h, sill in WINDOWS:
        a, b, outward = np.array(a, float), np.array(b, float), np.array(outward, float)
        u = (b - a) / np.linalg.norm(b - a)
        stroke(page, [a - u * 0.05, b + u * 0.05], 0.283, layer['glazing'])
        at = pt((a + b) / 2 + outward * (0.75 if sill is not None else 0.6))
        write(page, layer['text'], tag, at, 3.0)
        write(page, layer['text'], f'{w} {h}', (at.x, at.y + 4), 3.0)
        if sill is not None:
            write(page, layer['text'], f'pm: {sill}', (at.x, at.y + 8), 3.0)

    # Doors: the leaf open, square to the doorway, and its swing, a quarter circle from its tip to the far jamb.
    for hinge, jamb, side, tag, tag_at, lines in DOORS:
        hinge, jamb = np.array(hinge, float), np.array(jamb, float)
        u = (jamb - hinge) / np.linalg.norm(jamb - hinge)
        tip = hinge + np.array([-u[1], u[0]]) * side * np.linalg.norm(jamb - hinge)
        stroke(page, [hinge, tip], 0.283, layer['door'])
        k = 0.5523
        shape = page.new_shape()
        shape.draw_bezier(pt(tip), pt(tip + (jamb - hinge) * k), pt(jamb + (tip - hinge) * k), pt(jamb))
        shape.finish(color=(0, 0, 0), width=0.3, closePath=False, oc=layer['door'])
        shape.commit()
        at = pt(tag_at)
        write(page, layer['text'], tag, at, 3.0)
        for i, line in enumerate(lines, start=1):
            write(page, layer['text'], line, (at.x, at.y + 4 * i), 3.0)

    # Room labels: the code, and under it the name, the floor finish and the area.
    for code, name, finish, area, at in ROOMS:
        x, y = pt(at)
        for i, text in enumerate([FLAT + code, name, finish, f'{area:.2f}'.replace('.', ',') + ' m²']):
            write(page, layer['label'], text, (x, y + i * 7.2), 6.0)
    for text, at in LEVELS:
        write(page, layer['text'], text, pt(at), 5.0)

    # The north arrow: an arrow up the sheet and its letter, É for észak.
    shape = page.new_shape()
    shape.draw_polyline([(1060, 230), (1060, 150)])
    shape.draw_polyline([(1052, 165), (1060, 150), (1068, 165)])
    shape.finish(color=(0, 0, 0), width=0.5, closePath=False, oc=layer['text'])
    shape.commit()
    write(page, layer['text'], 'É', (1060, 130), 24.0)

    # The title block, and the sheet's border.
    shape = page.new_shape()
    shape.draw_rect(pymupdf.Rect(20, 20, width - 20, height - 20))
    shape.finish(color=(0, 0, 0), width=1.0, oc=layer['title'])
    shape.draw_rect(pymupdf.Rect(820, 690, width - 40, height - 32))
    shape.finish(color=(0, 0, 0), width=0.5, oc=layer['title'])
    shape.commit()
    for text, y, size in (('SAMPLE SHEET', 706, 10.0),
                          (f'Flat {FLAT}: two bedrooms, a kitchen open to the living room, a balcony', 726, 6.0),
                          ('Floor plan  M=1:50', 742, 6.0),
                          ('Sheet SMP-00-101', 758, 6.0),
                          ('Made up for the floor plan tests: not a real building,', 776, 5.0),
                          ('every code, number and name on it is made up.', 786, 5.0)):
        write(page, layer['title'], text, ((820 + width - 40) / 2, y), size)

    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    doc.save(OUT, garbage=3, deflate=True)
    print('written', OUT)


if __name__ == '__main__':
    draw_sheet()
