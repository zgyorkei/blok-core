"""What differs between two readings of the same drawing: as src/diagnostics/corrections.ts compares a plan as read
with the plan as corrected, here a regression case's accepted reading with the reading the code makes of it now.

Lists of items with ids (rooms, walls, openings, appliances, features) are compared item by item; points by how far
they moved, lists of points by their furthest; numbers closer than half a millimetre (or a part in a million) are the
same. Nothing is said of what changes with every run: when it was read, how long it took, which code read it, and the
pictures of its stages.
"""
import json
import math

CLOSE = 0.0005
# What changes with every run, not with what was read.
IGNORED = {'derivedAt', 'stages', 'stagesDir', 'seconds', 'tool', 'result', 'file', 'converted', 'imageFile'}
MOST = 40


def _point(v):
    if isinstance(v, dict) and set(v) >= {'x', 'y'} and isinstance(v['x'], (int, float)) and isinstance(v['y'], (int, float)) and len(v) == 2:
        return v['x'], v['y']
    if isinstance(v, list) and len(v) == 2 and all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in v):
        return v[0], v[1]
    return None


def _collection(v):
    return isinstance(v, list) and v and all(isinstance(i, dict) and isinstance(i.get('id'), str) for i in v)


def _same_number(a, b):
    return abs(a - b) <= max(CLOSE, 1e-6 * max(abs(a), abs(b)))


def diff(before, after, path='', out=None):
    """Every difference, as (path, what): a field's two values, an item added or removed, or how far a point moved."""
    out = [] if out is None else out
    if before == after:
        return out
    if isinstance(before, (int, float)) and isinstance(after, (int, float)) and not isinstance(before, bool) and not isinstance(after, bool):
        if not _same_number(before, after):
            out.append((path, f'{before} → {after}'))
        return out
    a, b = _point(before), _point(after)
    if a and b:
        moved = math.dist(a, b)
        if moved > CLOSE:
            out.append((path, f'moved {moved:.4f}'))
        return out
    if _collection(before) or _collection(after):
        was = {i['id']: i for i in (before if isinstance(before, list) else [])}
        now = {i['id']: i for i in (after if isinstance(after, list) else [])}
        for key in now.keys() - was.keys():
            out.append((f'{path}[{key}]', 'added'))
        for key in was.keys() - now.keys():
            out.append((f'{path}[{key}]', 'removed'))
        for key in was.keys() & now.keys():
            diff(was[key], now[key], f'{path}[{key}]', out)
        return out
    if isinstance(before, list) and isinstance(after, list):
        points = [_point(p) for p in before], [_point(p) for p in after]
        if before and after and all(points[0]) and all(points[1]):
            if len(before) != len(after):
                out.append((path, f'{len(before)} points → {len(after)}'))
            else:
                moved = max(math.dist(p, q) for p, q in zip(*points))
                if moved > CLOSE:
                    out.append((path, f'moved {moved:.4f}'))
            return out
        if len(before) != len(after):
            out.append((path, f'{len(before)} items → {len(after)}'))
            return out
        for i, (p, q) in enumerate(zip(before, after)):
            diff(p, q, f'{path}[{i}]', out)
        return out
    if isinstance(before, dict) and isinstance(after, dict):
        for key in sorted(set(before) | set(after)):
            if key in IGNORED:
                continue
            diff(before.get(key), after.get(key), f'{path}.{key}' if path else key, out)
        return out
    show = lambda v: json.dumps(v, ensure_ascii=False)[:120]
    out.append((path, f'{show(before)} → {show(after)}'))
    return out


def summary(differences, most=MOST):
    """The differences in a few lines: how many, and the first of them."""
    if not differences:
        return ['the same']
    lines = [f'{len(differences)} difference(s)']
    lines += [f'  {path}: {what}' for path, what in differences[:most]]
    if len(differences) > most:
        lines.append(f'  … and {len(differences) - most} more')
    return lines
