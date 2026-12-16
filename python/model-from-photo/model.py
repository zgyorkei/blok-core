"""
Makes a 3D model of a product from its cut-out photo, for an app's 3D views.

TripoSR (Stability AI and Tripo AI, MIT licence; the tsr package here, with
blok-core's few changes marked) reconstructs an object from one picture, as
seen by its own fixed camera, which looks along -x with z up. A product photo
is taken from a little above, so the object comes out leaning back by that
angle, and facing the camera rather than square to anything. It is
straightened here:

  - the box that fits it tightest gives its own axes;
  - of those, the one nearest z is up;
  - of the two across, the one the item's width runs along (the longer, when
    the item is wider than deep) is its width, and the face of the other that
    looks towards the camera is its front;
  - it is turned so: width along x, up along y, front towards +z, standing on
    y = 0 and centred over the origin, as the app's 3D views place a piece.

The app fits it to the item's measured size, and lets a person turn it a
quarter at a time when the guess is wrong.

Then it is simplified to straight lines and flat colours (outline.py): the
reconstruction's lumpy, photo-painted surface reads as clay, and goes wrong
in places a simple shape does not. --form says what kind of thing it is: a
case is its box with the compartments its front shows, a box just its box, a
round thing is turned, anything else is what its outlines from the front,
the side and above allow.
--style reconstruction keeps TripoSR's own surface.

  python model.py inspect
  python model.py fetch --weights DIR
  python model.py make --weights DIR --input cutout.png --output model.glb
                       --width W --depth D [--resolution 160]
                       [--style outline|reconstruction] [--form general|case|box|round]

Reports in JSON lines on stdout, as the floor plan tool does:
{"event": "step", "step": ...}, {"event": "log", "message": ...},
{"event": "done", ...}, or {"event": "error", "message": ...}.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# What the weights folder holds once fetched.
TRIPOSR = 'stabilityai/TripoSR'
DINO = 'facebook/dino-vitb16'
WEIGHT_FILES = ['config.yaml', 'model.ckpt']
DINO_FILES = ['config.json', 'preprocessor_config.json']

# The product fills this much of the square TripoSR is shown, as its makers do it.
FOREGROUND = 0.85
# The grey the cut-out stands on, as TripoSR was trained.
BACKGROUND = 0.5


def say(event: str, **fields) -> None:
    print(json.dumps({'event': event, **fields}, ensure_ascii=False), flush=True)


def weights_ready(folder: Path) -> bool:
    return all((folder / name).is_file() for name in WEIGHT_FILES) and all(
        (folder / 'dino' / name).is_file() for name in DINO_FILES
    )


def fetch(folder: Path) -> None:
    """
    The weights, from Hugging Face, into `folder`; about 1.7 GB the first
    time. How much of each file has arrived is reported every second, read
    off the part-file the download writes, so the app can show it.
    """
    import threading

    from huggingface_hub import get_hf_file_metadata, hf_hub_download, hf_hub_url

    folder.mkdir(parents=True, exist_ok=True)
    for repo, name, into in [(TRIPOSR, n, folder) for n in WEIGHT_FILES] + [(DINO, n, folder / 'dino') for n in DINO_FILES]:
        if (into / name).is_file():
            continue
        total = get_hf_file_metadata(hf_hub_url(repo_id=repo, filename=name)).size or 0
        failure: list = []

        def download():
            try:
                hf_hub_download(repo_id=repo, filename=name, local_dir=str(into))
            except Exception as error:  # reported below, from the main thread
                failure.append(error)

        worker = threading.Thread(target=download, daemon=True)
        worker.start()
        partial = into / '.cache' / 'huggingface' / 'download'
        while worker.is_alive():
            arrived = sum(p.stat().st_size for p in partial.rglob('*.incomplete')) if partial.is_dir() else 0
            say('step', step='fetch', file=name, bytes=arrived, total=total)
            worker.join(1.0)
        if failure:
            raise failure[0]
        say('step', step='fetch', file=name, bytes=total, total=total)
    if not weights_ready(folder):
        raise RuntimeError('The weights did not all arrive.')
    say('done', weights=str(folder))


def load_model(folder: Path):
    import torch
    from tsr.system import TSR

    model = TSR.from_pretrained(
        str(folder), config_name='config.yaml', weight_name='model.ckpt', tokenizer_dir=str(folder / 'dino')
    )
    model.renderer.set_chunk_size(8192)
    model.eval()
    torch.set_grad_enabled(False)
    return model


def prepare(path: Path):
    """The cut-out on mid grey, the product filling FOREGROUND of a 512-pixel square."""
    import numpy as np
    from PIL import Image

    image = Image.open(path).convert('RGBA')
    pixels = np.asarray(image).astype(np.float32) / 255
    alpha = pixels[..., 3]
    ys, xs = np.nonzero(alpha > 0.5)
    if len(xs) == 0:
        raise ValueError('The cut-out is empty.')
    crop = pixels[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    side = int(round(max(crop.shape[0], crop.shape[1]) / FOREGROUND))
    canvas = np.full((side, side, 3), BACKGROUND, np.float32)
    top = (side - crop.shape[0]) // 2
    left = (side - crop.shape[1]) // 2
    a = crop[..., 3:4]
    canvas[top : top + crop.shape[0], left : left + crop.shape[1]] = crop[..., :3] * a + BACKGROUND * (1 - a)
    return Image.fromarray((canvas * 255).round().astype(np.uint8)).resize((512, 512), Image.LANCZOS)


def straighten(mesh, width: float, depth: float):
    """
    Turns the mesh as the module's docstring says: its tightest box's axes, up
    nearest z, width along x, front towards +z, on y = 0 and centred.
    """
    import numpy as np
    import trimesh

    to_box, _extents = trimesh.bounds.oriented_bounds(mesh)
    # The box's axes in the mesh's own frame: the rows of to_box's rotation.
    axes = np.asarray(to_box[:3, :3])
    up_index = int(np.argmax(np.abs(axes @ np.array([0.0, 0.0, 1.0]))))
    up = axes[up_index] * np.sign(axes[up_index] @ np.array([0.0, 0.0, 1.0]))
    across = [axes[i] for i in range(3) if i != up_index]

    # How far the mesh reaches along each axis across: the width runs along
    # the longer one when the item is wider than deep, and the front faces
    # along the other.
    vertices = np.asarray(mesh.vertices)
    spans = [float(np.ptp(vertices @ axis)) for axis in across]
    longer = int(np.argmax(spans))
    front = across[1 - longer] if width >= depth else across[longer]
    # The camera stood on +x: the front is whichever way faces it.
    if front @ np.array([1.0, 0.0, 0.0]) < 0:
        front = -front
    # A right-handed frame: x (the width) = y (up) x z (the front).
    width_axis = np.cross(up, front)
    rotation = np.stack([width_axis, up, front])  # rows: new x, y, z in old coordinates

    turned = vertices @ rotation.T
    low = turned.min(axis=0)
    high = turned.max(axis=0)
    centre = (low + high) / 2
    turned -= np.array([centre[0], low[1], centre[2]])

    result = trimesh.Trimesh(vertices=turned, faces=np.asarray(mesh.faces), vertex_colors=mesh.visual.vertex_colors, process=False)
    # Faces wound outward, so the outside is the side that is lit.
    if result.volume < 0:
        result.invert()
    return result


def make(args) -> None:
    folder = Path(args.weights)
    if not weights_ready(folder):
        raise RuntimeError('The model is not on this computer yet: fetch it first.')
    started = time.time()
    say('step', step='load')
    model = load_model(folder)
    say('step', step='prepare')
    image = prepare(Path(args.input))
    say('step', step='reconstruct')
    scene_codes = model([image], device='cpu')
    say('step', step='mesh')
    mesh = model.extract_mesh(scene_codes, resolution=args.resolution)[0]
    if len(mesh.faces) == 0:
        raise RuntimeError('Nothing solid was found in the picture.')
    say('step', step='straighten')
    mesh = straighten(mesh, args.width, args.depth)
    clean = True
    version = None
    if args.style == 'outline':
        from PIL import Image

        from outline import VERSION, confident, stylise

        version = VERSION

        say('step', step='outline')
        # Coloured from the cut-out itself: the reconstruction's own colours come out dimmed.
        mesh = stylise(mesh, args.form, Image.open(args.input))
        # A turned thing, a case or a box is clean by its making; anything else, if few faces will do.
        clean = args.form != 'general' or confident(mesh)
    say('step', step='write')
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix('.tmp')
    mesh.export(str(temporary), file_type='glb')
    os.replace(temporary, output)
    say(
        'done',
        file=str(output),
        vertices=int(len(mesh.vertices)),
        faces=int(len(mesh.faces)),
        size=[round(float(v), 4) for v in mesh.extents],
        style=args.style,
        version=version,
        confident=clean,
        seconds=round(time.time() - started, 1),
    )


def inspect() -> None:
    """Loads everything a model needs, short of the weights: the build's own check."""
    import numpy  # noqa: F401
    import skimage.measure  # noqa: F401
    import torch
    import transformers  # noqa: F401
    import trimesh  # noqa: F401
    import manifold3d  # noqa: F401
    from outline import stylise  # noqa: F401
    from tsr.system import TSR  # noqa: F401

    say('done', torch=torch.__version__, threads=torch.get_num_threads())


def main() -> None:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('inspect')
    fetching = commands.add_parser('fetch')
    fetching.add_argument('--weights', required=True)
    making = commands.add_parser('make')
    making.add_argument('--weights', required=True)
    making.add_argument('--input', required=True)
    making.add_argument('--output', required=True)
    making.add_argument('--width', type=float, required=True)
    making.add_argument('--depth', type=float, required=True)
    making.add_argument('--resolution', type=int, default=160)
    making.add_argument('--style', choices=['outline', 'reconstruction'], default='outline')
    making.add_argument('--form', choices=['general', 'case', 'box', 'round'], default='general')
    args = parser.parse_args()
    try:
        if args.command == 'inspect':
            inspect()
        elif args.command == 'fetch':
            fetch(Path(args.weights))
        else:
            make(args)
    except Exception as error:  # reported, not raised: the app reads stdout
        say('error', message=f'{type(error).__name__}: {error}')
        sys.exit(1)


if __name__ == '__main__':
    main()
