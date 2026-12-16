"""What each page of some PDFs is, for choosing what to derive from them:
its title, scale and date, whether it can be read at all, which flats are
labelled on it, and a small picture of it.

Usage: python -I -X utf8 inspect_documents.py <a.pdf> [<b.pdf> ...]
Prints one JSON object per document.
"""
import base64
import collections
import json
import os
import re
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheetdump  # noqa: E402

THUMB_PX = 360
CODE = re.compile(r'([A-Z]\d{3})(\d\d|E\d)')
SHORT_CODE = re.compile(r'\d\d|E\d')
AREA = re.compile(r'^\d+,\d+ m')
NAME = re.compile(r'[A-ZÁÉÍÓÖŐÚÜŰ]')
DATE = re.compile(r'(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?')
TRADE_WORDS = [
    ('electrical', re.compile(r'(?i)\b(elektromos|erősáram|gyengeáram|villamos|electrical)\b')),
    ('mechanical', re.compile(r'(?i)\b(gépész|gépészeti|épületgépész|víz|fűtés|szellőz|mechanical|plumbing|hvac)\w*')),
    ('architectural', re.compile(r'(?i)\b(építész|alaprajz|architectural|floor plan)\w*')),
]
PAPER = [('A0', 841 * 1189), ('A1', 594 * 841), ('A2', 420 * 594), ('A3', 297 * 420), ('A4', 210 * 297)]


def paper(width_pt, height_pt):
    area = (width_pt * 25.4 / 72) * (height_pt * 25.4 / 72)
    name, size = min(PAPER, key=lambda p: abs(p[1] - area))
    return name if abs(size - area) / size < 0.12 else None


def below(spans, s, dy=32):
    """The label lines under a code: close below it, in its type size."""
    return sorted((t for t in spans if abs(t['x'] - s['x']) < 18 and 0 < t['y'] - s['y'] < dy and abs(t['size'] - s['size']) < 0.3),
                  key=lambda t: t['y'])


def page_info(page):
    spans = sheetdump.text_spans(page)
    # The flats: room codes with a name and an area under them.
    flats = collections.Counter()
    for s in spans:
        m = CODE.fullmatch(s['text'])
        if m and any(AREA.match(t['text']) for t in below(spans, s)):
            flats[m.group(1)] += 1
    # Room codes written short, "03" over its name, as a sheet of one flat has them.
    short = sum(1 for s in spans if SHORT_CODE.fullmatch(s['text']) and any(NAME.match(t['text']) for t in below(spans, s, 14)))
    title = next((s['text'] for s in spans if re.search(r'(?i)\bterv\b', s['text']) and len(s['text']) < 60), None)
    # What the sheet is, by its title: a whole sheet's text names every trade
    # somewhere in its notes. Untitled, a sheet with room labels is architectural.
    kinds = [kind for kind, pattern in TRADE_WORDS if pattern.search(title or '')]
    if not kinds and (flats or short):
        kinds = ['architectural']
    date = next((DATE.search(s['text']) for s in spans if DATE.fullmatch(s['text'].strip())), None)
    # Whether its walls are drawn in the pens the tool reads them by: black
    # cut outlines 0.425 and 0.709 pt wide, as Archicad exports them. A sheet
    # printed through another program draws them in other weights, and is
    # prepared by hand first. The fast reader is enough to tell.
    drawn = page.get_cdrawings()
    black = lambda d: d.get('type') in ('s', 'fs') and tuple(round(c, 2) for c in (d.get('color') or ())) == (0.0, 0.0, 0.0)
    known = sum(1 for d in drawn if black(d) and any(abs((d.get('width') or 0) - w) < 0.01 for w in (0.425, 0.709)))
    zoom = THUMB_PX / max(page.rect.width, page.rect.height)
    thumb = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    return {
        'width': round(page.rect.width, 1),
        'height': round(page.rect.height, 1),
        'paper': paper(page.rect.width, page.rect.height),
        'rotation': page.rotation,
        'textSpans': len(spans),
        'paths': len(drawn),
        'knownStyles': known >= 20,
        'images': len(page.get_images()),
        'title': title,
        'kinds': kinds,
        'scale': sheetdump.sheet_scale(spans),
        'date': '-'.join((date.group(1), date.group(2).zfill(2), date.group(3).zfill(2))) if date else None,
        'flats': [{'code': code, 'rooms': n} for code, n in sorted(flats.items()) if n >= 2],
        'shortCodes': short,
        'thumbnail': 'data:image/png;base64,' + base64.b64encode(thumb.tobytes('png')).decode('ascii'),
    }


def inspect(pdf):
    try:
        doc = pymupdf.open(pdf)
    except Exception as error:  # noqa: BLE001 - any reason it will not open is the answer
        return {'pdf': pdf, 'error': f'It cannot be opened as a PDF: {error}'}
    if doc.needs_pass:
        return {'pdf': pdf, 'error': 'It is protected by a password.'}
    return {'pdf': pdf, 'pageCount': len(doc), 'pages': [dict(page_info(page), index=i + 1) for i, page in enumerate(doc)]}


if __name__ == '__main__':
    for path in sys.argv[1:]:
        print(json.dumps(inspect(path), ensure_ascii=True))
