"""Placing one sheet on another printed from the same model: they share most
of their walls exactly, only somewhere else on the page.

Every pair of long straight lines of the same length and direction, one on
each sheet, proposes the shift between them; the walls they share agree on
one, to a tenth of a point. Used by services.py for the trade sheets and by
revise.py for a revised architectural sheet.
"""
import collections
import math

MIN_LINE_PT = 25
MIN_AGREEING = 20


def axis_lines(paths, box=None):
    """The long horizontal and vertical strokes: (direction, length, x, y)."""
    found = []
    for p in paths:
        if p['type'] != 's':
            continue
        for item in p['items']:
            if item[0] != 'l':
                continue
            (ax, ay), (bx, by) = item[1], item[2]
            if box and not (box[0] <= ax <= box[2] and box[1] <= ay <= box[3]):
                continue
            length = math.hypot(bx - ax, by - ay)
            if length < MIN_LINE_PT:
                continue
            if abs(ay - by) < 0.05:
                found.append(('h', round(length, 1), min(ax, bx), ay))
            elif abs(ax - bx) < 0.05:
                found.append(('v', round(length, 1), ax, min(ay, by)))
    return found


class PlacementError(Exception):
    pass


def place(target_paths, box, sheet_paths, what='the sheets'):
    """The shift (dx, dy) in pt that lays `sheet_paths` on `target_paths`,
    looking only at the target's lines within `box`. Returns a dict with the
    shift, the votes and the index of the target's lines, for pictures."""
    index = collections.defaultdict(list)
    for kind, length, x, y in axis_lines(target_paths, box):
        index[(kind, length)].append((x, y))
    votes = collections.Counter()
    for kind, length, x, y in axis_lines(sheet_paths):
        for px_, py_ in index.get((kind, length), []):
            votes[(round(px_ - x, 1), round(py_ - y, 1))] += 1
    if not votes:
        raise PlacementError(f'{what} share no lines with the floor plan sheet')
    (peak, _), = votes.most_common(1)
    near = [(k, v) for k, v in votes.items() if abs(k[0] - peak[0]) <= 0.15 and abs(k[1] - peak[1]) <= 0.15]
    dx = sum(k[0] * v for k, v in near) / sum(v for _, v in near)
    dy = sum(k[1] * v for k, v in near) / sum(v for _, v in near)
    agreeing = sum(v for _, v in near)
    return {'dx': dx, 'dy': dy, 'agreeing': agreeing, 'votes': sum(votes.values()), 'index': index}
