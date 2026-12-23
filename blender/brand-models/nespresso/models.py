# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs inside Blender and uses its Python API, so it is licensed under the GNU General Public License,
# version 3 or later, as Blender is. The models it writes are data.
"""
BLOK's built-in models of Nespresso's home capsule machines, both systems, and its Aeroccino milk frothers
(BLOK.MODELS.NESPRESSO), one GLB per machine body, written to src/three/brandModels/nespresso/<id>.glb and
listed in src/data/brandModels.ts. Each is built to the outer size Nespresso states for it (that list gives
the sources) from its recognisable parts: a Vertuo's round head with its lid and no lever, an Original's
lever with the capsule slot under it; the drip tray and cup grid, the water tank where it really is (at the
back, or at the side), the milk jug, the Aeroccino or the steam wand where the machine has one.

The body's material is named "body": it is drawn in the colour the file holds (the entry's first colour),
and a piece sold in another of the machine's colours has it recoloured (src/data/brandModels.ts finishes).
Proportions and Nespresso's colours only: no logo, artwork, photo or mesh of theirs or their makers'.

    blender -b --factory-startup --python blender/brand-models/nespresso/models.py -- [id ...]

All of them unless ids are named.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common as c  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'src', 'three', 'brandModels', 'nespresso')


def rgb(hex_colour):
    return tuple(int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5))


def palette(body):
    return {
        'body': c.material('body', rgb(body)),
        'trim': c.material('trim', (0.16, 0.16, 0.17)),
        'metal': c.material('metal', (0.72, 0.73, 0.74)),
        'dark': c.material('dark', (0.07, 0.07, 0.08)),
        'light': c.material('light', (0.92, 0.92, 0.9)),
        'tank': c.material('water tank', (0.78, 0.84, 0.88), alpha=0.5),
        'clear': c.material('clear', (0.9, 0.93, 0.95), alpha=0.45),
        'milk': c.material('milk', (0.97, 0.96, 0.93)),
    }


def drip_tray(m, x, y, hw, hd, th=0.026):
    """The drip tray in front, with its cup grid on top."""
    c.prism('drip tray', 0.0, th, hw, hd, m['trim'], at=(x, y), power=6)
    c.prism('cup grid', th, th + 0.004, hw * 0.86, hd * 0.82, m['metal'], at=(x, y), power=8)


def back_tank(m, x, bw, d, h, depth):
    """A water tank across the back, clear, with its dark lid."""
    y = d / 2 - depth / 2
    c.prism('water tank', 0.01, h * 0.84, bw * 0.44, depth * 0.46, m['tank'], at=(x, y), power=6)
    c.prism('tank lid', h * 0.84, h * 0.87, bw * 0.45, depth * 0.47, m['trim'], at=(x, y), power=6)
    c.prism('tank water', 0.012, h * 0.55, bw * 0.4, depth * 0.4, m['tank'], at=(x, y), power=6)


def side_tank(m, x0, x1, d, h, y=0.0, depth=None):
    """A water tank at the machine's left side, clear, with its dark lid."""
    depth = depth or d * 0.62
    x, hw = (x0 + x1) / 2, (x1 - x0) / 2
    c.prism('water tank', 0.01, h * 0.86, hw * 0.92, depth / 2, m['tank'], at=(x, y), power=5)
    c.prism('tank lid', h * 0.86, h * 0.89, hw * 0.94, depth / 2 * 1.01, m['trim'], at=(x, y), power=5)


def milk_jug(m, x, y, r, z0, z1):
    """A clear milk jug with milk in it and its dark lid, standing at (x, y)."""
    c.loft('milk jug', [(z0, r * 0.92, r * 0.92), (z0 + 0.006, r, r), (z1, r * 1.02, r * 1.02)], m['clear'], c.rounded_box(3.0), at=(x, y))
    c.loft('milk', [(z0 + 0.004, r * 0.9, r * 0.9), ((z0 + z1) / 2, r * 0.94, r * 0.94)], m['milk'], c.rounded_box(3.0), at=(x, y))
    c.loft('jug lid', [(z1, r * 1.03, r * 1.03), (z1 + 0.018, r * 0.98, r * 0.98)], m['trim'], c.rounded_box(3.0), at=(x, y))
    c.loft('milk spout', [(z1 + 0.018, 0.008, 0.008), (z1 + 0.04, 0.007, 0.007)], m['trim'], at=(x, y - r * 0.6))


