# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs inside Blender and uses its Python API, so it is licensed under the GNU General Public License,
# version 3 or later, as Blender is.
"""
A still of each built-in model, to look at it: the GLB on a pale ground, seen from the front left and a
little above, in its flat colours with a fine dark line where its faces meet (Freestyle, at the views'
20 degrees), as BLOK's 3D views draw it.

    blender -b --factory-startup --python blender/brand-models/preview.py -- <folder of GLBs> <out folder> [id ...]

Every GLB in the folder unless ids are named; each still is written as <out folder>/<id>.png.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(argv) < 2:
    raise SystemExit('usage: preview.py -- <folder of GLBs> <out folder> [id ...]')
SOURCE, OUT = os.path.abspath(argv[0]), os.path.abspath(argv[1])
IDS = argv[2:] or sorted(name[:-4] for name in os.listdir(SOURCE) if name.endswith('.glb'))
os.makedirs(OUT, exist_ok=True)


def still(model_id):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.join(SOURCE, f'{model_id}.glb'))
    meshes = [o for o in scene.objects if o.type == 'MESH']
    corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    low = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
    high = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
    centre = (low + high) / 2
    reach = (high - low).length

    # A pale ground under it, to stand on.
    bpy.ops.mesh.primitive_plane_add(size=reach * 8, location=(centre.x, centre.y, low.z))
    ground = bpy.context.active_object
    ground_mat = bpy.data.materials.new('ground')
    ground_mat.use_nodes = True
    ground_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.70, 0.72, 0.75, 1)
    ground_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    ground.data.materials.append(ground_mat)
    ground.visible_camera = True

    # Seen from the front left (the front is -Y), a little above.
    camera_data = bpy.data.cameras.new('camera')
    camera_data.lens = 50
    camera = bpy.data.objects.new('camera', camera_data)
    scene.collection.objects.link(camera)
    direction = Vector((-0.62, -1.0, 0.95)).normalized()
    camera.location = centre + direction * reach * 1.65
    camera.rotation_euler = (centre - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = camera

    sun_data = bpy.data.lights.new('sun', 'SUN')
    sun_data.energy = 1.7
    sun_data.angle = math.radians(8)
    sun = bpy.data.objects.new('sun', sun_data)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    scene.collection.objects.link(sun)

    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.77, 0.80, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.65
    scene.world = world

    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x = 720
    scene.render.resolution_y = 720
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'

    # The fine dark line where faces meet, as the views' EdgesGeometry at 20 degrees draws it.
    scene.render.use_freestyle = True
    scene.render.line_thickness_mode = 'ABSOLUTE'
    scene.render.line_thickness = 1.1
    view_layer = scene.view_layers[0]
    view_layer.use_freestyle = True
    settings = view_layer.freestyle_settings
    settings.crease_angle = math.radians(160)
    lineset = settings.linesets[0] if settings.linesets else settings.linesets.new('lines')
    lineset.select_by_visibility = True
    lineset.select_by_edge_types = True
    lineset.select_silhouette = True
    lineset.select_border = True
    lineset.select_crease = True
    lineset.select_by_collection = False
    if lineset.linestyle is None:
        lineset.linestyle = bpy.data.linestyles.new('line')
    lineset.linestyle.color = (0.12, 0.13, 0.15)
    lineset.linestyle.thickness = 1.1
    ground.hide_render = False

    scene.render.filepath = os.path.join(OUT, f'{model_id}.png')
    bpy.ops.render.render(write_still=True)
    print(f'wrote {scene.render.filepath}')


for model_id in IDS:
    still(model_id)
