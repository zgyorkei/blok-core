"""Pictures of the derivation's stages, and what each shows and how its data
was derived: kept with the plan, as `source.stages`, so the app can show how
the plan was produced.

Each step of the tool adds the stages it is responsible for; a stage is one
picture, a title, two explanations and a few figures. The pictures are at
1 cm a pixel, over the drawing itself, and are named after their contents so
running the tool again on the same drawing makes the same names.
"""
import hashlib
import json
import os
import unicodedata

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

PX_PER_M = 100  # 1 cm a pixel
FONT_FILES = ['segoeui.ttf', 'arial.ttf', 'DejaVuSans.ttf']
BOLD_FILES = ['segoeuib.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf']


def font(size, bold=False):
    for name in BOLD_FILES if bold else FONT_FILES:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


class Frame:
    """The picture's frame: a rectangle of the sheet, in pt, at 1 cm a pixel."""

    def __init__(self, x0, y0, x1, y1, pt_to_m):
        self.x0, self.y0 = x0, y0
        self.k = pt_to_m * PX_PER_M  # px per pt
        self.width = int((x1 - x0) * self.k) + 1
        self.height = int((y1 - y0) * self.k) + 1
        self.rect = (x0, y0, x1, y1)

    def pt(self, p):
        return int(round((p[0] - self.x0) * self.k)), int(round((p[1] - self.y0) * self.k))

    def to_json(self):
        return {'rect_pt': list(self.rect), 'px_per_pt': self.k}


_rendered = {}


def drawing(pdf, page, frame, fade=0.0):
    """The sheet itself in the frame, faded towards white by `fade`. Rendered
    once per frame and run: a large sheet takes seconds to render."""
    key = (pdf, page, tuple(frame.rect), frame.k)
    if key not in _rendered and not (pdf and os.path.exists(pdf)):
        # No sheet to draw over: a regression case keeps what was read off it, not the sheet. Plain paper.
        _rendered[key] = np.full((frame.height, frame.width, 3), 255, np.uint8)
    if key not in _rendered:
        import pymupdf
        doc = pymupdf.open(pdf)
        pix = doc[page].get_pixmap(matrix=pymupdf.Matrix(frame.k, frame.k), clip=pymupdf.Rect(*frame.rect), alpha=False)
        img = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3].copy()
        _rendered[key] = cv2.resize(img, (frame.width, frame.height)) if img.shape[:2] != (frame.height, frame.width) else img
    img = _rendered[key].copy()
    if fade:
        img = (255 - (255 - img.astype(np.float32)) * (1 - fade)).astype(np.uint8)
    return img  # RGB


def raster_in_frame(raster, origin_pt, px_per_pt, frame):
    """A mask drawn at the tool's own raster, as a mask of the frame's pixels."""
    scale = px_per_pt / frame.k
    fx0, fy0 = int(round((frame.x0 - origin_pt[0]) * px_per_pt)), int(round((frame.y0 - origin_pt[1]) * px_per_pt))
    w, h = int(round(frame.width * scale)), int(round(frame.height * scale))
    canvas = np.zeros((h, w), np.uint8)
    ys, xs = slice(max(fy0, 0), min(fy0 + h, raster.shape[0])), slice(max(fx0, 0), min(fx0 + w, raster.shape[1]))
    canvas[ys.start - fy0:ys.stop - fy0, xs.start - fx0:xs.stop - fx0] = (raster[ys, xs] > 0).astype(np.uint8) * 255
    return cv2.resize(canvas, (frame.width, frame.height), interpolation=cv2.INTER_AREA) > 0


def dashed(img, points, colour, thickness=2, dash=10, gap=7, closed=False):
    """A dashed polyline."""
    pts = [np.array(p, float) for p in points] + ([np.array(points[0], float)] if closed else [])
    for a, b in zip(pts, pts[1:]):
        length = float(np.linalg.norm(b - a))
        if length < 1:
            continue
        step = (b - a) / length
        t = 0.0
        while t < length:
            s, e = a + step * t, a + step * min(t + dash, length)
            cv2.line(img, tuple(int(v) for v in s), tuple(int(v) for v in e), colour, thickness, cv2.LINE_AA)
            t += dash + gap


