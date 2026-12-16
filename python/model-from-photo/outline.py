"""
blok-core: a reconstruction turned into a model of straight lines and flat
colours, as an architect's model is, rather than the lumpy, photo-painted
surface TripoSR gives.

TripoSR's mesh is used for its shape only. It is looked at from the front,
the side and above, and each outline is simplified to a few straight lines;
the model is what all three outlines allow, carved where the front is
recessed, as the seat between a sofa's arms is. A case, a bookcase or a
sideboard, is its box instead, with the compartments its front shows cut in
square and lined up, through where they are open at the back. A box, a
television, a speaker, a console, is just its box. Round things, pots and bowls, are turned from their profile.
Each flat face, or band of a turned thing, takes one colour, from a palette of
a few: the photo's own, as light as the reconstruction is there, for the
reconstruction's colours come out dimmed; or without the photo, the
reconstruction's.

The mesh comes in standing as straighten() leaves it: width along x, up y,
front towards +z, on y = 0.
"""

import numpy as np
import trimesh
from manifold3d import CrossSection, FillRule, Manifold
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage import measure

# Per form: pixels along the model's longest side, in each view, and how far an outline may
# stray from the silhouette, as a share of the model's size. A turned thing's profile is
# followed closely, so a pot keeps its rim and a saucer its lip; anything else closely
# enough to keep a console's curves, not so closely as to keep a reconstruction's dents.
DETAIL = {'general': (384, 0.01), 'case': (256, 0.02), 'box': (256, 0.02), 'round': (384, 0.006)}
# A silhouette filling this much of its bounding box is taken as the box.
BOXY = 0.94
# The front is recessed where it lies this far behind the front plane, as a share of the depth...
RECESS = 0.22
# ...over at least this share of the front.
MIN_RECESS = 0.012
COLOURS = 3
# How lightness is weighed from red, green and blue; how many of a photo's pixels its colours are taken from;
# and the share of its lightest and darkest pixels left out, glints and shadows.
LUMA = np.array([0.299, 0.587, 0.114])
PHOTO_SAMPLE = 200_000
PHOTO_CLIP = 0.04
# A simplified piece with more flat faces than this came from a reconstruction too
# uncertain to show, a table and its chairs in one photo say; the app draws its shape.
MAX_FACES = 260

FORMS = ('general', 'case', 'box', 'round')
# Which making a model is of: 1 took the reconstruction's own colours, as the photo's
# values; 2 takes the photo's, as linear light, and follows outlines per form.
# blok-core/src/data/modelQueue.ts offers one older than it knows for making again.
VERSION = 2


def flat_faces(model: trimesh.Trimesh) -> int:
    """How many flat faces a simplified piece has, however they were cut into triangles."""
    merged = model.copy()
    merged.merge_vertices()
    return len(np.unique(_facets(merged)))


def confident(model: trimesh.Trimesh) -> bool:
    """Whether a simplified piece is clean enough to show: few flat faces, as furniture has."""
    return flat_faces(model) <= MAX_FACES


def stylise(mesh: trimesh.Trimesh, form: str = 'general', photo: Image.Image | None = None) -> trimesh.Trimesh:
    """
    The model of straight lines and flat colours for a straightened
    reconstruction; coloured from `photo`, the cut-out it was made from, when given.
    """
    if form not in FORMS:
        raise ValueError(f'form must be one of {", ".join(FORMS)}')
    views = _Views(mesh, *DETAIL[form])
    if form == 'round':
        solid = _turned(views)
    elif form == 'box':
        solid = _box(views)
    elif form == 'case':
        solid = _case(views)
    else:
        solid = _carve_front(views, _hull(views))
    out = _to_trimesh(solid)
    if out is None or len(out.faces) == 0:
        raise RuntimeError('The model could not be simplified.')
    return _colour(out, mesh, banded=form == 'round', photo=_photo_pixels(photo) if photo is not None else None)


