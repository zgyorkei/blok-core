# SPDX-License-Identifier: GPL-3.0-or-later
#
# An app's still pictures, rendered in Blender (blok-core's, for any app that registers it). This one file runs inside Blender and uses its Python API,
# so it is licensed under the GNU General Public License, version 3 or later, as Blender is under the GPL;
# the rest of blok-core and of the app only starts Blender as a program of its own and reads the pictures it writes.
"""
A view of the flat, from scene.json beside this script (src/blender/scene.ts writes it): the plan's walls,
openings, floors and ceilings, with glass, frames and skirting; every piece, fitted and placed as the app's
3D views do (blok-core/src/three/itemObject.ts fitModel, buildRoomScene), its maker's own model, one made from its
photo, or its type's shape; the terrace's balustrade where the plan draws it; daylight from the sky, and the
flat's panorama through the windows. The pictures, in the frame and camera scene.json gives:

  full.png     everything
  index.png    each piece's number (scene.json's 'number') as a grey level, for the reference sheet
  base.png     the room and the pieces drawn by the AI, without Blender's
  items.png    Blender's pieces alone, on transparency, cut where the room hides them
  shadows.png  their shadows on the room, on transparency
  scene.blend  not a picture: the scene the full one is rendered from, its textures packed in, to open in Blender

    blender -b --factory-startup --python render.py -- <job folder> [samples] [passes, e.g. full,index]
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(argv[0])
SAMPLES = int(argv[1]) if len(argv) > 1 else 64
# The pictures to make, all four unless named: "full,items".
PASSES = argv[2].split(',') if len(argv) > 2 else ['full', 'base', 'items', 'shadows']
S = json.load(open(os.path.join(OUT, 'scene.json'), encoding='utf-8'))
# The plants' grower, copied into the job folder beside this script by an app that grows plants (its
# addScriptHelper); without it a plant is drawn as the box its piece is.
sys.path.insert(0, OUT)
try:
    import plants  # noqa: E402
except ImportError:
    plants = None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.render.resolution_x = S['frame']['width']
scene.render.resolution_y = S['frame']['height']
scene.render.resolution_percentage = 100
# Enhanced: AgX with more contrast, adaptive sampling, enough bounces for daylight deep in a room and through glass.
scene.view_settings.view_transform = 'AgX'
try:
    scene.view_settings.look = 'AgX - Medium High Contrast'
except TypeError:
    pass
scene.view_settings.exposure = -0.2
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.02
scene.cycles.max_bounces = 10
scene.cycles.diffuse_bounces = 5
scene.cycles.glossy_bounces = 4
scene.cycles.transmission_bounces = 10
scene.cycles.transparent_max_bounces = 16
scene.cycles.denoiser = 'OPENIMAGEDENOISE'


def graphics_card():
    """A graphics card Cycles can render on, where Blender finds one it supports; else the processor renders."""
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
    except KeyError:
        return None
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except (TypeError, ValueError):
            continue
        cards = [device for device in prefs.devices if device.type == kind]
        if cards:
            for device in prefs.devices:
                device.use = device.type == kind
            return f'{kind}: {", ".join(card.name for card in cards)}'
    prefs.compute_device_type = 'NONE'
    return None


CARD = graphics_card()
scene.cycles.device = 'GPU' if CARD else 'CPU'
print('rendering on', CARD or 'the processor', flush=True)


def plan(x, y, z=0.0):
    """A plan point in Blender's world: plan x east, plan y south, Blender z up and y north."""
    return Vector((x, -y, z))