def blend(img, mask, colour, alpha):
    """Tints the masked pixels."""
    tint = np.array(colour, np.float32)
    region = mask.astype(bool)
    img[region] = (img[region].astype(np.float32) * (1 - alpha) + tint * alpha).astype(np.uint8)


def label(img, xy, text, size=15, colour=(20, 20, 20), bold=False, box=(255, 255, 255), anchor='mm'):
    """Text with a pale box behind it, drawn in place; returns the image."""
    pil = Image.fromarray(img)
    draw = ImageDraw.Draw(pil)
    f = font(size, bold)
    left, top, right, bottom = draw.textbbox(xy, text, font=f, anchor=anchor)
    if box is not None:
        draw.rounded_rectangle((left - 3, top - 2, right + 3, bottom + 2), radius=3, fill=box)
    draw.text(xy, text, font=f, fill=colour, anchor=anchor)
    img[:] = np.asarray(pil)
    return img


def legend(img, items, at=(12, 12)):
    """A key in the corner: (colour, text) pairs."""
    pil = Image.fromarray(img)
    draw = ImageDraw.Draw(pil)
    f = font(14)
    width = max(draw.textlength(text, font=f) for _, text in items) + 40
    height = 22 * len(items) + 12
    x, y = at
    draw.rounded_rectangle((x, y, x + width, y + height), radius=6, fill=(255, 255, 255), outline=(180, 180, 180))
    for i, (colour, text) in enumerate(items):
        cy = y + 16 + 22 * i
        draw.rectangle((x + 10, cy - 6, x + 26, cy + 6), fill=tuple(colour))
        draw.text((x + 34, cy), text, font=f, fill=(30, 30, 30), anchor='lm')
    img[:] = np.asarray(pil)
    return img


class Stages:
    """The stages of one flat's derivation, in `<out>/<flat>-stages/`."""

    def __init__(self, out, flat, sheet):
        self.flat = flat
        self.sheet = sheet
        self.dir = os.path.join(out, f'{flat}-stages')
        os.makedirs(self.dir, exist_ok=True)
        self.index = os.path.join(self.dir, 'stages.json')
        self.records = json.load(open(self.index, encoding='utf-8')) if os.path.exists(self.index) else []

    def add(self, order, stage_id, title, image, shows, derived, figures=()):
        """Writes the picture and records the stage, replacing an earlier run's."""
        record = {'id': stage_id, 'order': order, 'title': title, 'shows': shows, 'derived': derived,
                  'figures': [{'label': str(k), 'value': str(v)} for k, v in figures]}
        if image is not None:
            ok, encoded = cv2.imencode('.webp', cv2.cvtColor(image, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_WEBP_QUALITY, 90])
            if not ok:
                raise RuntimeError(f'could not encode the {stage_id} picture')
            data = encoded.tobytes()
            # Plain letters and digits only, accents taken off: the name has to
            # pass as a media file's name wherever the picture goes.
            sheet = ''.join(ch for ch in unicodedata.normalize('NFKD', self.sheet) if ch.isascii() and ch.isalnum())[:16]
            name = f'{self.flat}-{sheet}-{order:02d}-{stage_id}-{hashlib.sha256(data).hexdigest()[:8]}.webp'
            for old in os.listdir(self.dir):
                if old.startswith(f'{self.flat}-{sheet}-{order:02d}-{stage_id}-') and old != name:
                    os.remove(os.path.join(self.dir, old))
            with open(os.path.join(self.dir, name), 'wb') as handle:
                handle.write(data)
            record['imageFile'] = name
        self.records = sorted([r for r in self.records if r['id'] != stage_id] + [record], key=lambda r: r['order'])
        json.dump(self.records, open(self.index, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        return record


def source_of(out):
    """The drawing the dump in `out` was made from, as survey.py recorded it."""
    path = os.path.join(out, 'source.json')
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else None


def m2(value):
    return f"{value:.2f}".replace('.', ',') + ' m²'


def cm(value):
    return f"{value * 100:.0f} cm"
