"""The tool as the app runs it: one command for what is in some PDFs, one for
deriving a flat's plan from them, reported on stdout in JSON lines. An app adds
commands of its own (blok.ai's `site`, for site plans) from its step folders:
see runner.py.

  job.py inspect <a.pdf> [<b.pdf> ...]
      {"event": "document", "document": {...}} for each, then {"event": "done"}.
  job.py derive <spec.json>
      {"event": "step", ...}, {"event": "log", ...} as it goes, then
      {"event": "done", "result": "<dir>/result.json"}, or {"event": "error", ...}.

The spec names the work folder, the flat, the floor plan sheet, and any
revised architectural sheets and trade sheets:

  {"workDir": "...", "flat": "A12",
   "floorPlan": {"pdf": "...", "page": 1, "sheet": "A-101"},
   "revisions": [{"pdf": "...", "page": 1, "sheet": "A12 revised plans"}],
   "trades": [{"pdf": "...", "basePage": 1, "pages": {"2": "electrical", "3": "mechanical"}}]}
"""
import json
import os
import re
import shutil
import sys
import time
import traceback


def _bundled():
    """Never called. The frozen tool bundles what the steps import, and naming them here is what makes the bundler,
    which reads imports wherever they are, take them; inside a function, a command that needs few of them, such as
    `inspect` or an app's own, does not load them all to start. ezdxf is for an app's steps that read CAD drawings."""
    import cv2  # noqa: F401
    import ezdxf  # noqa: F401
    import numpy  # noqa: F401
    import PIL.Image  # noqa: F401
    import pymupdf  # noqa: F401
    import shapely.geometry  # noqa: F401
    import shapely.ops  # noqa: F401
    import skimage.morphology  # noqa: F401


HERE = getattr(sys, '_MEIPASS', None) or os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import runner  # noqa: E402
from runner import StepError, emit, fingerprint  # noqa: E402

TRADE_LAYERS = {'electrical', 'mechanical'}


def makeup_of_flat(base):
    """What a floor plan sheet is made of, for a report: its page, its layers and what each was read as, how many
    texts. No coordinates and none of its texts."""
    def load(name):
        try:
            return json.load(open(os.path.join(base, name), encoding='utf-8'))
        except (OSError, ValueError):
            return None
    source = load('source.json') or {}
    texts = load('text.json')
    return {
        'page': source.get('page'),
        'sheet': source.get('sheet'),
        'layers': load('layers.json') or [],
        'texts': len(texts) if isinstance(texts, list) else None,
        'keyplan': os.path.exists(os.path.join(base, 'keyplan.json')),
        'drawingsMB': round(os.path.getsize(os.path.join(base, 'drawings.json')) / 1048576, 1) if os.path.exists(os.path.join(base, 'drawings.json')) else None,
    }


def inspect(paths):
    import inspect_documents
    for path in paths:
        emit('document', document=inspect_documents.inspect(path))
    emit('done')


def prepare_page(pdf, page, out, kind):
    """A page the tool cannot read as it is, readied for a person to say what is what."""
    import prepare
    import scan
    with runner.captured('prepare'):
        data = prepare.prepare_vector(pdf, int(page), out) if kind == 'vector' else scan.prepare_scan(pdf, int(page), out)
    emit('prepared', data=data)
    emit('done')


def find_walls(out, m_per_px):
    import scan
    with runner.captured('walls'):
        file = scan.detect_walls(out, float(m_per_px))
    emit('walls', file=file)
    emit('done')


def read_page(out):
    """A prepared scan's text, read on this computer: room labels and the scale, to suggest."""
    import ocr
    with runner.captured('read'):
        data = ocr.read(out)
    emit('read', data=data)
    emit('done')


def trial(out, choices_path):
    """The prepared page, with the person's choices, traced as far as the rooms: to see whether they close."""
    import prepare
    import scan
    choices = json.load(open(choices_path, encoding='utf-8'))
    info = json.load(open(os.path.join(out, 'prepare.json'), encoding='utf-8'))
    flat = choices.get('flat') or ''
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,20}', flat):
        raise StepError('Give the flat a code of letters and digits: it names its rooms.')
    dest = os.path.join(out, 'ready')
    shutil.rmtree(dest, ignore_errors=True)
    with runner.captured('trial'):
        if info['kind'] == 'vector':
            prepare.apply_vector(out, choices, dest)
        else:
            scan.synthesize(out, choices, dest)
    runner.derive_flat(dest, flat, 150, 'trial')
    derived = json.load(open(os.path.join(dest, f'{flat}-derived.json'), encoding='utf-8'))
    stages = json.load(open(os.path.join(dest, f'{flat}-stages', 'stages.json'), encoding='utf-8'))
    emit('trial',
         rooms=[{'code': r['code'], 'name': r['name'], 'stated': r['stated'], 'derived': r['derived'], 'leaked': bool(r.get('leaked'))}
                for r in derived['rooms']],
         doors=len(derived.get('doors', [])),
         pictures={s['id']: s['imageFile'] for s in stages if s.get('imageFile')})
    emit('done')