def material(name, colour, roughness=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*colour, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    return m


WALL = material('wall', (0.86, 0.85, 0.82), 0.92)
FLOOR = material('floor', (0.42, 0.3, 0.2), 0.55)
CEILING = material('ceiling', (0.9, 0.9, 0.89), 0.95)
GREY = material('shape', (0.55, 0.55, 0.55))
SKIRTING = material('skirting', (0.9, 0.9, 0.88), 0.4)
FRAME = material('frame', (0.11, 0.11, 0.12), 0.45)


def nodes(m):
    return m.node_tree.nodes, m.node_tree.links


def world_coords(m, scale):
    """Texture coordinates on the floor in metres, scaled: the floors stand at the origin, so their own coordinates are the world's."""
    n, l = nodes(m)
    coord = n.new('ShaderNodeTexCoord')
    mapping = n.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = scale
    l.new(coord.outputs['Object'], mapping.inputs['Vector'])
    return mapping.outputs['Vector']


def floor_material(room_id):
    """A room's floor: its flooring photo tiled as the 3D views tile it, a plank about 1.2 m by 0.6 m, with a little relief."""
    file = S.get('flooring', {}).get(room_id)
    if not file:
        return FLOOR
    m = material(f'floor-{room_id}', (1, 1, 1), 0.42)
    n, l = nodes(m)
    bsdf = n['Principled BSDF']
    tex = n.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(os.path.join(OUT, 'textures', file))
    l.new(world_coords(m, (1 / 1.2, 1 / 0.6, 1)), tex.inputs['Vector'])
    l.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bump = n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.12
    l.new(tex.outputs['Color'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def tile_material():
    """The terrace's outdoor tiles: 60 cm square, a thin grey joint."""
    m = material('tiles', (0.55, 0.54, 0.52), 0.75)
    n, l = nodes(m)
    brick = n.new('ShaderNodeTexBrick')
    brick.offset = 0.0
    brick.inputs['Color1'].default_value = (0.56, 0.55, 0.53, 1)
    brick.inputs['Color2'].default_value = (0.5, 0.49, 0.47, 1)
    brick.inputs['Mortar'].default_value = (0.33, 0.33, 0.32, 1)
    brick.inputs['Scale'].default_value = 1.0
    brick.inputs['Mortar Size'].default_value = 0.006
    brick.inputs['Brick Width'].default_value = 0.6
    brick.inputs['Row Height'].default_value = 0.6
    l.new(world_coords(m, (1, 1, 1)), brick.inputs['Vector'])
    l.new(brick.outputs['Color'], n['Principled BSDF'].inputs['Base Color'])
    return m


def glass_material(name):
    """Clear glass that lets the sun's shadow rays through, so a pane does not darken the light it lets in."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = nodes(m)
    n.clear()
    out = n.new('ShaderNodeOutputMaterial')
    glass = n.new('ShaderNodeBsdfGlass')
    glass.inputs['Color'].default_value = (0.96, 0.99, 0.98, 1)
    glass.inputs['Roughness'].default_value = 0.0
    glass.inputs['IOR'].default_value = 1.45
    clear = n.new('ShaderNodeBsdfTransparent')
    path = n.new('ShaderNodeLightPath')
    mix = n.new('ShaderNodeMixShader')
    l.new(path.outputs['Is Shadow Ray'], mix.inputs['Fac'])
    l.new(glass.outputs['BSDF'], mix.inputs[1])
    l.new(clear.outputs['BSDF'], mix.inputs[2])
    l.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


TILES = tile_material()
PANE = glass_material('pane')


def inside(point, polygon):
    """Ray casting, as floorplanData.isPointInPolygon, on plan points."""
    hit = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi, xj, yj = polygon[i]['x'], polygon[i]['y'], polygon[j]['x'], polygon[j]['y']
        if (yi > point[1]) != (yj > point[1]) and point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit

room_objects, ai_objects, blender_objects = [], [], []


def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c


ROOM = collection('room')
AI = collection('ai')
PIECES = collection('pieces')


def polygon_object(name, points, z, mat, up=True):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [bm.verts.new(plan(p['x'], p['y'], z)) for p in points]
    face = bm.faces.new(verts)
    bm.normal_update()
    if (face.normal.z > 0) != up:
        face.normal_flip()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    # A slab, away from the room: a floor down, a ceiling up, so no light leaks along its edges.
    solid = obj.modifiers.new('slab', 'SOLIDIFY')
    solid.thickness = 0.25
    solid.offset = -1
    ROOM.objects.link(obj)
    room_objects.append(obj)
    return obj


def box(name, centre, size, angle, mat, coll):
    """A box, its centre and size along its own axes, turned about the vertical by angle (radians)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.matrix_world = Matrix.Translation(centre) @ Matrix.Rotation(angle, 4, 'Z') @ Matrix.Diagonal((*size, 1))
    if mat:
        obj.data.materials.append(mat)
    coll.objects.link(obj)
    return obj


# ---- the rooms' floors and ceilings ------------------------------------------------------
# A cutaway, as the dollhouse shows the flat: walls cut at that height and no ceilings.
CUT = S.get('cut')
tallest = CUT if CUT else max(r['ceiling'] for r in S['rooms'])
# The walls' top: through the ceiling slabs, so they meet with no seam; at the cut in a cutaway.
WALL_TOP = tallest if CUT else tallest + 0.4
for r in S['rooms']:
    polygon_object(f"floor-{r['id']}", r['polygon'], 0.0, TILES if r['id'] == S['terrace'] else floor_material(r['id']))
    if r['id'] != S['terrace'] and not CUT:
        polygon_object(f"ceiling-{r['id']}", r['polygon'], r['ceiling'], CEILING, up=False)

# ---- the walls, with their doors and windows cut out --------------------------------------
cutters = []
for i, o in enumerate(S['openings']):
    a, b = plan(o['start']['x'], o['start']['y']), plan(o['end']['x'], o['end']['y'])
    along = b - a
    length = along.length
    if length < 0.05:
        continue
    centre = (a + b) / 2
    centre.z = (o['sill'] + o['head']) / 2
    cutter = box(f'cut-{i}', centre, (length, 0.9, o['head'] - o['sill']), math.atan2(along.y, along.x), None, scene.collection)
    cutter.hide_render = True
    cutter.hide_viewport = True
    cutters.append((cutter, a, b))

for i, w in enumerate(S['walls']):
    a, b = plan(w['start']['x'], w['start']['y']), plan(w['end']['x'], w['end']['y'])
    along = b - a
    if along.length < 0.02:
        continue
    centre = (a + b) / 2
    centre.z = (WALL_TOP - 0.3) / 2
    wall = box(f'wall-{i}', centre, (along.length + w['thickness'], w['thickness'], WALL_TOP + 0.3), math.atan2(along.y, along.x), WALL, ROOM)
    room_objects.append(wall)
    direction = along.normalized()
    for cutter, ca, cb in cutters:
        # An opening in this wall: on its line, within its length.
        mid = (ca + cb) / 2
        off = abs((mid - a).cross(direction).z)
        t = (mid - a).dot(direction)
        if off <= w['thickness'] / 2 + 0.25 and -0.3 <= t <= along.length + 0.3:
            mod = wall.modifiers.new('opening', 'BOOLEAN')
            mod.operation = 'DIFFERENCE'
            mod.solver = 'EXACT'
            mod.object = cutter
    if wall.modifiers:
        bpy.context.view_layer.objects.active = wall
        for mod in list(wall.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)

# ---- the wall over each opening, and under each window: the plan's walls stop at an opening's sides ----
def nearest_wall_thickness(point):
    best, thickness = 1e9, 0.3
    for w in S['walls']:
        a, b = plan(w['start']['x'], w['start']['y']), plan(w['end']['x'], w['end']['y'])
        ab = b - a
        t = max(0.0, min(1.0, (point - a).dot(ab) / max(ab.length_squared, 1e-9)))
        d = (a + ab * t - point).length
        if d < best:
            best, thickness = d, w['thickness']
    return thickness


for i, o in enumerate(S['openings']):
    a, b = plan(o['start']['x'], o['start']['y']), plan(o['end']['x'], o['end']['y'])
    along = b - a
    if along.length < 0.05:
        continue
    angle = math.atan2(along.y, along.x)
    mid = (a + b) / 2
    thickness = nearest_wall_thickness(mid)
    top = WALL_TOP
    if top - o['head'] > 0.01:
        over = Vector((mid.x, mid.y, (o['head'] + top) / 2))
        room_objects.append(box(f'lintel-{i}', over, (along.length, thickness, top - o['head']), angle, WALL, ROOM))
    if o['sill'] > 0.02:
        under = Vector((mid.x, mid.y, (o['sill'] - 0.3) / 2))
        room_objects.append(box(f'sill-{i}', under, (along.length, thickness, o['sill'] + 0.3), angle, WALL, ROOM))

# ---- the windows and glazed doors: a pane in a slim dark frame, and a light portal facing in --------
indoor = [r for r in S['rooms'] if r['id'] != S['terrace']]
for i, o in enumerate(S['openings']):
    if o['type'] != 'window':
        continue
    a, b = plan(o['start']['x'], o['start']['y']), plan(o['end']['x'], o['end']['y'])
    along = b - a
    length = along.length
    if length < 0.2:
        continue
    angle = math.atan2(along.y, along.x)
    direction = along.normalized()
    # In a cutaway, a window above the cut is cut with its wall.
    height = min(o['head'], WALL_TOP) - o['sill']
    if height < 0.1:
        continue
    centre = (a + b) / 2
    centre.z = o['sill'] + height / 2
    # A slim frame round the opening and the pane in it; no bars across it, which the plan does not say it has.
    # A balcony door the scene has a door model for (src/doors/shape.ts) brings its own frame and glazing.
    frame_w = 0.04
    for k, (offset, size) in enumerate([] if o.get('door') else [
        (Vector((0, 0, height / 2 - frame_w / 2)), (length, 0.07, frame_w)),
        (Vector((0, 0, -height / 2 + frame_w / 2)), (length, 0.07, frame_w)),
        (direction * (length / 2 - frame_w / 2), (frame_w, 0.07, height)),
        (-direction * (length / 2 - frame_w / 2), (frame_w, 0.07, height)),
    ]):
        room_objects.append(box(f'frame-{i}-{k}', centre + offset, size, angle, FRAME, ROOM))
    if not o.get('door'):
        room_objects.append(box(f'pane-{i}', centre, (length - frame_w, 0.012, height - frame_w), angle, PANE, ROOM))
    # Its inside: the side a room of the flat is on. The portal there guides Cycles' daylight samples through it.
    normal = Vector((-direction.y, direction.x, 0))
    probe = centre + normal * 0.4
    if not any(inside((probe.x, -probe.y), r['polygon']) for r in indoor):
        normal = -normal
    portal_data = bpy.data.lights.new(f'portal-{i}', 'AREA')
    portal_data.shape = 'RECTANGLE'
    portal_data.size = length
    portal_data.size_y = height
    portal_data.cycles.is_portal = True
    portal = bpy.data.objects.new(f'portal-{i}', portal_data)
    portal.location = centre + normal * 0.05
    # An area light shines down its -Z: its Z away from the room, its Y up the opening.
    portal.rotation_euler = (-normal).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(portal)

# ---- skirting boards round the rooms, broken at their doors ----------------------------------------
doors = [o for o in S['openings'] if o['sill'] < 0.05]
for r in indoor:
    polygon = r['polygon']
    for i in range(len(polygon)):
        a = plan(polygon[i]['x'], polygon[i]['y'])
        b = plan(polygon[(i + 1) % len(polygon)]['x'], polygon[(i + 1) % len(polygon)]['y'])
        along = b - a
        length = along.length
        if length < 0.15:
            continue
        direction = along.normalized()
        normal = Vector((-direction.y, direction.x, 0))
        probe = (a + b) / 2 + normal * 0.05
        if not inside((probe.x, -probe.y), polygon):
            normal = -normal
        # The runs of this edge no door crosses.
        gaps = []
        for d in doors:
            da, db = plan(d['start']['x'], d['start']['y']), plan(d['end']['x'], d['end']['y'])
            mid = (da + db) / 2
            if abs((mid - a).dot(normal)) > 0.35:
                continue
            ts = sorted(((da - a).dot(direction), (db - a).dot(direction)))
            if ts[1] > 0 and ts[0] < length:
                gaps.append((ts[0] - 0.02, ts[1] + 0.02))
        runs, start = [], 0.0
        for g0, g1 in sorted(gaps):
            if g0 > start:
                runs.append((start, g0))
            start = max(start, g1)
        if start < length:
            runs.append((start, length))
        for k, (t0, t1) in enumerate(runs):
            if t1 - t0 < 0.05:
                continue
            centre = a + direction * ((t0 + t1) / 2) + normal * 0.008
            centre.z = 0.04
            room_objects.append(box(f'skirting-{r["id"]}-{i}-{k}', centre, (t1 - t0, 0.016, 0.08), math.atan2(direction.y, direction.x), SKIRTING, ROOM))

# ---- the terrace's balustrade: glass panels under a slim metal handrail -------------------------
GLASS = glass_material('balustrade-glass')
RAIL = material('handrail', (0.18, 0.18, 0.19), 0.35)
RAIL.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.9
top = S['balustrade'].get('height', 1.1)
for i, edge in enumerate(S.get('balustradeEdges', [])):
    a, b = plan(edge['start']['x'], edge['start']['y']), plan(edge['end']['x'], edge['end']['y'])
    along = b - a
    angle = math.atan2(along.y, along.x)
    centre = (a + b) / 2
    panel = box(f'glass-{i}', Vector((centre.x, centre.y, (top - 0.04) / 2)), (along.length, 0.012, top - 0.04), angle, GLASS, ROOM)
    rail = box(f'rail-{i}', Vector((centre.x, centre.y, top - 0.02)), (along.length + 0.04, 0.05, 0.04), angle, RAIL, ROOM)
    room_objects.extend([panel, rail])

# ---- the pieces ---------------------------------------------------------------------------------
def lies_on_its_side(size_x, size_up, piece):
    """itemObject.ts liesOnItsSide: a maker's model stood up, to lie on its side to take the piece's shape."""
    height = piece['height']
    if not height or piece['width'] <= 0 or size_x <= 0 or size_up <= 0:
        return False
    p = math.log(piece['width'] / height)
    s = math.log(size_x / size_up)
    return abs(s) > math.log(1.15) and abs(p + s) < 0.5 * abs(p - s)


def colour_from_vertices(meshes, flat):
    """A model made from a photo carries its colours on its vertices, as the app draws it: into its material, matte."""
    for o in meshes:
        attributes = o.data.color_attributes
        for slot in o.material_slots:
            m = slot.material
            if m is None or not m.use_nodes:
                continue
            bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf is None:
                continue
            bsdf.inputs['Roughness'].default_value = 0.85
            bsdf.inputs['Metallic'].default_value = 0.02
            if len(attributes) and not bsdf.inputs['Base Color'].links:
                node = m.node_tree.nodes.new('ShaderNodeVertexColor')
                node.layer_name = attributes[0].name
                m.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
        if flat:
            for polygon in o.data.polygons:
                polygon.use_smooth = False


# A model made from a photo is drawn as an architect's model, in flat colours with a fine dark line where its faces meet
# (itemObject.ts loadModel): without the lines its pale parts, a lamp's light bar, are one blur. The same lines here, each a
# thin ribbon facing the camera, as wide as a pixel of the picture where it is, just in front of the faces it runs along.
EDGE_ANGLE = 20  # degrees: itemObject.ts EDGE_ANGLE
LINE_WIDTH = 1.5  # pixels
LINE = material('outline', (0.011, 0.013, 0.017), 0.6)  # itemObject.ts OUTLINE, 0x1b1e23, at its opacity
LINE.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.6
# The camera, as it is set below: where it stands, which way it looks, and a pixel's width a metre in front of it.
EYE = plan(S['camera']['x'], S['camera']['y'], S['camera']['eye'])
FORWARD = Euler((math.pi / 2 - math.radians(S['camera'].get('pitch', 0)), 0, -math.radians(S['camera']['heading'])), 'XYZ').to_matrix() @ Vector((0, 0, -1))
PIXEL = 2 * math.tan(math.radians(S['frame']['horizontalFov']) / 2) / S['frame']['width']


def crease_edges(mesh):
    """three's EdgesGeometry, in the mesh's own frame: each edge where two faces meet at more than EDGE_ANGLE, and each of one face alone."""
    limit = math.cos(math.radians(EDGE_ANGLE))

    def key(v):
        # Its points told apart to a tenth of a millimetre, as three's are (Math.round of 1e4 times each).
        return (math.floor(v.x * 1e4 + 0.5), math.floor(v.y * 1e4 + 0.5), math.floor(v.z * 1e4 + 0.5))

    mesh.calc_loop_triangles()
    found, lines = {}, []
    for triangle in mesh.loop_triangles:
        points = [mesh.vertices[i].co.copy() for i in triangle.vertices]
        keys = [key(p) for p in points]
        if keys[0] == keys[1] or keys[1] == keys[2] or keys[2] == keys[0]:
            continue
        normal = (points[1] - points[0]).cross(points[2] - points[0]).normalized()
        for j in range(3):
            k = (j + 1) % 3
            edge, reverse = (keys[j], keys[k]), (keys[k], keys[j])
            if found.get(reverse):
                if normal.dot(found[reverse][1]) <= limit:
                    lines.append((points[j], points[k]))
                found[reverse] = None
            elif edge not in found:
                found[edge] = ((points[j], points[k]), normal)
    lines.extend(entry[0] for entry in found.values() if entry)
    return lines


def outline(o, world, number):
    """A mesh's lines, placed by its world matrix, as the camera sees them; None when it has none in front of the camera."""
    ortho = S['camera'].get('ortho')

    def seen(p):
        # Towards the camera from a point, and a pixel's width there.
        if ortho:
            return -FORWARD, ortho / S['frame']['width']
        depth = (p - EYE).dot(FORWARD)
        return (EYE - p).normalized(), depth * PIXEL if depth > 0 else None

    bm = bmesh.new()
    for a, b in crease_edges(o.data):
        a, b = world @ a, world @ b
        (toward_a, pixel_a), (toward_b, pixel_b) = seen(a), seen(b)
        if pixel_a is None or pixel_b is None:
            continue
        across = (b - a).cross(toward_a + toward_b)
        if across.length < 1e-12:
            continue
        across.normalize()
        ends = []
        for p, toward, pixel in ((a, toward_a, pixel_a), (b, toward_b, pixel_b)):
            # Moved a pixel towards the camera, along its own line of sight, so it is drawn where it is but over its faces.
            at = p + toward * pixel
            half = across * (LINE_WIDTH * pixel / 2)
            ends.append((at - half, at + half))
        bm.faces.new([bm.verts.new(v) for v in (ends[0][0], ends[1][0], ends[1][1], ends[0][1])])
    if not bm.faces:
        bm.free()
        return None
    data = bpy.data.meshes.new(f'{o.name}-lines')
    bm.to_mesh(data)
    bm.free()
    data.materials.append(LINE)
    lines = bpy.data.objects.new(f'{o.name}-lines', data)
    PIECES.objects.link(lines)
    lines.pass_index = number
    # Seen only by the camera, as the views' lines are: no shadow, no reflection.
    lines.visible_shadow = False
    lines.visible_diffuse = False
    lines.visible_glossy = False
    lines.visible_transmission = False
    lines.visible_volume_scatter = False
    return lines


# The lamps that are on (src/blender/scene.ts blenderLamps), by their piece's id; the pieces that are lamps (blok-core/src/data/itemCategories.ts LIGHT_CATEGORIES).
LAMPS_ON = {lamp['id']: lamp for lamp in (S.get('light') or {}).get('lamps', [])}
LAMP_CATEGORIES = ('lamp', 'highBayLight')
# How bright a lit lamp's glowing part is, Blender's emission strength: for its look; its light is the lamp's.
GLOW = 3.0


def light_up(o, on):
    """A lamp's own mesh: its shade casts no shadow, so its light is not shut in it; its glowing part
    (the shapes' 'lamp-glow' material, blok-core/src/three/itemObject.ts) lit when the lamp is on, dark when off."""
    o.visible_shadow = False
    for slot in o.material_slots:
        m = slot.material
        if not m or not m.name.startswith('lamp-glow') or not m.use_nodes:
            continue
        for node in m.node_tree.nodes:
            if node.type == 'BSDF_PRINCIPLED':
                colour = LAMPS_ON[o_piece_id(o)]['colour'] if on and o_piece_id(o) in LAMPS_ON else (1, 1, 1)
                node.inputs['Emission Color'].default_value = (*colour, 1)
                node.inputs['Emission Strength'].default_value = GLOW if on else 0.0


def o_piece_id(o):
    return o.get('piece')


def place_model(piece):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, 'models', piece['model']))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    worlds = {}
    for o in meshes:
        worlds[o.name] = o.matrix_world.copy()
    for o in new:
        for c in o.users_collection:
            c.objects.unlink(o)
        PIECES.objects.link(o)
    for o in meshes:
        o.parent = None
        o.matrix_world = worlds[o.name]
        o['piece'] = piece['id']
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o)

    def bounds(matrix):
        points = [matrix @ worlds[o.name] @ Vector(v.co) for o in meshes for v in o.data.vertices]
        lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
        hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
        return lo, hi

    if piece['style'] != 'product' or piece['kind'] == 'shape':
        colour_from_vertices(meshes, flat=piece['style'] == 'outline')
    placement = Matrix.Translation(plan(piece['x'], piece['y'], piece['bottom'])) @ Matrix.Rotation(-math.radians(piece['rotation']), 4, 'Z')
    if piece['kind'] == 'shape':
        # The piece's own shape, built at its size in its own frame: placed as it is.
        for o in meshes:
            o.matrix_world = placement @ worlds[o.name]
            o.pass_index = piece.get('number') or 0
            blender_objects.append(o)
            if piece['id'] in LAMPS_ON or piece.get('category') in LAMP_CATEGORIES:
                light_up(o, piece['id'] in LAMPS_ON)
        return

    turn = Matrix.Rotation(piece['turn'] * math.pi / 2, 4, 'Z')
    lo, hi = bounds(Matrix.Identity(4))
    size = hi - lo
    sx, sdepth = (size.y, size.x) if piece['turn'] % 2 == 1 else (size.x, size.y)
    # Three's rotation.z of a quarter turn: about its depth axis, Blender's -y.
    side = Matrix.Rotation(-math.pi / 2, 4, 'Y') if piece['style'] == 'product' and lies_on_its_side(sx, size.z, piece) else Matrix.Identity(4)
    # And of a half turn there: a maker's ceiling light, built upside down, hung the right way up (itemObject.ts turnsOver).
    over = Matrix.Rotation(math.pi, 4, 'Y') if piece.get('turnOver') else Matrix.Identity(4)
    inner = turn @ side @ over
    lo, hi = bounds(inner)
    size = hi - lo
    centre = (lo + hi) / 2
    scale = Matrix.Diagonal((piece['width'] / max(size.x, 1e-6), piece['depth'] / max(size.y, 1e-6), piece['height'] / max(size.z, 1e-6), 1))
    placed = (
        placement
        @ scale
        @ Matrix.Translation(Vector((-centre.x, -centre.y, -lo.z)))
        @ inner
    )
    for o in meshes:
        o.matrix_world = placed @ worlds[o.name]
        o.pass_index = piece.get('number') or 0
        blender_objects.append(o)
        if piece['id'] in LAMPS_ON or piece.get('category') in LAMP_CATEGORIES:
            light_up(o, piece['id'] in LAMPS_ON)
        if piece['style'] == 'outline':
            lines = outline(o, placed @ worlds[o.name], piece.get('number') or 0)
            if lines is not None:
                blender_objects.append(lines)


