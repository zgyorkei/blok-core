# PyInstaller spec for the tool as the desktop app ships it: one folder,
# plan-tools/plan-tools.exe, run as `plan-tools.exe inspect|derive ...`.
# Built by blok-core's build/build-tools.mjs, with FLOORPLAN_STEPS naming the
# app's own step folders (runner.py): their modules are bundled beside the
# library's, so the frozen tool finds their *_steps.py where it finds its own.
import os

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

here = os.path.abspath(SPECPATH)
# scikit-image's skeletonize pulls in scipy, which loads parts of itself by
# name at run time, newer than PyInstaller's own hooks for it know about.
scipy_parts = [m for package in ('scipy._external', 'scipy._lib', 'scipy.ndimage', 'scipy.special') for m in collect_submodules(package)
               if '.tests' not in m]
# RapidOCR loads its inference engine by name, and reads its settings and
# models from its own folder: ONNX Runtime's engine only, the models with it.
other_engines = ('.mnn', '.openvino', '.paddle', '.pytorch', '.tensorrt')
ocr_parts = [m for m in collect_submodules('rapidocr') if not any(e in m for e in other_engines)]
ocr_data = [(src, dest) for src, dest in collect_data_files('rapidocr') if 'pytorch' not in dest]
# ezdxf, for an app's steps that read CAD drawings, registers its entities and loads its fonts' metrics by name: all of it but the add-ons,
# which want Qt or matplotlib and are not used.
dxf_parts = [m for m in collect_submodules('ezdxf') if not m.startswith('ezdxf.addons')]
dxf_data = collect_data_files('ezdxf')
# The steps run as scripts, from where the bundle unpacks them, as they do
# from the command line; the modules they share are importable as well. Every
# module of the library's and the app's step folders, as runner.fingerprint
# counts them: not job.py, a test or a fixture. The library's first, as there.
folders = [here] + [f.strip() for f in os.environ.get('FLOORPLAN_STEPS', '').split(os.pathsep) if f.strip() and os.path.isdir(f.strip())]
files = {}
for folder in folders:
    for name in sorted(os.listdir(folder)):
        if name.endswith('.py') and not name.startswith('test_') and not name.endswith('_fixture.py') and name != 'job.py':
            files.setdefault(name, os.path.join(folder, name))

a = Analysis(
    [os.path.join(here, 'job.py')],
    pathex=folders,
    datas=[(path, '.') for path in files.values()] + ocr_data + dxf_data,
    hiddenimports=[name[:-3] for name in files] + ['xml.parsers.expat', 'itertools', 'unicodedata', 'datetime', 'hashlib',
                   'shapely.geometry', 'shapely.ops', 'skimage.morphology', 'PIL.ImageDraw', 'PIL.ImageFont',
                   'onnxruntime', 'colorlog', 'omegaconf', 'yaml', 'pyclipper'] + scipy_parts + ocr_parts + dxf_parts,
    excludes=['tkinter', 'matplotlib', 'IPython', 'pytest', 'pandas', 'dask', 'pooch', 'tests', 'torch', 'paddle', 'openvino', 'tensorrt', 'MNN'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='plan-tools', console=True, upx=False,
          # UTF-8 throughout, as -X utf8 gives the steps from the command line.
          options=[('X utf8', None, 'OPTION')])
coll = COLLECT(exe, a.binaries, a.datas, name='plan-tools', upx=False)
