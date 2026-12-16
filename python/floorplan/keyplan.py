"""A sheet's layers from its key plan, where only the key plan kept them.

A CAD export can keep its layers on one part of a sheet and not another: on
one zone's sheet of a real set every layered path is in the small key plan at its foot
(the whole floor at 1:500), while the 1:50 floor plan has none. The key plan is
the same drawing printed smaller, so its layered paths, scaled up and shifted
onto the floor plan, say what each of the floor plan's walls, columns and
railings is.

The scale and the shift are fitted to labels both carry, once each: the flats'
numbers (A101...A108) say where the same door is in each. A fit is taken only
from three labels or more that agree, within about a point on the floor plan,
and the scale must be the same both ways: no rotation, no mirroring. The
paths come back in the floor plan's points, ready for build_plan.py.
"""
import itertools
import re

import sheetdump

# The key plan is the layered paths' extent, if they all lie within this share of the page.
INSET_SHARE = 0.12
# A label to align by: a code or a word of three characters or more, letters and digits.
LABEL = re.compile(r'^[A-Za-zÀ-ž]{0,4}[-_]?\d{2,5}[A-Za-z]?$')
# How far the labels may stray from the fit, in floor-plan points: a little over a point.
TOLERANCE = 1.6


def inset_box(drawings, page_rect):
    """The extent of the layered paths, where they are all in a small part of the page and the rest has none: (x0, y0, x1, y1), else None."""
    layered = [d['rect'] for d in drawings if d.get('layer')]
    if not layered:
        return None
    x0, y0 = min(r[0] for r in layered), min(r[1] for r in layered)
    x1, y1 = max(r[2] for r in layered), max(r[3] for r in layered)
    page = (page_rect[2] - page_rect[0]) * (page_rect[3] - page_rect[1])
    if (x1 - x0) * (y1 - y0) > INSET_SHARE * page:
        return None
    # And a drawing of its own elsewhere, unlayered: the floor plan. A key plan of a whole floor can be the denser of the two.
    outside = sum(1 for d in drawings if not d.get('layer') and (d['rect'][2] < x0 or d['rect'][0] > x1 or d['rect'][3] < y0 or d['rect'][1] > y1))
    return (x0, y0, x1, y1) if outside >= 500 else None


def anchors(spans, box):
    """Labels in the key plan and the one place each is on the rest of the sheet: [(text, (x, y) in the key plan, (x, y) outside)]."""
    x0, y0, x1, y1 = box
    inside = [s for s in spans if x0 <= s['x'] <= x1 and y0 <= s['y'] <= y1 and LABEL.match(s['text'])]
    elsewhere = {}
    for s in spans:
        if not (x0 <= s['x'] <= x1 and y0 <= s['y'] <= y1):
            elsewhere.setdefault(s['text'], []).append(s)
    pairs = []
    once = {}
    for s in inside:
        once.setdefault(s['text'], []).append(s)
    for text, found in once.items():
        twins = elsewhere.get(text, [])
        if len(found) == 1 and len(twins) == 1:
            pairs.append((text, (found[0]['x'], found[0]['y']), (twins[0]['x'], twins[0]['y'])))
    return pairs