def aeroccino(m, x, y, r, z0, h, jug):
    """An Aeroccino standing at (x, y): its base, its jug in the jug's colour, the lid and the button."""
    c.loft('frother base', [(z0, r * 1.04, r * 1.04), (z0 + 0.018, r * 1.06, r * 1.06)], m['trim'], at=(x, y))
    c.loft('frother jug', [(z0 + 0.018, r, r), (z0 + h * 0.5, r * 0.96, r * 0.96), (z0 + h - 0.02, r * 0.9, r * 0.9)], jug, at=(x, y))
    c.loft('frother lid', [(z0 + h - 0.02, r * 0.92, r * 0.92), (z0 + h - 0.006, r * 0.88, r * 0.88), (z0 + h, r * 0.5, r * 0.5)], m['trim'], at=(x, y))
    c.front_disc('frother button', x, z0 + 0.009, 0.006, 0.003, y - r * 1.06 + 0.001, m['light'], sides=24)


def steam_wand(m, x, y_front, h):
    """A Creatista's steam wand at the right front, and its steel jug under it."""
    c.loft('wand', [(h * 0.25, 0.005, 0.005), (h * 0.62, 0.005, 0.005)], m['metal'], at=(x, y_front + 0.03))
    c.loft('wand tip', [(h * 0.22, 0.004, 0.004), (h * 0.25, 0.006, 0.006)], m['dark'], at=(x, y_front + 0.03))
    c.loft('steel jug', [(0.03, 0.03, 0.03), (0.032, 0.034, 0.034), (h * 0.36, 0.037, 0.037)], m['metal'], at=(x, y_front + 0.03), cap_top=False)
    c.handle('jug handle', [(x + 0.037, y_front + 0.03, h * 0.33), (x + 0.056, y_front + 0.03, h * 0.31), (x + 0.056, y_front + 0.03, h * 0.16), (x + 0.037, y_front + 0.03, h * 0.12)],
             0.007, m['metal'])


def vertuo(m, w, d, h, tank='back', milk=None, power=5.0):
    """
    A Vertuo machine: the drip tray in front, the column behind the cup, the round head over the cup with its
    lid on top and no lever (it opens by turning or by its motor), the spout under it, the button on top, and
    the water tank at the back or at the left side; a milk jug at its left, or a steam wand at its right.
    """
    hw, hd = w / 2, d / 2
    x0, x1 = -hw, hw
    if tank == 'side':
        side_tank(m, -hw, -hw + w * 0.38, d, h, y=d * 0.12)
        x0 = -hw + w * 0.38
    if milk == 'jug':
        r = min(w * 0.17, 0.034)
        milk_jug(m, -hw + r * 1.05, -hd + d * 0.2, r, 0.03, h * 0.5)
        x0 = -hw + r * 2.2
    if milk == 'wand':
        steam_wand(m, hw - 0.04, -hd, h)
        x1 = hw - 0.075
    bx, bw = (x0 + x1) / 2, x1 - x0
    tank_d = d * 0.2 if tank == 'back' else 0.0
    if tank == 'back':
        back_tank(m, bx, bw, d, h, tank_d)
    tray_d = d * 0.42
    drip_tray(m, bx, -hd + tray_d / 2, bw * 0.44, tray_d / 2)
    col_y0, col_y1 = -hd + tray_d * 0.85, hd - tank_d
    top = h - 0.026
    c.prism('body', 0.0, top, bw / 2, (col_y1 - col_y0) / 2, m['body'], at=(bx, (col_y0 + col_y1) / 2), power=power)
    r = min(bw * 0.5, d * 0.25)
    hy = -hd + r * 1.02
    under = h * 0.6
    c.prism('neck', under + 0.02, top, bw / 2 * 0.98, (col_y0 - hy) / 2 + 0.01, m['body'], at=(bx, (hy + col_y0) / 2), power=8)
    c.loft('head', [(under, r * 0.86, r * 0.86), (under + 0.02, r, r), (top - 0.03, r, r)], m['body'], at=(bx, hy))
    c.loft('lid seam', [(top - 0.03, r * 0.995, r * 0.995), (top - 0.026, r * 0.995, r * 0.995)], m['dark'], at=(bx, hy))
    c.loft('lid', [(top - 0.026, r, r), (top, r * 0.99, r * 0.99), (h - 0.006, r * 0.93, r * 0.93), (h, r * 0.78, r * 0.78)], m['body'], at=(bx, hy))
    c.loft('lid top', [(h - 0.0005, r * 0.62, r * 0.62), (h + 0.002, r * 0.6, r * 0.6)], m['trim'], at=(bx, hy))
    c.loft('button', [(h, 0.009, 0.009), (h + 0.004, 0.008, 0.008)], m['light'], at=(bx, hy - r * 0.72), sides=24)
    c.loft('spout', [(under - 0.022, 0.011, 0.011), (under + 0.002, 0.016, 0.016)], m['dark'], at=(bx, hy))
    # The used capsule container's seam, on the front of the column below the head.
    c.bar('container seam', (bx, col_y0 - 0.0015, under * 0.45), (bw * 0.7, 0.003, 0.003), m['dark'])