def place_plant(piece):
    """A plant grown from its spec (plants.py), standing where the piece stands, turned as it is turned."""
    placement = Matrix.Translation(plan(piece['x'], piece['y'], piece['bottom'])) @ Matrix.Rotation(-math.radians(piece['rotation']), 4, 'Z')
    blender_objects.extend(plants.grow(piece, PIECES, placement))


for piece in S['pieces']:
    if plants is not None and piece.get('kind') == 'plant' and piece.get('plant'):
        place_plant(piece)
    elif piece['renderer'] == 'blender' and piece['model']:
        place_model(piece)
    else:
        centre = plan(piece['x'], piece['y'], piece['bottom'] + piece['height'] / 2)
        ai_objects.append(box(f"ai-{piece['id']}", centre, (piece['width'], piece['depth'], piece['height']), -math.radians(piece['rotation']), GREY, AI))

# ---- the light: the sky, and the sun where the project's sunlight has it ---------------------
# scene.json's light (src/blender/scene.ts blenderLight): which way the sun is on the plan, how high, and the sky.
# A scene from before it had one: the sun as it always stood, from the south-west, 30° up.
LIGHT = S.get('light') or {'sun': {'x': -0.77, 'y': 0.64}, 'elevation': 30, 'sky': 'clear'}
SKY = LIGHT.get('sky', 'clear')
ELEVATION = float(LIGHT.get('elevation', 30))
# Towards the sun, in Blender's world: plan y runs down the page, Blender's y up it.
TOWARD = Vector((LIGHT['sun']['x'], -LIGHT['sun']['y'], 0))
if TOWARD.length < 1e-6:
    TOWARD = Vector((0, 1, 0))