def derive(spec_path):
    spec = json.load(open(spec_path, encoding='utf-8'))
    work, flat = spec['workDir'], spec['flat']
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,20}', flat):
        raise StepError(f'"{flat}" is not a flat code this tool can name files after.')
    base = os.path.join(work, 'plan')
    os.makedirs(base, exist_ok=True)
    floor = spec['floorPlan']
    trades = spec.get('trades') or []
    revisions = spec.get('revisions') or []
    steps = [('survey', 'Reading the prepared floor plan sheet' if floor.get('prepared') else 'Reading the floor plan sheet'),
             ('derive', 'Tracing the rooms and walls'),
             ('build', 'Building the plan: walls, doors, windows, fittings, dimensions')]
    steps += [(f'trade-{i}', f"Adding the {' and '.join(sorted(set(t['pages'].values())))} sheet from {os.path.basename(t['pdf'])}")
              for i, t in enumerate(trades)]
    steps += [(f'revision-{i}', f"Comparing the revised sheet {os.path.basename(r['pdf'])}, page {r['page']}") for i, r in enumerate(revisions)]
    started = time.time()

    def step(n):
        key, title = steps[n]
        emit('step', step=key, title=title, index=n + 1, count=len(steps), elapsed=round(time.time() - started, 1))
        return key

    key = step(0)
    if floor.get('prepared'):
        # Prepared by hand, or traced from a scan: the sheet as the steps read
        # one is ready, with what it was prepared from to picture it over.
        for name in ('text.json', 'drawings.json', 'source.json', 'fixtures.json', 'layers.json', 'keyplan.json'):
            if os.path.exists(os.path.join(floor['prepared'], name)):
                shutil.copyfile(os.path.join(floor['prepared'], name), os.path.join(base, name))
    else:
        runner.run_script('survey.py', [floor['pdf'], base, floor.get('page', 1), floor.get('sheet') or ''], key)
    key = step(1)
    runner.derive_flat(base, flat, 150, key)
    key = step(2)
    runner.run_script('build_plan.py', [base, flat, floor.get('sheet') or os.path.splitext(os.path.basename(floor['pdf']))[0]], key)
    import scan
    marked = scan.add_fixtures(base, flat)
    if marked:
        emit('log', step=key, text=f'{marked} fittings marked by hand put into the plan')

    for i, trade in enumerate(trades):
        key = step(3 + i)
        layers = sorted(trade['pages'].items(), key=lambda kv: int(kv[0]))
        if any(layer not in TRADE_LAYERS for _, layer in layers):
            raise StepError('A trade sheet is either electrical or mechanical.', key)
        runner.run_script('services.py', [trade['pdf'], base, flat, trade['basePage']] + [f'{page}={layer}' for page, layer in layers], key)

    results = []
    for i, revision in enumerate(revisions):
        key = step(3 + len(trades) + i)
        out = os.path.join(work, f'revision-{i + 1}')
        runner.run_script('revise.py', [base, flat, revision['pdf'], revision['page'], out, 12 + i,
                                        revision.get('sheet') or os.path.splitext(os.path.basename(revision['pdf']))[0]], key)
        results.append(json.load(open(os.path.join(out, 'revision.json'), encoding='utf-8')))

    plan = json.load(open(os.path.join(base, f'{flat}-plan.json'), encoding='utf-8'))
    derived = json.load(open(os.path.join(base, f'{flat}-derived.json'), encoding='utf-8'))
    # Every stage, the trade sheets' and revisions' too, in the plan.
    index = os.path.join(base, f'{flat}-stages', 'stages.json')
    if os.path.exists(index):
        plan.setdefault('source', {})['stages'] = json.load(open(index, encoding='utf-8'))
    warnings = []
    for r in derived['rooms']:
        if r.get('leaked'):
            warnings.append(f"{r['code']} {r['name']} could not be traced: its fill ran out of the room through a gap in "
                            'the drawing, so its outline is only approximate.')
        elif r.get('stated') and abs(r['derived'] - r['stated']) / r['stated'] > 0.05:
            warnings.append(f"{r['code']} {r['name']} traces at {r['derived']:.2f} m² against the {r['stated']:.2f} m² its "
                            'label states: more than 5% apart.')
    for result in results:
        warnings += result['warnings']
    result = {
        'flat': flat,
        'plan': plan,
        'stagesDir': os.path.join(base, f'{flat}-stages'),
        'rooms': [{'code': r['code'], 'name': r['name'], 'stated': r['stated'], 'derived': r['derived'], 'leaked': bool(r.get('leaked'))}
                  for r in derived['rooms']],
        'revisions': results,
        'warnings': warnings,
        'seconds': round(time.time() - started, 1),
        'tool': fingerprint(),
        'makeup': makeup_of_flat(base),
    }
    path = os.path.join(work, 'result.json')
    json.dump(result, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
    emit('done', result=path, seconds=result['seconds'])


runner.register_command('inspect', None, lambda args: inspect(args), 'inspect <pdf>...')
runner.register_command('derive', 1, lambda args: derive(*args), 'derive <spec.json>')
runner.register_command('prepare', 4, lambda args: prepare_page(*args), 'prepare <pdf> <page> <dir> vector|scan')
runner.register_command('walls', 2, lambda args: find_walls(*args), 'walls <dir> <metres per pixel>')
runner.register_command('read', 1, lambda args: read_page(*args), 'read <dir>')
runner.register_command('trial', 2, lambda args: trial(*args), 'trial <dir> <choices.json>')


def main(argv):
    try:
        runner.load_steps()
    except Exception as error:  # noqa: BLE001 - an app's steps that do not load, reported rather than lost
        emit('error', message=f"The app's steps could not be loaded: {type(error).__name__}: {error}", trace=traceback.format_exc())
        return 1
    command = runner.COMMANDS.get(argv[0]) if argv else None
    if not command or (command[0] is not None and len(argv) - 1 != command[0]):
        emit('error', message='usage: job.py ' + ' | '.join(usage for _, _, usage in runner.COMMANDS.values()))
        return 2
    try:
        command[1](argv[1:])
        return 0
    except StepError as error:
        emit('error', step=error.step, message=str(error))
    except Exception as error:  # noqa: BLE001 - reported, with its trace, rather than lost
        emit('error', message=f'The tool failed: {type(error).__name__}: {error}', trace=traceback.format_exc())
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