def original(m, w, d, h, tank='back', milk=None, power=5.0, lever='metal', panel='buttons'):
    """
    An Original machine: the drip tray with its fold-down cup support, the column, the head over the cup with
    the lever on top and the capsule slot under its front, the spout, the buttons, the water tank at the back;
    an Aeroccino at its right, a milk jug at its left, or a steam wand at its right.
    """
    hw, hd = w / 2, d / 2
    x0, x1 = -hw, hw
    if milk == 'aeroccino':
        r = min(w * 0.19, 0.04)
        c.prism('frother stand', 0.0, 0.012, r * 1.15, d * 0.34, m['body'], at=(hw - r * 1.15, -hd + d * 0.34), power=5)
        aeroccino(m, hw - r * 1.15, -hd + d * 0.28, r, 0.012, h * 0.58, m['body'])
        x1 = hw - r * 2.4
    if milk == 'jug':
        r = min(w * 0.16, 0.034)
        milk_jug(m, -hw + r * 1.05, -hd + d * 0.18, r, 0.03, h * 0.52)
        x0 = -hw + r * 2.2
    if milk == 'wand':
        steam_wand(m, hw - 0.04, -hd, h)
        x1 = hw - 0.075
    bx, bw = (x0 + x1) / 2, x1 - x0
    tank_d = d * 0.22
    back_tank(m, bx, bw, d, h, tank_d)
    tray_d = d * 0.4
    drip_tray(m, bx, -hd + tray_d / 2, bw * 0.45, tray_d / 2)
    col_y0, col_y1 = -hd + tray_d * 0.85, hd - tank_d
    top = h - 0.02
    c.prism('body', 0.0, top, bw / 2, (col_y1 - col_y0) / 2, m['body'], at=(bx, (col_y0 + col_y1) / 2), power=power)
    under = h * 0.62
    head_y0 = -hd + 0.004
    c.loft('head', [(under, bw / 2 * 0.9, (col_y0 - head_y0) / 2 * 0.9), (under + 0.015, bw / 2, (col_y0 - head_y0) / 2 + 0.01), (top, bw / 2, (col_y0 - head_y0) / 2 + 0.01)],
           m['body'], c.rounded_box(power), at=(bx, (head_y0 + col_y0) / 2))
    # The cup support, folded down over the tray; the spout under the head.
    c.bar('cup support', (bx, col_y0 - d * 0.07, h * 0.36), (bw * 0.56, d * 0.14, 0.006), m['metal'])
    c.prism('spout', under - 0.016, under + 0.002, 0.016, 0.01, m['dark'], at=(bx, -hd + d * 0.13), power=4)
    # The lever, lying on the head from its front, with the capsule slot's dark opening at its front edge.
    lever_y0, lever_y1 = -hd + 0.01, -hd + d * 0.46
    c.loft('lever', [(top, bw / 2 * 0.86, (lever_y1 - lever_y0) / 2), (h, bw / 2 * 0.8, (lever_y1 - lever_y0) / 2 * 0.96)],
           m[lever], c.rounded_box(4.0), at=(bx, (lever_y0 + lever_y1) / 2))
    c.bar('capsule slot', (bx, -hd + d * 0.14, top - 0.006), (bw * 0.5, 0.004, 0.012), m['dark'])
    if panel == 'display':
        c.bar('display', (bx, -hd + d * 0.56, top + 0.001), (bw * 0.5, d * 0.08, 0.002), m['dark'])
    for i, x in enumerate((-bw * 0.17, bw * 0.17)):
        c.loft(f'button {i}', [(top, 0.008, 0.008), (top + 0.004, 0.007, 0.007)], m['light'], at=(bx + x, -hd + d * 0.53), sides=24)