TOWARD.normalize()


def smooth(edge0, edge1, value):
    t = min(1.0, max(0.0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)


# How much day there is (0 at night, from 6° below the horizon), and how strong the direct sun (none under cloud).
DAY = smooth(-6, 4, ELEVATION)
DIRECT = 0.0 if SKY == 'overcast' else smooth(-0.5, 7.5, ELEVATION) * (0.5 if SKY == 'hazy' else 1.0)
# How bright the daylight, the sun and the eye's adaptation are shown, the reference afternoon 1 (src/data/lightSources.ts
# exposure, the walkthrough's own): a scene from before it had them keeps the old look, the sun by DIRECT and the room
# panels warm, as if the lamps were on.
EXPOSURE = LIGHT.get('exposure')
SHOWN_DAYLIGHT = float(EXPOSURE['daylight']) if EXPOSURE else max(0.04, DAY)
SHOWN_SUN = float(EXPOSURE['sun']) if EXPOSURE else DIRECT
GAIN = float(EXPOSURE.get('gain', 1.0)) if EXPOSURE else 1.0
# Cycles caps each bounced sample at 10 (its default), against fireflies. In the dark the lamps are stronger by the eye's
# gain, so the cap is raised by it too: else the lamps' bounce off the walls would be cut, the room darker than it is shown.
scene.cycles.sample_clamp_indirect = 10.0 * max(1.0, GAIN)

world = bpy.data.worlds.new('world')
scene.world = world
world.use_nodes = True
sky = world.node_tree.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'NISHITA'
sky.sun_elevation = math.radians(max(-10.0, min(90.0, ELEVATION)))
# Nishita's sun stands at +Y at rotation 0, and turns towards +X as the rotation grows.
sky.sun_rotation = math.atan2(TOWARD.x, TOWARD.y) % (2 * math.pi)
if SKY == 'hazy':
    sky.dust_density = 6.0
    sky.sun_intensity = 0.5
world_background = world.node_tree.nodes['Background']
if SKY == 'overcast':
    # A grey sky, brighter overhead than at the horizon, as cloud is; no sun in it.
    sky.sun_disc = False
    grey = world.node_tree.nodes.new('ShaderNodeValToRGB')
    grey.color_ramp.elements[0].color = (0.42, 0.44, 0.47, 1)
    grey.color_ramp.elements[1].color = (0.9, 0.92, 0.95, 1)
    up = world.node_tree.nodes.new('ShaderNodeSeparateXYZ')
    coords = world.node_tree.nodes.new('ShaderNodeTexCoord')
    world.node_tree.links.new(coords.outputs['Generated'], up.inputs['Vector'])
    world.node_tree.links.new(up.outputs['Z'], grey.inputs['Fac'])
    world.node_tree.links.new(grey.outputs['Color'], world_background.inputs['Color'])
    # The grey sky has no fall of its own: it goes with the shown daylight, 1.5 keeping the old look of an overcast
    # midday (1.1, where the shown daylight is about 0.74). An old scene: as it was, 1.1 x the day.
    world_background.inputs['Strength'].default_value = 1.5 * max(0.012, SHOWN_DAYLIGHT) if EXPOSURE else 1.1 * max(0.04, DAY)
else:
    world.node_tree.links.new(sky.outputs['Color'], world_background.inputs['Color'])
    # Nishita's sky falls with the sun as the light model's sky does (outdoorLux), so only the eye's gain is put on it.
    # Its own dusk is darker than the model's twilight: a little is kept for the night, a blue glow through the windows.
    world_background.inputs['Strength'].default_value = GAIN * (0.35 if ELEVATION >= 0 else 0.35 + 0.65 * (1 - DAY))
# A cutaway, seen from above, stands on a plain light studio ground, as a model on a table: looking down, the
# panorama would only show its own blurred ground. The sky still does the lighting.
if CUT:
    wn, wl = world.node_tree.nodes, world.node_tree.links
    studio = wn.new('ShaderNodeBackground')
    studio.inputs['Color'].default_value = (0.82, 0.83, 0.85, 1)
    studio.inputs['Strength'].default_value = 1.0
    path = wn.new('ShaderNodeLightPath')
    mix = wn.new('ShaderNodeMixShader')
    wl.new(path.outputs['Is Camera Ray'], mix.inputs['Fac'])
    wl.new(wn['Background'].outputs['Background'], mix.inputs[1])
    wl.new(studio.outputs['Background'], mix.inputs[2])
    wl.new(mix.outputs['Shader'], wn['World Output'].inputs['Surface'])
# What is seen through the windows is the flat's own panorama; the sky still does the lighting.
elif S.get('panorama') and os.path.exists(S['panorama']):
    wn, wl = world.node_tree.nodes, world.node_tree.links
    env = wn.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(S['panorama'])
    coord = wn.new('ShaderNodeTexCoord')
    turn = wn.new('ShaderNodeMapping')
    turn.inputs['Rotation'].default_value = (0, 0, math.radians(S.get('panoramaHeading', 0)))
    wl.new(coord.outputs['Generated'], turn.inputs['Vector'])
    wl.new(turn.outputs['Vector'], env.inputs['Vector'])
    seen = wn.new('ShaderNodeBackground')
    # Shot by day: darker at dusk and at night, a little greyer under cloud.
    seen.inputs['Strength'].default_value = (0.08 + 0.92 * DAY) * (0.85 if SKY == 'overcast' else 1.0)
    wl.new(env.outputs['Color'], seen.inputs['Color'])
    path = wn.new('ShaderNodeLightPath')
    either = wn.new('ShaderNodeMath')
    either.operation = 'MAXIMUM'
    # Seen straight from the camera, or through a pane of glass.
    wl.new(path.outputs['Is Camera Ray'], either.inputs[0])
    wl.new(path.outputs['Is Transmission Ray'], either.inputs[1])
    mix = wn.new('ShaderNodeMixShader')
    wl.new(either.outputs['Value'], mix.inputs['Fac'])
    wl.new(wn['Background'].outputs['Background'], mix.inputs[1])
    wl.new(seen.outputs['Background'], mix.inputs[2])
    wl.new(mix.outputs['Shader'], wn['World Output'].inputs['Surface'])
if SHOWN_SUN > 1e-4:
    sun_data = bpy.data.lights.new('sun', 'SUN')
    # 2.5 W/m2 at the reference afternoon, as the walkthrough's sun is 2.4 there. The lamps are in the units of the
    # room's floor this sun, the sky and the fill below give (lightSources.ts BLENDER_FLOOR, 5.4 W/m2).
    sun_data.energy = 2.5 * SHOWN_SUN
    # Through haze the sun is a wider disc, its shadows soft-edged.
    sun_data.angle = math.radians(8 if SKY == 'hazy' else 2)
    # Low, the sun is warm; higher, near white.
    warm = smooth(0, 25, ELEVATION)
    sun_data.color = (1.0, 0.66 + 0.32 * warm, 0.42 + 0.5 * warm)
    sun = bpy.data.objects.new('sun', sun_data)
    scene.collection.objects.link(sun)
    up = math.radians(max(0.5, ELEVATION))
    # A sun light shines down its -Z: pointed from the sun, its +Z towards it.
    toward_sun = Vector((TOWARD.x * math.cos(up), TOWARD.y * math.cos(up), math.sin(up)))
    sun.rotation_euler = toward_sun.to_track_quat('Z', 'Y').to_euler()

# The daylight's fill: a soft panel under each ceiling, its strength by the room's floor and the shown daylight, unseen
# itself, so a room with one small window is not left in the dark, as the walkthrough's even fill does; at night it is
# all but gone, the lamps' light the room's own. Not on the terrace or in a cutaway. An old scene, without the exposure:
# the warm panel it always had, as a photographer has the lights on.
ROOM_LIGHT = 5.5 * SHOWN_DAYLIGHT if EXPOSURE else 5.5  # watts a square metre of floor
ROOM_COLOUR = (1.0, 0.99, 0.97) if EXPOSURE else (1.0, 0.93, 0.84)
for r in S['rooms']:
    if r['id'] == S['terrace'] or CUT:
        continue
    points = r['polygon']
    twice = sum(p['x'] * q['y'] - q['x'] * p['y'] for p, q in zip(points, points[1:] + points[:1]))
    if abs(twice) < 1e-6:
        continue
    cx = sum((p['x'] + q['x']) * (p['x'] * q['y'] - q['x'] * p['y']) for p, q in zip(points, points[1:] + points[:1])) / (3 * twice)
    cy = sum((p['y'] + q['y']) * (p['x'] * q['y'] - q['x'] * p['y']) for p, q in zip(points, points[1:] + points[:1])) / (3 * twice)
    area = abs(twice) / 2
    if ROOM_LIGHT * area < 1e-3:
        continue
    lamp_data = bpy.data.lights.new(f"lamp-{r['id']}", 'AREA')
    lamp_data.shape = 'DISK'
    lamp_data.size = min(1.4, max(0.5, math.sqrt(area) * 0.35))
    lamp_data.energy = ROOM_LIGHT * area
    lamp_data.color = ROOM_COLOUR
    lamp = bpy.data.objects.new(f"lamp-{r['id']}", lamp_data)
    lamp.location = plan(cx, cy, r['ceiling'] - 0.03)
    # Neither seen nor seen in the glass: only its light.
    lamp.visible_camera = False
    lamp.visible_glossy = False
    lamp.visible_transmission = False
    scene.collection.objects.link(lamp)

# ---- the lamps that are on: each a light at its shade (src/blender/scene.ts blenderLamps) ----------------------------
# Its power is already in Blender watts, the eye's exposure in it: 4 pi x its candela x Blender watts per lumen, as a point
# light of P W lights a surface 1 m off with P / 4 pi W/m2. A cone down or up is a spot of its beam, cut from that point
# light (Blender keeps a spot's intensity that of the point light of its power); all round, a small sphere.
for lamp in LIGHT.get('lamps', []):
    cone = lamp.get('cone')
    light_data = bpy.data.lights.new(f"light-{lamp['id']}", 'SPOT' if cone else 'POINT')
    light_data.energy = float(lamp['watts'])
    light_data.color = tuple(lamp['colour'])
    light_data.shadow_soft_size = 0.05
    if cone:
        light_data.spot_size = math.radians(max(1.0, min(179.0, float(lamp['beam']))))
        light_data.spot_blend = 0.3
    light = bpy.data.objects.new(f"light-{lamp['id']}", light_data)
    light.location = plan(lamp['x'], lamp['y'], lamp['z'])
    # A spot shines down its -Z; one thrown up is turned over.
    if cone == 'up':
        light.rotation_euler = (math.pi, 0, 0)
    scene.collection.objects.link(light)

# ---- the camera: the visualiser's, at eye height, level --------------------------------------
cam_data = bpy.data.cameras.new('camera')
cam_data.sensor_fit = 'HORIZONTAL'
cam_data.angle = math.radians(S['frame']['horizontalFov'])
cam_data.clip_start = 0.05
cam = bpy.data.objects.new('camera', cam_data)
scene.collection.objects.link(cam)
cam.location = plan(S['camera']['x'], S['camera']['y'], S['camera']['eye'])
# Level at the heading, as the visualiser and the walkthrough look; tilted down by 'pitch' degrees, as the dollhouse looks.
cam.rotation_euler = (math.pi / 2 - math.radians(S['camera'].get('pitch', 0)), 0, -math.radians(S['camera']['heading']))
if S['camera'].get('ortho'):
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = S['camera']['ortho']
scene.camera = cam


def render(name, transparent):
    scene.render.film_transparent = transparent
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print('rendered', name, flush=True)


def setup(blender_visible, blender_camera, ai_visible, room_holdout, room_catcher):
    for o in blender_objects:
        o.hide_render = not blender_visible
        o.visible_camera = blender_camera
    for o in ai_objects:
        o.hide_render = not ai_visible
        o.is_holdout = room_holdout
    for o in room_objects:
        o.is_holdout = room_holdout
        o.is_shadow_catcher = room_catcher


def index_output():
    """Each piece's number (its objects' pass index) as a grey level, written as index_<frame>.png by the compositor."""
    bpy.context.view_layer.use_pass_object_index = True
    scene.use_nodes = True
    tree = scene.node_tree
    layers = next(n for n in tree.nodes if n.type == 'R_LAYERS')
    scale = tree.nodes.new('CompositorNodeMath')
    scale.operation = 'DIVIDE'
    scale.inputs[1].default_value = 255.0
    tree.links.new(layers.outputs['IndexOB'], scale.inputs[0])
    out = tree.nodes.new('CompositorNodeOutputFile')
    out.base_path = OUT
    out.file_slots[0].path = 'index_'
    out.format.file_format = 'PNG'
    out.format.color_mode = 'BW'
    out.format.color_depth = '8'
    tree.links.new(scale.outputs[0], out.inputs[0])


# First, before a pass changes the scene for itself: the scene as the full picture sees it, saved as a .blend to open
# in Blender, with its textures and the panorama packed into the file, so it opens anywhere.
if 'blend' in PASSES:
    setup(True, True, True, False, False)
    scene.render.filepath = os.path.join(OUT, 'full.png')
    try:
        bpy.ops.file.pack_all()
    except RuntimeError as error:
        print('not every texture could be packed:', error, flush=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'scene.blend'), compress=True, copy=True)
    print('rendered scene.blend', flush=True)
