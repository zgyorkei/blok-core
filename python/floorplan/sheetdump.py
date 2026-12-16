"""A sheet's page as the tool reads it: every text span with its position,
size and direction, and every vector path with its fill, stroke and width.

Shared by survey.py, which writes the floor plan sheet's dump, and revise.py,
which reads a revised sheet the same way.
"""
import json
import os
import re


def colour(c):
    return None if c is None else '#%02x%02x%02x' % tuple(round(v * 255) for v in c[:3])


def text_spans(page):
    spans = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            direction = line.get('dir', (1, 0))
            for span in line['spans']:
                text = span['text'].strip()
                if not text:
                    continue
                x0, y0, x1, y1 = span['bbox']
                spans.append({
                    'text': text,
                    'x': round((x0 + x1) / 2, 2),
                    'y': round((y0 + y1) / 2, 2),
                    'bbox': [round(v, 2) for v in span['bbox']],
                    'size': round(span['size'], 2),
                    'font': span['font'],
                    'color': span['color'],
                    'dir': [round(direction[0], 3), round(direction[1], 3)],
                })
    return spans


def _point(p, scale=1.0, dx=0.0, dy=0.0):
    """A point, or a rectangle by its corners, rounded to a hundredth of a point after it is scaled and shifted."""
    if hasattr(p, 'x'):
        return [round(p.x * scale + dx, 2), round(p.y * scale + dy, 2)]
    if hasattr(p, 'x0'):
        return [round(p.x0 * scale + dx, 2), round(p.y0 * scale + dy, 2), round(p.x1 * scale + dx, 2), round(p.y1 * scale + dy, 2)]
    return p


def paths_of(drawings, scale=1.0, dx=0.0, dy=0.0):
    """The page's vector paths, slimmed to what the steps read; scaled and shifted first where asked (keyplan.py)."""
    slim = []
    at = lambda p: _point(p, scale, dx, dy)
    for d in drawings:
        items = []
        for item in d['items']:
            if item[0] == 'qu':
                # A quadrilateral, as its four corners in order round it.
                q = item[1]
                items.append(['qu'] + [at(p) for p in (q.ul, q.ur, q.lr, q.ll)])
            else:
                items.append([item[0]] + [at(p) for p in item[1:]])
        r = d['rect']
        slim.append({
            'type': d['type'],
            'fill': colour(d.get('fill')),
            'stroke': colour(d.get('color')),
            'width': round((d.get('width') or 0) * scale, 3),
            'opacity': d.get('fill_opacity'),
            'dashes': d.get('dashes'),
            'rect': [round(r[0] * scale + dx, 2), round(r[1] * scale + dy, 2), round(r[2] * scale + dx, 2), round(r[3] * scale + dy, 2)],
            'items': items,
            # The layer (optional content group) it is drawn on, where the CAD export kept them.
            **({'layer': d['layer']} if d.get('layer') else {}),
        })
    return slim


def layers_of(doc):
    """A PDF's layers, as CAD exports keep them (optional content groups): each one's name and whether it is shown."""
    return [{'name': group.get('name') or '', 'on': bool(group.get('on'))} for group in (doc.get_ocgs() or {}).values()]


def polylines(path, steps=8):
    """A dumped path's pieces as point lists: curves flattened, rectangles and quads closed."""
    lines = []
    for item in path['items']:
        kind = item[0]
        if kind == 'l':
            lines.append([item[1], item[2]])
        elif kind == 'c':
            p0, p1, p2, p3 = item[1:5]
            pts = []
            for i in range(steps + 1):
                t = i / steps
                a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
                pts.append([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]])
            lines.append(pts)
        elif kind == 're':
            x0, y0, x1, y1 = item[1]
            lines.append([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]])
        elif kind == 'qu':
            lines.append(item[1:] + [item[1]])
    return lines


def span(text, x, y, size, colour=0):
    """A text span in the dump's own form, as if read off a sheet."""
    width = len(text) * size * 0.5
    return {'text': text, 'x': round(x, 2), 'y': round(y, 2), 'bbox': [round(x - width / 2, 2), round(y - size / 2, 2), round(x + width / 2, 2), round(y + size / 2, 2)],
            'size': size, 'font': 'Prepared', 'color': colour, 'dir': [1.0, 0.0]}


def label_spans(code, name, finish, area, x, y, size=6.0):
    """A room's label as derive.py reads one: its code, and under it its name,
    floor finish and area, in that order: the finish line is always there, so
    an area is never taken for one."""
    lines = [code, name or 'Room', finish or 'finish not given'] + ([f"{area:.2f}".replace('.', ',') + ' m'] if area else [])
    return [span(text, x, y + i * size * 1.2, size) for i, text in enumerate(lines)]


def sheet_scale(spans):
    """The drawing's scale from its title block, "M 1:50" or "M=1:50"; None when it gives none."""
    for s in spans:
        m = re.search(r'M\s*=?\s*1\s*:\s*(\d+)', s['text'])
        if m:
            return int(m.group(1))
    return None


def scale_for(out, spans, default=50):
    """The scale a run works at: the one its sheet was prepared with, if it
    was (a page prepared by hand, or a traced scan, says it in source.json),
    else its title block's, else `default`."""
    path = os.path.join(out, 'source.json')
    if os.path.exists(path):
        given = json.load(open(path, encoding='utf-8')).get('scale')
        if isinstance(given, (int, float)) and 1 <= given <= 1000:
            return given
    return sheet_scale(spans) or default
