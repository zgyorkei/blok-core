# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs inside Blender and uses its Python API, so it is licensed under the GNU General Public License,
# version 3 or later, as Blender is. The models it writes are data.
"""
BLOK's built-in models of Philips Avent's electric kitchen appliances, one GLB per product body, written to
src/three/brandModels/avent/<id>.glb and listed in src/data/brandModels.ts. Each is built to the outer size
Philips states for it (that list gives the sources) from its recognisable parts: a steriliser's base with its
knob or button, its chamber and domed lid; a warmer's cup and dial or keys; a food maker's base, jug,
steaming basket and lid. Proportions and Philips' part colours only: no logo, artwork, photo or mesh of theirs.

    blender -b --factory-startup --python blender/brand-models/avent/models.py -- [id ...]

All of them unless ids are named.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common as c  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'src', 'three', 'brandModels', 'avent')


def palette():
    return {
        'white': c.material('white', (0.95, 0.95, 0.94)),
        'grey': c.material('grey', (0.74, 0.76, 0.78)),
        'dark': c.material('dark grey', (0.30, 0.32, 0.35)),
        'black': c.material('display', (0.12, 0.13, 0.15)),
        'clear': c.material('clear', (0.86, 0.91, 0.95), alpha=0.45),
    }


def steriliser(m, w, d, h, base, power, front, dryer):
    """A steam steriliser: a tray, its base with the controls, a seam, the bottles' chamber and its domed lid."""
    hw, hd = w / 2, d / 2
    c.prism('tray', 0.0, 0.012, hw * 0.96, hd * 0.95, m['grey'], power=power)
    c.loft('base', [(0.012, hw * 0.97, hd * 0.96), (base, hw, hd)], m['white'], c.rounded_box(power))
    c.prism('seam', base, base + 0.008, hw * 0.975, hd * 0.965, m['grey'], power=power)
    top = h - 0.055
    c.loft('chamber', [(base + 0.008, hw * 0.965, hd * 0.955), (top, hw * 0.99, hd * 0.985)], m['white'], c.rounded_box(power))
    c.loft('lid', [(top, hw * 0.99, hd * 0.985), (top + 0.022, hw * 0.96, hd * 0.95), (top + 0.04, hw * 0.86, hd * 0.84),
                   (top + 0.05, hw * 0.7, hd * 0.66), (h, hw * 0.48, hd * 0.44)], m['white'], c.rounded_box(power))
    if dryer:
        # The dryer's air outlet on top of the lid, towards the back.
        c.prism('vent', h - 0.003, h + 0.002, hw * 0.3, hd * 0.16, m['grey'], at=(0.0, hd * 0.12), power=4)
    else:
        c.loft('grip', [(h - 0.002, hw * 0.36, hd * 0.12), (h + 0.012, hw * 0.33, hd * 0.1)], m['grey'], c.rounded_box(4))
    face = -hd + 0.002
    if front == 'knob':
        c.front_disc('knob ring', 0.0, base * 0.52, 0.03, 0.004, face, m['grey'])
        c.front_disc('knob', 0.0, base * 0.52, 0.024, 0.012, face - 0.004, m['dark'])
        for i, x in enumerate((-0.04, 0.0, 0.04)):
            c.front_disc(f'light {i}', x, base * 0.86, 0.0045, 0.002, face, m['black'], sides=24)
    else:
        c.front_disc('button', 0.0, base * 0.5, 0.019, 0.006, face, m['grey'])
        c.front_disc('light', 0.0, base * 0.5, 0.006, 0.008, face, m['black'], sides=24)


def scf293(m):
    steriliser(m, 0.304, 0.185, 0.378, base=0.12, power=5.0, front='knob', dryer=True)


def scf291(m):
    steriliser(m, 0.304, 0.177, 0.345, base=0.1, power=5.0, front='button', dryer=False)


def scf284(m):
    steriliser(m, 0.29, 0.156, 0.336, base=0.075, power=2.6, front='button', dryer=False)


def warmer(m, w, d, h, controls):
    """A bottle warmer: a rounded cup, its opening on top with the rim round it, and its dial or keys on the front."""
    hw, hd = w / 2, d / 2
    c.loft('cup', [(0.0, hw * 0.9, hd * 0.9), (0.008, hw * 0.96, hd * 0.96), (h * 0.85, hw, hd), (h - 0.003, hw * 0.97, hd * 0.97)],
           m['white'], c.rounded_box(2.8))
    r = min(hw, hd) * 0.66
    c.loft('rim', [(h - 0.004, r + 0.007, r + 0.007), (h, r + 0.006, r + 0.006)], m['grey'], at=(0.0, hd * 0.06))
    c.loft('opening', [(h - 0.003, r, r), (h + 0.0005, r, r)], m['black'], at=(0.0, hd * 0.06))
    face = -hd + 0.003
    if controls == 'dial':
        c.front_disc('dial', 0.0, h * 0.42, 0.022, 0.012, face, m['grey'])
        c.bar('pointer', (0.0, face - 0.013, h * 0.42 + 0.01), (0.004, 0.002, 0.016), m['dark'])
        c.front_disc('light', 0.0, h * 0.72, 0.004, 0.002, face, m['black'], sides=24)
    else:
        c.bar('display', (0.0, face, h * 0.62), (0.052, 0.006, 0.024), m['black'])
        for i, x in enumerate((-0.018, 0.018)):
            c.front_disc(f'key {i}', x, h * 0.34, 0.009, 0.004, face, m['grey'], sides=32)