def fit(pairs):
    """The scale and shift taking key-plan points onto the floor plan, from the labels that agree: (scale, dx, dy, used, worst) or None."""
    best = None
    for (ta, ka, ma), (tb, kb, mb) in itertools.combinations(pairs, 2):
        dk = (kb[0] - ka[0], kb[1] - ka[1])
        dm = (mb[0] - ma[0], mb[1] - ma[1])
        if abs(dk[0]) + abs(dk[1]) < 5:
            continue
        # The same scale along both axes: a plain enlargement.
        sx = dm[0] / dk[0] if abs(dk[0]) > 5 else None
        sy = dm[1] / dk[1] if abs(dk[1]) > 5 else None
        scales = [s for s in (sx, sy) if s]
        if not scales or min(scales) <= 0 or (len(scales) == 2 and abs(sx - sy) / max(sx, sy) > 0.02):
            continue
        scale = sum(scales) / len(scales)
        dx, dy = ma[0] - scale * ka[0], ma[1] - scale * ka[1]
        agree = [p for p in pairs if abs(scale * p[1][0] + dx - p[2][0]) <= TOLERANCE and abs(scale * p[1][1] + dy - p[2][1]) <= TOLERANCE]
        if best is None or len(agree) > len(best[3]):
            best = (scale, dx, dy, agree)
    if not best or len(best[3]) < 3:
        return None
    # Refined on all that agree: the scale from their spread, the shift from their mean.
    agree = best[3]
    kx = sum(p[1][0] for p in agree) / len(agree)
    ky = sum(p[1][1] for p in agree) / len(agree)
    mx = sum(p[2][0] for p in agree) / len(agree)
    my = sum(p[2][1] for p in agree) / len(agree)
    num = sum((p[1][0] - kx) * (p[2][0] - mx) + (p[1][1] - ky) * (p[2][1] - my) for p in agree)
    den = sum((p[1][0] - kx) ** 2 + (p[1][1] - ky) ** 2 for p in agree)
    scale = num / den
    dx, dy = mx - scale * kx, my - scale * ky
    worst = max(max(abs(scale * p[1][0] + dx - p[2][0]), abs(scale * p[1][1] + dy - p[2][1])) for p in agree)
    return scale, dx, dy, [p[0] for p in agree], worst


def write_layers(out, doc, raw, slim, spans, page_rect, log=print):
    """A page's layers, as survey.py and prepare.py both keep them: what each is and how many of its paths it holds
    (layers.json), and where only a key plan kept them, its paths put on the floor plan (keyplan.json, source.json's
    keyPlan). Nothing written for a page with no layers."""
    import collections
    import json

    import layers

    on_layer = collections.Counter(d.get('layer') for d in raw if d.get('layer'))
    read = [{**layer, 'paths': on_layer.get(layer['name'], 0), **layers.classify(layer['name'])} for layer in sheetdump.layers_of(doc)]
    json.dump(read, open(f'{out}/layers.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if not read:
        return
    log(f'\nlayers {len(read)}, {sum(on_layer.values())} of {len(raw)} paths on one')
    for layer in sorted(read, key=lambda entry: -entry['paths'])[:30]:
        log(f"  {layer['paths']:7d}  {layer['role'] or '?':18s} {layer['name']}")
    paths, info = from_key_plan(slim, raw, spans, page_rect)
    if not info:
        return
    source_path = f'{out}/source.json'
    source = json.load(open(source_path, encoding='utf-8')) if __import__('os').path.exists(source_path) else {}
    source['keyPlan'] = info
    json.dump(source, open(source_path, 'w', encoding='utf-8'), ensure_ascii=False)
    if info['aligned']:
        json.dump(paths, open(f'{out}/keyplan.json', 'w'), separators=(',', ':'))
        log(f"\nkey plan: only it has layers; {len(paths)} of its paths put on the floor plan at {info['scale']:.4f}x, "
            f"aligned by {', '.join(info['labels'])} to within {info['worstPt']} pt")
    else:
        log('\nkey plan: only it has layers, but no three labels it shares with the floor plan agree on where it lies')


def from_key_plan(drawings, raw, spans, page_rect):
    """The key plan's layered paths on the floor plan, and how they were put there: (paths, info), or ([], None) when the sheet has no such key plan.

    `drawings` are the slim paths (sheetdump.paths_of), `raw` PyMuPDF's own, in the same order, for full precision."""
    box = inset_box(drawings, page_rect)
    if not box:
        return [], None
    found = fit(anchors(spans, box))
    if not found:
        return [], {'box': [round(v, 2) for v in box], 'aligned': False}
    scale, dx, dy, labels, worst = found
    layered = [d for d in raw if d.get('layer')]
    paths = sheetdump.paths_of(layered, scale, dx, dy)
    for path in paths:
        path['fromKeyPlan'] = True
    return paths, {'box': [round(v, 2) for v in box], 'aligned': True, 'scale': round(scale, 5), 'dx': round(dx, 3), 'dy': round(dy, 3),
                   'labels': labels, 'worstPt': round(worst, 2)}