if 'full' in PASSES:
    setup(True, True, True, False, False)
    render('full.png', False)
if 'base' in PASSES:
    setup(False, True, True, False, False)
    render('base.png', False)
if 'items' in PASSES:
    setup(True, True, True, True, False)
    render('items.png', True)
if 'shadows' in PASSES:
    setup(True, False, False, False, True)
    render('shadows.png', True)
# Last: it changes the sample settings for itself.
if 'index' in PASSES:
    # A render of its own, after the full one: one sample, no filter, so each pixel is one piece's; and without the glass,
    # which would otherwise be what the camera meets first at a window or the balustrade, hiding what stands behind it.
    setup(True, True, True, False, False)
    for o in bpy.data.objects:
        if any(slot.material in (PANE, GLASS) for slot in o.material_slots):
            o.hide_render = True
    scene.cycles.samples = 1
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.filter_width = 0.01
    index_output()
    scene.render.filepath = os.path.join(OUT, 'index-render.png')
    bpy.ops.render.render(write_still=True)
    if os.path.exists(os.path.join(OUT, 'index-render.png')):
        os.remove(os.path.join(OUT, 'index-render.png'))
    written = sorted(name for name in os.listdir(OUT) if name.startswith('index_') and name.endswith('.png'))
    if written:
        os.replace(os.path.join(OUT, written[-1]), os.path.join(OUT, 'index.png'))
        print('rendered index.png', flush=True)