def scf355(m):
    warmer(m, 0.16, 0.14, 0.14, 'dial')


def scf358(m):
    warmer(m, 0.16, 0.144, 0.14, 'keys')


def scf359(m):
    """The 2-in-1: a warmer with its keys on a longer front, the steriliser attachment standing on it, and its lid."""
    hw, hd, base = 0.075, 0.103, 0.13
    c.loft('warmer', [(0.0, hw * 0.92, hd * 0.94), (0.008, hw * 0.97, hd * 0.98), (base, hw, hd)], m['white'], c.rounded_box(3.0))
    c.prism('rim', base, base + 0.006, hw * 0.9, hw * 0.9, m['grey'], at=(0.0, 0.022), power=2.0)
    r = hw * 0.84
    c.loft('attachment', [(base + 0.006, r, r), (0.226, r * 0.97, r * 0.97)], m['white'], at=(0.0, 0.022))
    c.loft('attachment lid', [(0.226, r * 0.97, r * 0.97), (0.24, r * 0.9, r * 0.9), (0.25, r * 0.7, r * 0.7), (0.254, r * 0.45, r * 0.45)],
           m['grey'], at=(0.0, 0.022))
    c.loft('lid knob', [(0.254, 0.012, 0.012), (0.2604, 0.01, 0.01)], m['white'], at=(0.0, 0.022))
    face = -hd + 0.003
    c.bar('display', (0.0, face, base * 0.64), (0.05, 0.006, 0.022), m['black'])
    for i, x in enumerate((-0.018, 0.018)):
        c.front_disc(f'key {i}', x, base * 0.33, 0.009, 0.004, face, m['grey'], sides=32)


def scf883(m):
    """The 4-in-1 steamer-blender: a base with its knob, the jug with its handle and blades, the steaming basket and lid."""
    x0, base = -0.022, 0.12
    c.loft('base', [(0.0, 0.094, 0.088), (0.01, 0.098, 0.092), (base, 0.096, 0.09)], m['white'], c.rounded_box(3.2), at=(x0, 0.0))
    c.prism('collar', base, base + 0.012, 0.08, 0.08, m['dark'], at=(x0, 0.006), power=2.0)
    c.front_disc('knob', x0, base * 0.5, 0.022, 0.012, -0.092 + 0.002, m['dark'])
    c.front_disc('light', x0, base * 0.82, 0.004, 0.002, -0.092 + 0.002, m['black'], sides=24)
    j = (x0, 0.006)
    c.loft('jug', [(base + 0.012, 0.072, 0.072), (0.29, 0.078, 0.078)], m['clear'], at=j, cap_top=False)
    c.loft('blades', [(base + 0.012, 0.03, 0.03), (base + 0.03, 0.012, 0.012)], m['dark'], at=j)
    c.loft('basket', [(0.29, 0.08, 0.08), (0.325, 0.08, 0.08)], m['dark'], at=j)
    c.loft('lid', [(0.325, 0.081, 0.081), (0.34, 0.074, 0.074), (0.352, 0.05, 0.05), (0.356, 0.025, 0.025)], m['dark'], at=j)
    c.loft('lid knob', [(0.356, 0.014, 0.014), (0.368, 0.012, 0.012)], m['grey'], at=j)
    hx = x0 + 0.074
    c.handle('handle', [(hx, j[1], 0.27), (hx + 0.036, j[1], 0.262), (hx + 0.048, j[1], 0.21), (hx + 0.04, j[1], 0.16), (hx, j[1], 0.15)],
             0.016, m['dark'])


MODELS = {
    'scf293': (scf293, (0.304, 0.191, 0.378)),
    'scf291': (scf291, (0.304, 0.183, 0.359)),
    'scf284': (scf284, (0.29, 0.16, 0.35)),
    'scf355': (scf355, (0.1604, 0.14855, 0.1399)),
    'scf358': (scf358, (0.1604, 0.14855, 0.1399)),
    'scf359': (scf359, (0.15, 0.2105, 0.2604)),
    'scf883': (scf883, (0.245, 0.194, 0.368)),
}

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for model_id in argv or MODELS:
    build, size = MODELS[model_id]
    c.reset()
    c._materials.clear()
    build(palette())
    c.export(os.path.join(OUT, f'{model_id}.glb'), size)
