# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs inside Blender and uses its Python API, so it is licensed under the GNU General Public License,
# version 3 or later, as Blender is (as electron/blender/render.py is). The models it writes are data.
"""
What every brand's model script builds with (blender/brand-models/<brand>/models.py): a part lofted
through rings of one outline (a box with rounded corners, an oval, a circle), so a body, a dome, a cup
or a knob is a few numbers; flat materials; and the export, a GLB fitted exactly to the size the maker
states, standing on the ground, its front towards Blender's -Y (glTF's +Z, the front of a piece in BLOK).

Drawn as BLOK draws a model made from a photo: flat colours, the views put a fine dark line where faces
meet at more than 20 degrees (src/three/itemObject.ts EDGE_ANGLE), so a round part has enough sides
that its turn makes no line and only its rims do. No maker's logo, artwork, photo or mesh: proportions
and colours only.
"""
import math
import os

import bmesh
import bpy
from mathutils import Vector

SIDES = 48


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_materials = {}


def material(name, rgb, alpha=1.0):
    """A flat material of this colour (sRGB 0..1), made once per name."""
    if name in _materials:
        return _materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    bsdf.inputs['Base Color'].default_value = (*linear, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.8
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        mat.blend_method = 'BLEND'
    _materials[name] = mat
    return mat


def rounded_box(power=4.0):
    """A unit outline, [-1, 1] across both ways: a superellipse, 2 an oval, higher a box with rounder or sharper corners."""
    def at(t):
        c, s = math.cos(t), math.sin(t)
        return (math.copysign(abs(c) ** (2.0 / power), c), math.copysign(abs(s) ** (2.0 / power), s))
    return at


def circle(t):
    return (math.cos(t), math.sin(t))


def loft(name, rings, mat, outline=circle, at=(0.0, 0.0), sides=SIDES, cap_top=True, cap_bottom=True):
    """
    A part through rings of one outline, bottom up: each ring (height, half width, half depth), centred at
    `at` (x, y). Closed at its ends unless told not to; a ring of half width 0 is a point, a dome's top.
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    loops = []
    for z, half_w, half_d in rings:
        if half_w <= 0 or half_d <= 0:
            loops.append([bm.verts.new((at[0], at[1], z))])
            continue
        loops.append([bm.verts.new((at[0] + half_w * x, at[1] + half_d * y, z))
                      for x, y in (outline(2 * math.pi * i / sides) for i in range(sides))])
    for lower, upper in zip(loops, loops[1:]):
        if len(lower) == 1 and len(upper) == 1:
            continue
        for i in range(sides):
            j = (i + 1) % sides
            if len(lower) == 1:
                bm.faces.new((lower[0], upper[i], upper[j]))
            elif len(upper) == 1:
                bm.faces.new((lower[i], lower[j], upper[0]))
            else:
                bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    if cap_bottom and len(loops[0]) > 1:
        bm.faces.new(list(reversed(loops[0])))
    if cap_top and len(loops[-1]) > 1:
        bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def prism(name, z0, z1, half_w, half_d, mat, at=(0.0, 0.0), power=6.0, sides=SIDES):
    """A straight part of a rounded-box outline, from z0 up to z1."""
    return loft(name, [(z0, half_w, half_d), (z1, half_w, half_d)], mat, rounded_box(power), at, sides)


def front_disc(name, x, z, radius, thick, y_face, mat, sides=SIDES):
    """A round thing on a front face (a knob, a button, a light): its axis along -Y, standing out of the face at y_face."""
    obj = loft(name, [(0.0, radius, radius), (thick, radius, radius)], mat, circle, (0.0, 0.0), sides)
    obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
    obj.location = (x, y_face + 0.001, z)
    return obj


def bar(name, centre, size, mat):
    """A plain box: centre (x, y, z), size (w, d, h)."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=centre)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(mat)
    return obj


def handle(name, points, thick, mat):
    """A loop handle along these points (x, y, z), as a round tube."""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = thick / 2
    curve.bevel_resolution = 4
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for point, (x, y, z) in zip(spline.points, points):
        point.co = (x, y, z, 1.0)
    obj = bpy.data.objects.new(name, curve)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def export(path, size):
    """Every part made mesh, fitted to size (width, depth, height in metres), standing on z = 0 and centred, written as a GLB."""
    scene = bpy.context.scene
    for obj in list(scene.objects):
        if obj.type == 'CURVE':
            bpy.context.view_layer.objects.active = obj
            obj.select_set(True)
            bpy.ops.object.convert(target='MESH')
            obj.select_set(False)
    bpy.context.view_layer.update()
    corners = [obj.matrix_world @ Vector(c) for obj in scene.objects if obj.type == 'MESH' for c in obj.bound_box]
    low = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
    high = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
    span = high - low
    scale = Vector((size[0] / span.x, size[1] / span.y, size[2] / span.z))
    root = bpy.data.objects.new('model', None)
    scene.collection.objects.link(root)
    for obj in list(scene.objects):
        if obj is not root and obj.parent is None:
            obj.parent = root
    root.location = (-(low.x + span.x / 2) * scale.x, -(low.y + span.y / 2) * scale.y, -low.z * scale.z)
    root.scale = scale
    bpy.context.view_layer.update()
    # The fit made part of the meshes, so the file holds plain geometry at its true size.
    for obj in scene.objects:
        obj.select_set(obj.type == 'MESH')
    bpy.context.view_layer.objects.active = next(o for o in scene.objects if o.type == 'MESH')
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.data.objects.remove(root)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True,
                              export_yup=True, export_normals=True, export_texcoords=False, export_cameras=False,
                              export_lights=False, export_animations=False)
    print(f'wrote {path} {os.path.getsize(path)} bytes')
