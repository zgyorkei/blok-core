"""
What a frozen Python tool, the floor plan tool or the 3D model tool, is made
of, for the third-party notices.

PyInstaller records every file it put into the tool in its work folder's
tables of contents. Each file is traced back to the Python package that
installed it, read from the build environment's own package records, and
each package found contributes its licence and notice files. The Python
runtime the tool carries is credited from that Python's own LICENSE.txt.
Anything that cannot be traced is listed, not dropped.

    python plan-tools-notices.py <PyInstaller work folder> <out.json>

Run by blok-core's build/build-tools.mjs after a freeze, with FLOORPLAN_STEPS
naming the app's step folders; build/third-party-notices.mjs turns the result
into text.
"""

import ast
import json
import os
import re
import sys
from importlib import metadata
from pathlib import Path

LICENCE_NAME = re.compile(r'^(licen[cs]e|copying|notice|third[-_]?party[-_]?notices?|thirdpartynotices)([-_.].*)?$', re.I)
TOC_NAMES = ('Analysis-00.toc', 'PYZ-00.toc', 'COLLECT-00.toc')
# The library's Python tools and the app's step folders, whose files in a
# freeze are their own.
TOOLS = [(Path(__file__).resolve().parent.parent / 'python').resolve()] + [
    Path(f.strip()).resolve() for f in os.environ.get('FLOORPLAN_STEPS', '').split(os.pathsep) if f.strip()
]


def collected_sources(work: Path) -> set[Path]:
    """Every source file the freeze took in: (name, source path, type) entries, wherever they sit."""
    found: set[Path] = set()

    def walk(node):
        if isinstance(node, (list, tuple)):
            if len(node) == 3 and all(isinstance(part, str) for part in node) and (':\\' in node[1] or node[1].startswith('/')):
                found.add(Path(node[1]))
            else:
                for child in node:
                    walk(child)

    for toc in work.rglob('*.toc'):
        if toc.name in TOC_NAMES:
            walk(ast.literal_eval(toc.read_text(encoding='utf-8')))
    return found


def key(path: Path) -> str:
    return str(path).lower().replace('/', '\\')


def summary_licence(dist: metadata.Distribution) -> str:
    meta = dist.metadata
    expression = meta.get('License-Expression')
    if expression:
        return expression
    field = (meta.get('License') or '').strip()
    # Some packages put the whole text in this field; then it is not a name.
    if field and len(field) <= 80 and '\n' not in field:
        return field
    classifiers = [c.split('::')[-1].strip() for c in meta.get_all('Classifier') or [] if c.startswith('License ::')]
    return '; '.join(classifiers) or 'see licence text'


def homepage(dist: metadata.Distribution) -> str:
    meta = dist.metadata
    if meta.get('Home-page'):
        return meta['Home-page']
    for url in meta.get_all('Project-URL') or []:
        label, _, link = url.partition(',')
        if label.strip().lower() in ('homepage', 'home', 'source', 'repository', 'source code'):
            return link.strip()
    return ''


def licence_files(dist: metadata.Distribution) -> list[dict]:
    texts, seen = [], set()
    for file in dist.files or []:
        if not LICENCE_NAME.match(Path(str(file)).name):
            continue
        location = Path(dist.locate_file(file))
        if not location.is_file():
            continue
        text = location.read_text(encoding='utf-8', errors='replace').strip()
        if text and text not in seen:
            seen.add(text)
            texts.append({'path': str(file).replace('\\', '/'), 'text': text})
    return texts


def main(work_dir: str, out_path: str) -> None:
    work = Path(work_dir)
    sources = collected_sources(work)

    # The environment that did the freeze, found from the files it froze.
    site_dirs = sorted({Path(*p.parts[: [s.lower() for s in p.parts].index('site-packages') + 1])
                        for p in sources if 'site-packages' in [s.lower() for s in p.parts]})
    owner: dict[str, metadata.Distribution] = {}
    for site in site_dirs:
        for dist in metadata.distributions(path=[str(site)]):
            for file in dist.files or []:
                owner[key(Path(dist.locate_file(file)).resolve())] = dist

    used: dict[str, metadata.Distribution] = {}
    runtime: set[Path] = set()
    msvc: set[str] = set()
    unmapped: list[str] = []
    for source in sorted(sources):
        dist = owner.get(key(source.resolve()))
        if dist:
            used[dist.metadata['Name'].lower()] = dist
            continue
        parts = [s.lower() for s in source.parts]
        if re.match(r'(vcruntime|msvcp|concrt|vccorlib)\d+(_[a-z0-9_]+)?\.dll$', source.name, re.I):
            msvc.add(source.name.lower())  # Microsoft's C++ runtime, which Python is built against
        elif 'site-packages' not in parts and ('lib' in parts or 'dlls' in parts or re.match(r'python\d+\.dll$', source.name, re.I)):
            runtime.add(source)
        elif 'work-' in str(source) or source.suffix.lower() in ('.exe', '.pkg'):
            continue  # the build's own products
        elif any(source.resolve().is_relative_to(own) for own in TOOLS):
            continue  # the tool's own source, credited by third-party-notices.mjs where it is others'
        else:
            unmapped.append(str(source))

    python = None
    if runtime:
        sample = next(iter(runtime))
        parts = [s.lower() for s in sample.parts]
        cut = next((i for i, s in enumerate(parts) if s in ('lib', 'dlls')), len(parts) - 1)
        base = Path(*sample.parts[:cut])
        version = next((m for p in runtime if (m := re.match(r'python(\d)(\d+)\.dll$', p.name, re.I))), None)
        licence = base / 'LICENSE.txt'
        python = {
            'name': 'Python',
            'version': f'{version[1]}.{version[2]}' if version else '',
            'license': 'PSF-2.0',
            'homepage': 'https://www.python.org',
            'files': [{'path': 'LICENSE.txt', 'text': licence.read_text(encoding='utf-8', errors='replace').strip()}] if licence.is_file() else [],
        }

    packages = [
        {
            'name': dist.metadata['Name'],
            'version': dist.version,
            'license': summary_licence(dist),
            'homepage': homepage(dist),
            'files': licence_files(dist),
        }
        for _, dist in sorted(used.items())
    ]
    document = {'python': python, 'msvcRuntime': sorted(msvc), 'packages': packages, 'unmapped': unmapped}
    Path(out_path).write_text(json.dumps(document, indent=1, ensure_ascii=False), encoding='utf-8')
    print(f'plan-tools-notices: {len(packages)} packages, python {python["version"] if python else "?"}, {len(unmapped)} files not traced')


if __name__ == '__main__':
    main(*sys.argv[1:3])
