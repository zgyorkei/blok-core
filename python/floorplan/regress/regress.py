"""The regression set: drawings the tool has read, generalized so nothing says which drawing each is, with the
reading accepted for each. A change to the tool is checked against all of them: what it reads of each must stay as
accepted, unless the change means to change it, and then the new reading is accepted with why.

  npm run regress                          every case, read again and compared with its accepted reading
  npm run regress -- run <case> ...        those cases only
  npm run regress -- accept <case> "why"   the reading now taken as the case's accepted one
  npm run regress -- add-flat <pdf> <page> <flat> <case> "what it is"
  and an app's own commands (blok.ai's add-site <dxf or dwg> <case> "what it is")

A case is read as the app reads a drawing, through job.py: a flat's from its survey, as a page prepared beforehand
is. Adding a case reads the drawing itself, generalizes it (flatcase.py), reads the generalized case, and checks the
two readings agree before the case is written. The words the case keeps of the drawing are listed to look over: a
case must not say which drawing it is.

Cases are in cases/<name>: case.json (what it is, when its reading was accepted and why), its inputs, and
expected.json.gz. The library's own are here; an app's are in each of its step folders (FLOORPLAN_STEPS, see
runner.py) under regress/cases, and a case added from an app goes there, never into the library. An app's
regress/*_cases.py adds its own kinds of case (register_kind) and commands (register_command). Work folders are in
the app's regress/work (else here, in work/), which git leaves out.
"""
import datetime
import json
import os
import re
import shutil
import subprocess
import sys

REGRESS = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.dirname(REGRESS)
NAME = re.compile(r'^[a-z0-9][a-z0-9-]{1,60}$')
# An app's *_cases.py imports this module as regress: the one running, not a second copy with registries of its own.
sys.modules.setdefault('regress', sys.modules[__name__])
sys.path.insert(0, REGRESS)
sys.path.insert(0, TOOL)
import compare  # noqa: E402
import flatcase  # noqa: E402
import runner  # noqa: E402

# The app's step folders (FLOORPLAN_STEPS), those with a regress folder: their cases, and where new ones go.
APPS = [os.path.join(folder, 'regress') for folder in runner.step_folders()[1:] if os.path.isdir(os.path.join(folder, 'regress'))]
for folder in runner.step_folders()[1:]:
    if folder not in sys.path:
        sys.path.append(folder)
OWN = APPS[0] if APPS else REGRESS
ROOTS = [os.path.join(REGRESS, 'cases')] + [os.path.join(app, 'cases') for app in APPS]
CASES = os.path.join(OWN, 'cases')
WORK = os.path.join(OWN, 'work')
# Kinds of case: kind -> read(folder, case, work), what the code reads of a case now. Commands: name -> (arity, run, usage).
KINDS = {}
COMMANDS = {}


def register_kind(kind, read):
    """A kind of case an app reads (a site plan's, say): read(folder, case, work) returns what the code reads of it now."""
    if kind in KINDS:
        raise ValueError(f'The kind of case {kind} is registered twice.')
    KINDS[kind] = read


def register_command(name, arity, run, usage):
    """A command of the harness's, as npm run regress -- <name> ...: `arity` arguments, run(*args), its usage line."""
    if name in COMMANDS:
        raise ValueError(f'The command {name} is registered twice.')
    COMMANDS[name] = (arity, run, usage)


def case_folder(name):
    """Where a case is: the library's cases or an app's."""
    for root in ROOTS:
        folder = os.path.join(root, name)
        if os.path.exists(os.path.join(folder, 'case.json')):
            return folder
    return os.path.join(CASES, name)


def tool(args, work):
    """job.py with these arguments, as the app runs it: its done event, or SystemExit with its error."""
    os.makedirs(work, exist_ok=True)
    run = subprocess.run([sys.executable, '-I', '-X', 'utf8', os.path.join(TOOL, 'job.py'), *args], capture_output=True, text=True,
                         encoding='utf-8', errors='replace')
    events = []
    for line in run.stdout.splitlines():
        try:
            events.append(json.loads(line))
        except ValueError:
            pass
    done = next((e for e in events if e.get('event') == 'done'), None)
    if not done:
        failure = next((e for e in events if e.get('event') == 'error'), {})
        raise SystemExit(f"job.py {args[0]} failed: {failure.get('message') or run.stderr.strip()[-500:]}\n{failure.get('trace', '')}")
    return done