class _Views:
    """The mesh seen from the front, the side and above, at one pixel size, and its front's depth."""

    def __init__(self, mesh: trimesh.Trimesh, resolution: int, tolerance: float):
        self.lo, self.hi = mesh.bounds
        self.pitch = float((self.hi - self.lo).max()) / resolution
        # How far an outline may stray, in pixels.
        self.tolerance = tolerance * resolution
        n = np.ceil((self.hi - self.lo) / self.pitch).astype(int) + 1
        v = mesh.vertices
        self.x = (v[:, 0] - self.lo[0]) / self.pitch
        self.y = (self.hi[1] - v[:, 1]) / self.pitch  # rows run down
        self.z = (v[:, 2] - self.lo[2]) / self.pitch
        faces = mesh.faces
        self.front = _clean(_raster(self.x, self.y, faces, n[0], n[1]))
        self.side = _clean(_raster(self.z, self.y, faces, n[2], n[1]))
        self.top = _clean(_raster(self.x, self.z, faces, n[0], n[2]))
        # The front's depth: how far behind the front plane its surface is, per front pixel.
        # From points spread evenly over the surface, a dozen to a pixel, so every pixel has
        # some of the surface nearest it and a thin shelf's front is not lost among the back's.
        count = int(min(2_000_000, 12 * n[0] * n[1]))
        points, _ = trimesh.sample.sample_surface(mesh, count, seed=1)
        cols = np.clip(((points[:, 0] - self.lo[0]) / self.pitch).astype(int), 0, n[0] - 1)
        rows = np.clip(((self.hi[1] - points[:, 1]) / self.pitch).astype(int), 0, n[1] - 1)
        nearest = np.full((n[1], n[0]), -np.inf)
        np.maximum.at(nearest, (rows, cols), points[:, 2])
        closed = ndimage.maximum_filter(nearest, size=3)
        nearest = np.where(np.isfinite(nearest), nearest, closed)
        self.depth = np.where(np.isfinite(nearest), self.hi[2] - nearest, np.inf)
        self.size = self.hi - self.lo

    # pixel to model coordinates
    def px_x(self, col):
        return self.lo[0] + col * self.pitch

    def px_y(self, row):
        return self.hi[1] - row * self.pitch

    def px_z(self, col):
        return self.lo[2] + col * self.pitch


def _raster(cols, rows, faces, width, height) -> np.ndarray:
    image = Image.new('L', (int(width), int(height)), 0)
    draw = ImageDraw.Draw(image)
    points = np.stack([cols, rows], axis=1)
    for a, b, c in faces:
        draw.polygon([tuple(points[a]), tuple(points[b]), tuple(points[c])], fill=255)
    return np.array(image) > 0


def _clean(mask: np.ndarray) -> np.ndarray:
    """A silhouette without specks, stray pieces or pinholes; real gaps, between legs say, kept."""
    pad = 4
    m = np.pad(mask, pad)
    m = ndimage.binary_closing(m, iterations=2)
    m = ndimage.binary_opening(m, iterations=1)
    labels, n = ndimage.label(m)
    if n > 1:
        sizes = ndimage.sum(m, labels, range(1, n + 1))
        m = np.isin(labels, np.nonzero(sizes >= sizes.max() * 0.02)[0] + 1)
    holes = ndimage.binary_fill_holes(m) & ~m
    labels, n = ndimage.label(holes)
    if n:
        sizes = ndimage.sum(holes, labels, range(1, n + 1))
        m |= np.isin(labels, np.nonzero(sizes < m.sum() * 0.004)[0] + 1)
    return m[pad:-pad, pad:-pad]


def _outline(mask: np.ndarray, tolerance: float) -> list[np.ndarray]:
    """A silhouette's outlines in pixels, (col, row), simplified to `tolerance` pixels: holes are contours inside others."""
    rows, cols = np.nonzero(mask)
    if len(rows) == 0:
        return []
    r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    if mask[r0:r1, c0:c1].mean() >= BOXY:
        return [np.array([[c0, r0], [c1, r0], [c1, r1], [c0, r1]], float)]
    contours = measure.find_contours(np.pad(mask, 1).astype(float), 0.5)
    outlines = []
    for contour in contours:
        simplified = measure.approximate_polygon(contour - 1, tolerance)
        if len(simplified) < 4:
            continue
        points = simplified[:, ::-1]  # (col, row)
        if abs(_area(points)) < 0.0015 * mask.sum():
            continue
        outlines.append(points)
    return outlines