def frother(m, w, d, h, handle):
    """An Aeroccino standing alone: its base, the jug, the lid; the Aeroccino 4's handle at its right."""
    r = w / 2 * (0.82 if handle else 1.0)
    x = -w / 2 + r if handle else 0.0
    aeroccino(m, x, 0.0, r, 0.0, h, m['body'])
    if handle:
        c.handle('handle', [(x + r * 0.9, 0.0, h * 0.82), (w / 2 - 0.006, 0.0, h * 0.78), (w / 2 - 0.006, 0.0, h * 0.4), (x + r * 0.95, 0.0, h * 0.34)], 0.012, m['trim'])


# Each: its builder, the size Nespresso states (width, depth, height in metres), the colour its file holds.
MODELS = {
    'vertuo-next': (lambda m: vertuo(m, 0.142, 0.429, 0.314, power=6.0), (0.142, 0.429, 0.314), '#696868'),
    'vertuo-pop': (lambda m: vertuo(m, 0.136, 0.426, 0.25, power=3.0), (0.136, 0.426, 0.25), '#0e0e10'),
    'vertuo-pop-plus': (lambda m: vertuo(m, 0.219, 0.356, 0.265, tank='side', power=3.0), (0.219, 0.356, 0.265), '#857f7b'),
    'vertuo-plus': (lambda m: vertuo(m, 0.22, 0.349, 0.3251, tank='side', power=4.0), (0.22, 0.349, 0.3251), '#a50d24'),
    'vertuo-up': (lambda m: vertuo(m, 0.12, 0.49, 0.255, power=6.0), (0.12, 0.49, 0.255), '#37393b'),
    'vertuo-lattissima': (lambda m: vertuo(m, 0.19, 0.407, 0.315, milk='jug', power=6.0), (0.19, 0.407, 0.315), '#222121'),
    'vertuo-creatista': (lambda m: vertuo(m, 0.245, 0.417, 0.322, milk='wand', power=10.0), (0.245, 0.417, 0.322), '#adb2bd'),
    'essenza-mini': (lambda m: original(m, 0.084, 0.33, 0.204, power=3.0, lever='body'), (0.084, 0.33, 0.204), '#1d1d1f'),
    'pixie': (lambda m: original(m, 0.1166, 0.3242, 0.2346, power=8.0), (0.1166, 0.3242, 0.2346), '#cccccc'),
    'citiz': (lambda m: original(m, 0.13, 0.372, 0.278, power=3.0), (0.13, 0.372, 0.278), '#a50d24'),
    'citiz-milk': (lambda m: original(m, 0.219, 0.372, 0.278, milk='aeroccino', power=3.0), (0.219, 0.372, 0.278), '#f4f4f2'),
    'citiz-platinum': (lambda m: original(m, 0.13, 0.389, 0.274, power=5.0, panel='display'), (0.13, 0.389, 0.274), '#b6afa9'),
    'lattissima-one': (lambda m: original(m, 0.154, 0.324, 0.256, milk='jug', power=4.0, lever='body'), (0.154, 0.324, 0.256), '#1d1d1f'),
    'gran-lattissima': (lambda m: original(m, 0.203, 0.367, 0.276, milk='jug', power=5.0, lever='body', panel='display'), (0.203, 0.367, 0.276), '#171717'),
    'creatista-plus': (lambda m: original(m, 0.171, 0.393, 0.308, milk='wand', power=12.0), (0.171, 0.393, 0.308), '#e0dfdb'),
    'creatista-pro': (lambda m: original(m, 0.1965, 0.4294, 0.3275, milk='wand', power=12.0, panel='display'), (0.1965, 0.4294, 0.3275), '#adb2bd'),
    'aeroccino3': (lambda m: frother(m, 0.09, 0.09, 0.186, handle=False), (0.09, 0.09, 0.186), '#1d1d1f'),
    'aeroccino4': (lambda m: frother(m, 0.1, 0.1, 0.17, handle=True), (0.1, 0.1, 0.17), '#c4c6c8'),
}

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for model_id in argv or MODELS:
    build, size, body = MODELS[model_id]
    c.reset()
    c._materials.clear()
    build(palette(body))
    c.export(os.path.join(OUT, f'{model_id}.glb'), size)