def write_spec(work, spec):
    os.makedirs(work, exist_ok=True)
    path = os.path.join(work, 'spec.json')
    json.dump(spec, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
    return path


def read_flat(pdf, page, flat, work):
    """A flat's sheet read as the app reads it: (result, the survey's folder)."""
    # The sheet named as the app names it (electron/planDocuments.cjs): the file's name up to its first "_".
    sheet = os.path.splitext(os.path.basename(pdf))[0].split('_')[0].strip()
    spec = write_spec(work, {'workDir': work, 'flat': flat, 'floorPlan': {'pdf': os.path.abspath(pdf), 'page': int(page), 'sheet': sheet},
                             'revisions': [], 'trades': []})
    done = tool(['derive', spec], work)
    return json.load(open(done['result'], encoding='utf-8')), os.path.join(work, 'plan')


def reading_of_flat(result):
    return {'plan': result['plan'], 'rooms': result['rooms'], 'warnings': result['warnings']}


def read_flat_case(folder, case, work):
    """A flat's case read again: its survey, as a page prepared beforehand, derived."""
    prepared = os.path.join(work, 'prepared')
    os.makedirs(prepared)
    for file in os.listdir(folder):
        if file.endswith('.json.gz') and file != 'expected.json.gz':
            json.dump(flatcase.read_gz(os.path.join(folder, file)), open(os.path.join(prepared, file[:-3]), 'w', encoding='utf-8'),
                      ensure_ascii=False)
    run = os.path.join(work, 'run')
    spec = write_spec(run, {'workDir': run, 'flat': case['flat'],
                            'floorPlan': {'pdf': '', 'page': 1, 'sheet': 'SHEET-1', 'prepared': prepared}, 'revisions': [], 'trades': []})
    done = tool(['derive', spec], run)
    return reading_of_flat(json.load(open(done['result'], encoding='utf-8')))


def read_case(name):
    """What the code reads of a case now."""
    folder = case_folder(name)
    case = json.load(open(os.path.join(folder, 'case.json'), encoding='utf-8'))
    work = os.path.join(WORK, name)
    shutil.rmtree(work, ignore_errors=True)
    read = KINDS.get(case['kind'])
    if not read:
        raise SystemExit(f"{name} is a {case['kind']} case, and nothing here reads that kind (an app's regress/*_cases.py adds it).")
    os.makedirs(work, exist_ok=True)
    return case, read(folder, case, work)


def cases(names=None):
    found = sorted({n for root in ROOTS if os.path.isdir(root) for n in os.listdir(root) if os.path.exists(os.path.join(root, n, 'case.json'))})
    if names:
        missing = [n for n in names if n not in found]
        if missing:
            raise SystemExit(f"No such case: {', '.join(missing)}. The cases: {', '.join(found)}.")
        return names
    return found


def run(names):
    failed = 0
    for name in cases(names):
        started = datetime.datetime.now()
        try:
            case, now = read_case(name)
        except SystemExit as error:
            print(f'FAIL  {name}: it could not be read: {error}')
            failed += 1
            continue
        expected = flatcase.read_gz(os.path.join(case_folder(name), 'expected.json.gz'))
        differences = compare.diff(expected, now)
        seconds = (datetime.datetime.now() - started).total_seconds()
        if differences:
            failed += 1
            print(f'FAIL  {name} ({case["kind"]}, {seconds:.0f} s): the reading differs from the one accepted')
            print('\n'.join('      ' + line for line in compare.summary(differences)))
        else:
            print(f'ok    {name} ({case["kind"]}, {seconds:.0f} s)')
    print(f'\n{failed} of {len(cases(names))} case(s) differ' if failed else f'\nall {len(cases(names))} case(s) read as accepted')
    return 1 if failed else 0


def write_case(name, case, reading, why):
    today = datetime.date.today().isoformat()
    case = {**case, 'accepted': {'on': today, 'why': why}, 'history': case.get('history', []) + [{'on': today, 'why': why}]}
    folder = case_folder(name)
    json.dump(case, open(os.path.join(folder, 'case.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    flatcase.write_gz(os.path.join(folder, 'expected.json.gz'), reading)


def accept(name, why):
    if not why:
        raise SystemExit('Say why the new reading is the right one: it is kept with the case.')
    case, now = read_case(name)
    expected = flatcase.read_gz(os.path.join(case_folder(name), 'expected.json.gz'))
    print('\n'.join(compare.summary(compare.diff(expected, now))))
    write_case(name, case, now, why)
    print(f'{name}: the reading now accepted.')
    return 0


def new_case(name):
    if not NAME.match(name):
        raise SystemExit('A case is named in lower-case letters, digits and hyphens, and says nothing of the drawing: "flat-two-bedroom-terrace".')
    target = os.path.join(CASES, name)
    if os.path.exists(target) or os.path.exists(os.path.join(case_folder(name), 'case.json')):
        raise SystemExit(f'There is a case {name} already.')
    return target


def review(name, words, layers=None):
    """What the case keeps of the drawing's words, written beside its work folder to look over."""
    path = os.path.join(WORK, name, 'words to look over.txt')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    lines = ['Words the case keeps of the drawing. None may say which drawing, building, place, firm or person it is;',
             'if one does, delete the case, and add it again with that word left out (or change how it is generalized).', ''] + words
    if layers:
        lines += ['', 'Its layers:'] + layers
    open(path, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print(f'{len(words)} word(s) kept{f" and {len(layers)} layer names" if layers else ""}: look them over in {path}')


def add_flat(pdf, page, flat, name, about):
    target = new_case(name)
    work = os.path.join(WORK, name)
    shutil.rmtree(work, ignore_errors=True)
    print(f'reading {os.path.basename(pdf)}, page {page}, flat {flat}')
    original, survey = read_flat(pdf, page, flat, os.path.join(work, 'original'))
    code, words, rename = flatcase.flat_case(survey, flat, target)
    json.dump({'kind': 'flat', 'flat': code, 'about': about, 'added': datetime.date.today().isoformat()},
              open(os.path.join(target, 'case.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    try:
        case, now = read_case(name)
    except SystemExit:
        shutil.rmtree(target, ignore_errors=True)
        raise
    # The original, renamed as the case is, read the same as the case: nothing the reading uses was cut away.
    renamed = json.loads(rename(json.dumps(reading_of_flat(original), ensure_ascii=False)))
    differences = [(p, w) for p, w in compare.diff(renamed, now) if not p.startswith('plan.source.layers')]
    if differences:
        print('The generalized case does not read as the drawing does:')
        print('\n'.join('  ' + line for line in compare.summary(differences)))
        shutil.rmtree(target, ignore_errors=True)
        return 1
    write_case(name, case, now, 'added: read as the drawing it was made from')
    print(f'{name}: added, flat {code}, reading as the drawing does ({len(now["plan"]["rooms"])} rooms, {len(now["plan"]["walls"])} walls)')
    review(name, words)
    return 0


register_kind('flat', read_flat_case)
register_command('run', None, lambda *names: run(list(names)), 'run <case> ...')
register_command('accept', 2, accept, 'accept <case> "why"')
register_command('add-flat', 5, add_flat, 'add-flat <pdf> <page> <flat> <case> "what it is"')


def load_kinds():
    """Every regress/*_cases.py of the app's step folders, each adding its kinds of case and its commands."""
    import glob
    import importlib
    for app in APPS:
        if app not in sys.path:
            sys.path.append(app)
        for file in sorted(glob.glob(os.path.join(app, '*_cases.py'))):
            importlib.import_module(os.path.basename(file)[:-3])


def main(argv):
    load_kinds()
    command, args = (argv[0], argv[1:]) if argv and argv[0] in COMMANDS else ('run', argv)
    arity, call, _ = COMMANDS[command]
    if arity is None or len(args) == arity:
        return call(*args)
    sys.exit(__doc__ + '\nCommands here: ' + ' | '.join(usage for _, _, usage in COMMANDS.values()))


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