def _area(points: np.ndarray) -> float:
    x, y = points[:, 0], points[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def _section(outlines: list[np.ndarray]) -> CrossSection:
    return CrossSection([np.ascontiguousarray(o, dtype=np.float64) for o in outlines], FillRule.EvenOdd)


def _hull(views: _Views) -> Manifold:
    """What the front, side and top outlines all allow."""
    lo, hi, p = views.lo, views.hi, views.pitch
    # Front: (x, y), along z.
    front = [np.stack([views.px_x(o[:, 0]), views.px_y(o[:, 1])], 1) for o in _outline(views.front, views.tolerance)]
    # Side: (-z, y), along x.
    side = [np.stack([-views.px_z(o[:, 0]), views.px_y(o[:, 1])], 1) for o in _outline(views.side, views.tolerance)]
    # Top: (x, -z), along y.
    top = [np.stack([views.px_x(o[:, 0]), -views.px_z(o[:, 1])], 1) for o in _outline(views.top, views.tolerance)]
    if not front or not side or not top:
        raise RuntimeError('The reconstruction has no outline to simplify.')
    margin = 2 * p
    a = Manifold.extrude(_section(front), float(hi[2] - lo[2]) + 2 * margin).translate((0, 0, float(lo[2]) - margin))
    b = Manifold.extrude(_section(side), float(hi[0] - lo[0]) + 2 * margin).transform(
        np.array([[0, 0, 1, float(lo[0]) - margin], [0, 1, 0, 0], [-1, 0, 0, 0]], float)
    )
    c = Manifold.extrude(_section(top), float(hi[1] - lo[1]) + 2 * margin).transform(
        np.array([[1, 0, 0, 0], [0, 0, 1, float(lo[1]) - margin], [0, -1, 0, 0]], float)
    )
    return a ^ b ^ c


def _carve_front(views: _Views, solid: Manifold) -> Manifold:
    """Cuts away what the front shows to be recessed, each recess to its own depth."""
    depth_total = float(views.size[2])
    deep = views.front & (views.depth > RECESS * depth_total)
    deep = ndimage.binary_opening(deep, iterations=2)
    labels, n = ndimage.label(deep)
    cuts = []
    for index in range(1, n + 1):
        region = labels == index
        # Only a recess of some size, as a seat between arms is: an irregular
        # reconstruction's dents would only notch its outline.
        if region.sum() < 3 * MIN_RECESS * views.front.sum():
            continue
        depth = float(np.percentile(views.depth[region], 35))
        if not np.isfinite(depth) or depth < RECESS * depth_total:
            continue
        for outline in _outline(region, views.tolerance):
            pts = np.stack([views.px_x(outline[:, 0]), views.px_y(outline[:, 1])], 1)
            cuts.append((pts, depth))
    for pts, depth in cuts:
        # From in front of the model back to the recess's own depth.
        start = float(views.hi[2]) - depth
        cutter = Manifold.extrude(_section([pts]), depth + views.pitch * 4).translate((0, 0, start))
        solid = solid - cutter
    return solid


def _box(views: _Views) -> Manifold:
    """A box the reconstruction's size: a television, a speaker, a console."""
    lo, hi = views.lo, views.hi
    return Manifold.cube(tuple(float(s) for s in hi - lo)).translate(tuple(float(c) for c in lo))


def _case(views: _Views) -> Manifold:
    """
    A case: its box, with the compartments its front shows cut in, squared to
    the rectangle each mostly fills and lined up, each to its own depth or
    through where nothing is behind it. A compartment lies inside the case's
    frame: a recess at its edge is the reconstruction leaning, a stray flap
    or the gap between feet, and is left alone.
    """
    solid = _box(views)
    hi, size, pitch = views.hi, views.size, views.pitch
    depth_total = float(size[2])
    rows, cols = np.nonzero(views.front)
    dr0, dr1, dc0, dc1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    domain = np.zeros_like(views.front)
    domain[dr0:dr1, dc0:dc1] = True
    recess = _behind_front(views.depth, domain)
    deep = ndimage.binary_opening(domain & (recess > RECESS * depth_total), iterations=1)
    labels, n = ndimage.label(deep)
    margin_r = max(2, 0.02 * (dr1 - dr0))
    margin_c = max(2, 0.02 * (dc1 - dc0))
    rects = []
    for index in range(1, n + 1):
        region = labels == index
        if region.sum() < MIN_RECESS * domain.sum():
            continue
        # The rectangle the region mostly fills: its rows and columns at least half as full as its fullest.
        rs, cs = np.nonzero(region)
        sub = region[rs.min():rs.max() + 1, cs.min():cs.max() + 1]
        row_fill, col_fill = sub.sum(axis=1), sub.sum(axis=0)
        keep_r = np.nonzero(row_fill >= 0.5 * row_fill.max())[0]
        keep_c = np.nonzero(col_fill >= 0.5 * col_fill.max())[0]
        r0, r1 = rs.min() + keep_r.min(), rs.min() + keep_r.max() + 1
        c0, c1 = cs.min() + keep_c.min(), cs.min() + keep_c.max() + 1
        if region[r0:r1, c0:c1].mean() < 0.6:
            continue
        inside = r0 >= dr0 + margin_r and r1 <= dr1 - margin_r and c0 >= dc0 + margin_c and c1 <= dc1 - margin_c
        if not inside or (r1 - r0) * (c1 - c0) > 0.7 * (dr1 - dr0) * (dc1 - dc0):
            continue
        # A compartment is a fair part of the case: a pocket smaller is a shelf half found.
        if c1 - c0 < 0.2 * (dc1 - dc0) or r1 - r0 < 0.06 * (dr1 - dr0):
            continue
        depths = recess[r0:r1, c0:c1][region[r0:r1, c0:c1]]
        depth = float(np.percentile(np.minimum(depths, depth_total * 2), 35))
        # Open at the back, through; else to its own depth, leaving a back.
        depth = depth_total + 4 * pitch if depth >= 0.9 * depth_total else depth
        rects.append([views.px_x(c0), views.px_x(c1), views.px_y(r1), views.px_y(r0), depth])
    if not rects:
        return solid
    rects = np.array(rects)
    # Edges that nearly meet are made to meet: a grid of compartments stays a grid.
    for columns, extent in (((0, 1), size[0]), ((2, 3), size[1])):
        rects[:, columns] = _cluster(rects[:, columns].ravel(), 0.015 * float(extent)).reshape(-1, 2)
    for x0, x1, y0, y1, depth in rects:
        if x1 - x0 <= pitch or y1 - y0 <= pitch:
            continue
        cutter = Manifold.cube((float(x1 - x0), float(y1 - y0), float(depth) + 4 * pitch)).translate(
            (float(x0), float(y0), float(hi[2]) - float(depth))
        )
        solid = solid - cutter
    return solid


def _behind_front(depth: np.ndarray, domain: np.ndarray) -> np.ndarray:
    """
    How far each pixel lies behind the front itself: the reconstruction is
    seldom quite square to the view, so the front is the plane through its
    front-most surface, a frame's edges and a door's face, not the view's.
    """
    rows, cols = np.nonzero(domain & np.isfinite(depth))
    if len(rows) < 16:
        return depth
    values = depth[rows, cols]
    a = np.c_[np.ones(len(rows)), cols, rows].astype(float)
    keep = np.ones(len(rows), bool)
    for _ in range(4):
        coef, *_ = np.linalg.lstsq(a[keep], values[keep], rcond=None)
        residual = values - a @ coef
        keep = residual <= np.percentile(residual, 35)
    rr, cc = np.mgrid[0:depth.shape[0], 0:depth.shape[1]]
    return depth - (coef[0] + coef[1] * cc + coef[2] * rr)


def _cluster(values: np.ndarray, tolerance: float) -> np.ndarray:
    """Each value replaced by the mean of those within tolerance of it, in runs."""
    order = np.argsort(values)
    out = values.astype(float).copy()
    start = 0
    for i in range(1, len(order) + 1):
        if i == len(order) or values[order[i]] - values[order[i - 1]] > tolerance:
            run = order[start:i]
            out[run] = values[run].mean()
            start = i
    return out


def _turned(views: _Views) -> Manifold:
    """A round thing, turned from its profile: its half-width at each height, seen from the front and the side."""
    rows = []
    for row in range(views.front.shape[0]):
        a = np.nonzero(views.front[row])[0]
        b = np.nonzero(views.side[row])[0]
        if len(a) == 0 and len(b) == 0:
            continue
        widths = [x.max() - x.min() + 1 for x in (a, b) if len(x)]
        rows.append((row, float(np.mean(widths)) / 2))
    if len(rows) < 2:
        raise RuntimeError('The reconstruction has no profile to turn.')
    profile = np.array([[radius, row] for row, radius in rows], float)
    profile = measure.approximate_polygon(profile, views.tolerance)
    top, bottom = profile[0, 1], profile[-1, 1]
    points = [(0.0, bottom)] + [(r, y) for r, y in profile[::-1]] + [(0.0, top)]
    # To model units: radius in x, height in y, upwards.
    contour = np.array([[r * views.pitch, views.px_y(y)] for r, y in points], float)
    turned = Manifold.revolve(CrossSection([contour], FillRule.EvenOdd), circular_segments=40)
    # The revolve leaves its axis along z; stand it up, and centre it over the model's footprint.
    centre_x = float(views.lo[0] + views.hi[0]) / 2
    centre_z = float(views.lo[2] + views.hi[2]) / 2
    return turned.transform(np.array([[1, 0, 0, centre_x], [0, 0, 1, 0], [0, -1, 0, centre_z]], float))


def _to_trimesh(solid: Manifold) -> trimesh.Trimesh | None:
    mesh = solid.to_mesh()
    vertices = np.asarray(mesh.vert_properties)[:, :3]
    faces = np.asarray(mesh.tri_verts)
    if len(faces) == 0:
        return None
    return trimesh.Trimesh(vertices=vertices, faces=faces, process=True)


def _kmeans(colours: np.ndarray, weights: np.ndarray, k: int) -> np.ndarray:
    """Up to k colours for these, weighted, from evenly spread starts; close ones merged."""
    order = np.argsort(colours.sum(axis=1))
    centres = colours[order[np.linspace(0, len(order) - 1, k).astype(int)]].astype(float)
    for _ in range(12):
        nearest = np.argmin(((colours[:, None, :] - centres[None]) ** 2).sum(-1), axis=1)
        for j in range(k):
            chosen = nearest == j
            if weights[chosen].sum() > 0:
                centres[j] = np.average(colours[chosen], axis=0, weights=weights[chosen])
    merged = []
    for centre in centres:
        if all(np.abs(centre - other).max() > 24 for other in merged):
            merged.append(centre)
    return np.array(merged)


def _groups(out: trimesh.Trimesh, banded: bool) -> np.ndarray:
    """A group per flat face, however it was cut into triangles; for a turned thing, per band of its profile."""
    if banded:
        ys = out.vertices[out.faces][:, :, 1]
        keys = np.round(np.stack([ys.min(1), ys.max(1), np.sign(np.round(out.face_normals[:, 1], 3))], 1), 4)
        _, group = np.unique(keys, axis=0, return_inverse=True)
        return group.ravel()
    return _facets(out)


def _facets(out: trimesh.Trimesh) -> np.ndarray:
    """Each triangle's flat face: triangles joined across edges where they lie in one plane."""
    pairs = out.face_adjacency[out.face_adjacency_angles < np.radians(1)]
    parent = np.arange(len(out.faces))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in pairs:
        ra, rb = root(a), root(b)
        if ra != rb:
            parent[ra] = rb
    return np.array([root(i) for i in range(len(out.faces))])


def _linear(colours: np.ndarray) -> np.ndarray:
    """sRGB colours, 0 to 255, as linear light on the same scale."""
    c = np.clip(colours, 0, 255) / 255
    return 255 * np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _photo_pixels(photo: Image.Image) -> np.ndarray | None:
    """The cut-out's product pixels, darkest first: the colours a model's faces are given."""
    rgba = np.asarray(photo.convert('RGBA'), dtype=float)
    pixels = rgba[rgba[..., 3] > 127][:, :3]
    if len(pixels) < 50:
        return None
    if len(pixels) > PHOTO_SAMPLE:
        pixels = pixels[np.random.default_rng(1).choice(len(pixels), PHOTO_SAMPLE, replace=False)]
    return pixels[np.argsort(pixels @ LUMA)]


def _from_photo(colours: np.ndarray, weights: np.ndarray, photo: np.ndarray) -> np.ndarray:
    """
    Colours as the photo has them: each takes the photo's colour at the same
    place in order of lightness, weighted by how much of the model it covers.
    The reconstruction keeps which parts are light and which dark, as a white
    console's black band, but its own colours come out dimmed and dull: a white
    console grey, terracotta brown.
    """
    order = np.argsort(colours @ LUMA, kind='stable')
    share = weights[order] / weights.sum()
    middle = np.empty(len(colours))
    middle[order] = np.cumsum(share) - share / 2
    # Not a studio light's glint nor the deepest shadow: a thin rim would take one and stand out.
    middle = PHOTO_CLIP + middle * (1 - 2 * PHOTO_CLIP)
    index = np.clip((middle * len(photo)).astype(int), 0, len(photo) - 1)
    # The mean of the photo's colours round that place, a fortieth of them, so one stray pixel does not decide.
    half = max(1, len(photo) // 80)
    running = np.vstack([np.zeros((1, 3)), np.cumsum(photo, axis=0)])
    lo = np.clip(index - half, 0, len(photo))
    hi = np.clip(index + half + 1, 0, len(photo))
    return (running[hi] - running[lo]) / (hi - lo)[:, None]


def _colour(out: trimesh.Trimesh, source: trimesh.Trimesh, banded: bool = False, photo: np.ndarray | None = None) -> trimesh.Trimesh:
    """
    Each flat face one colour, from a palette of a few: the reconstruction's
    own near it, or with a photo, the photo's colour as light as that.
    """
    colours = np.asarray(source.visual.vertex_colors)[:, :3].astype(float)
    tree = cKDTree(source.vertices)
    _, nearest = tree.query(out.triangles_center, k=10)
    face = colours[nearest].mean(axis=1)
    area = out.area_faces + 1e-12  # slivers left by the cuts weigh nothing, but are not nothing
    groups = _groups(out, banded)
    keys, inverse = np.unique(groups, return_inverse=True)
    inverse = inverse.ravel()
    group_area = np.bincount(inverse, weights=area, minlength=len(keys))
    group_colour = np.stack([np.bincount(inverse, weights=face[:, c] * area, minlength=len(keys)) for c in range(3)], axis=1) / group_area[:, None]
    if photo is not None:
        group_colour = _from_photo(group_colour, group_area, photo)
    face = group_colour[inverse]
    palette = _kmeans(face, area, COLOURS)
    pick = np.argmin(((face[:, None, :] - palette[None]) ** 2).sum(-1), axis=1)
    # A GLB's vertex colours are linear light, as the 3D views read them; written as the photo's own
    # values, every colour would show lighter than it is, a black speaker grey.
    rgba = np.concatenate([_linear(palette)[pick], np.full((len(face), 1), 255)], axis=1).round().astype(np.uint8)
    # Faces of their own, so the colours do not blend across edges.
    flat = trimesh.Trimesh(vertices=out.triangles.reshape(-1, 3), faces=np.arange(len(out.faces) * 3).reshape(-1, 3), process=False)
    flat.visual.vertex_colors = np.repeat(rgba, 3, axis=0)
    return flat
