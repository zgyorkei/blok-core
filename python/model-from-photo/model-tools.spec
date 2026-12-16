# PyInstaller spec for the tool as the desktop app ships it: one folder,
# model-tools/model-tools.exe, run as `model-tools.exe inspect|fetch|make ...`.
# Built by scripts/build-tools.mjs. The weights are not in it: the app fetches
# them on first use.
import os

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

here = os.path.abspath(SPECPATH)
# TripoSR names its parts in its config and loads them by name at run time.
tsr_parts = collect_submodules('tsr')
# scikit-image's marching cubes, and the scipy parts it loads by name.
scipy_parts = [m for package in ('scipy._external', 'scipy._lib', 'scipy.ndimage', 'scipy.special', 'scipy.spatial') for m in collect_submodules(package)
               if '.tests' not in m]
# transformers checks its own and its dependencies' versions from their metadata.
metadata = [entry for name in ('transformers', 'tokenizers', 'huggingface_hub', 'safetensors', 'torch', 'numpy', 'tqdm', 'regex', 'requests',
                               'packaging', 'filelock', 'pyyaml') for entry in copy_metadata(name)]

a = Analysis(
    [os.path.join(here, 'model.py')],
    pathex=[here],
    datas=collect_data_files('trimesh') + metadata,
    hiddenimports=tsr_parts + scipy_parts + ['skimage.measure', 'transformers.models.vit.modeling_vit', 'omegaconf', 'einops', 'PIL.Image',
                                             # the simplified models: outline.py, imported when a model is made
                                             'outline', 'manifold3d'],
    excludes=['tkinter', 'matplotlib', 'IPython', 'pytest', 'pandas', 'dask', 'pooch', 'tests', 'cv2', 'tensorflow', 'jax', 'flax',
              'torchvision', 'torchaudio', 'onnxruntime', 'rembg', 'gradio'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='model-tools', console=True, upx=False,
          options=[('X utf8', None, 'OPTION')])
coll = COLLECT(exe, a.binaries, a.datas, name='model-tools', upx=False)
