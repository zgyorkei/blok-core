"""What an app adds to the tool: its step folders (FLOORPLAN_STEPS), the commands its *_steps.py register with job.py,
and the kinds of case and commands its regress/*_cases.py register with the regression set; and what is refused of
it, a name registered twice. The app here is a made-up one in a temporary folder.

    python -I -X utf8 python/floorplan/test_registry.py
"""
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.pop('FLOORPLAN_STEPS', None)
import runner  # noqa: E402

failures = []


def check(what, ok, detail=''):
    print(('ok    ' if ok else 'FAIL  ') + what + (f'  ({detail})' if detail and not ok else ''))
    if not ok:
        failures.append(what)


def refused(call, *args):
    """The message of the ValueError call(*args) raises, or None if it raises none."""
    try:
        call(*args)
    except ValueError as error:
        return str(error)
    return None


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as file:
        file.write(text)


same = os.path.normcase
app = tempfile.mkdtemp(prefix='blok-core-registry-')
try:
    # ---- job.py's commands ----
    runner.register_command('spec-count', 1, lambda args: None, 'spec-count <n>')
    check('a command registered', runner.COMMANDS.get('spec-count', (None,))[0] == 1)
    said = refused(runner.register_command, 'spec-count', 1, lambda args: None, 'spec-count <n>')
    check('a command registered twice refused', said == 'The command spec-count is registered twice.', said)
    check('a command without a name refused', refused(runner.register_command, '', 0, lambda args: None, '') is not None)
    check('a command without a function refused', refused(runner.register_command, 'spec-none', 0, None, '') is not None)

    # ---- the step folders ----
    check('the library\'s folder alone, with FLOORPLAN_STEPS unset', [same(f) for f in runner.step_folders()] == [same(HERE)],
          str(runner.step_folders()))
    missing = os.path.join(app, 'not-there')
    os.environ['FLOORPLAN_STEPS'] = os.pathsep.join([app, missing, ' ', app, HERE])
    folders = runner.step_folders()
    check('the app\'s folder after the library\'s, once; one not there left out', [same(f) for f in folders] == [same(HERE), same(app)],
          str(folders))

    write(os.path.join(app, 'spec_garden.py'), 'print("garden")\n')
    write(os.path.join(app, 'derive.py'), 'raise SystemExit("not the library\'s")\n')
    check('a script found in the app\'s folder', same(runner.find_script('spec_garden.py')) == same(os.path.join(app, 'spec_garden.py')))
    check('the library\'s script found first', same(runner.find_script('derive.py')) == same(os.path.join(HERE, 'derive.py')))

    # ---- an app's steps, loaded as job.py starts ----
    before = runner.fingerprint()
    write(os.path.join(app, 'spec_garden_steps.py'),
          'import runner\n'
          'runner.register_command("spec-garden", 2, lambda args: None, "spec-garden <in> <out>")\n')
    runner.load_steps()
    check('an app\'s *_steps.py adds its command', runner.COMMANDS.get('spec-garden', (None,))[0] == 2)
    said = refused(runner.register_command, 'spec-garden', 2, lambda args: None, '')
    check('an app\'s command registered twice refused', said == 'The command spec-garden is registered twice.', said)
    check('the code\'s fingerprint counts the app\'s steps', runner.fingerprint() != before)

    # ---- the regression set's kinds of case and commands ----
    write(os.path.join(app, 'regress', 'spec_garden_cases.py'),
          'import regress\n'
          'regress.register_kind("spec-garden", lambda folder, case, work: {})\n'
          'regress.register_command("add-spec-garden", 2, lambda *args: None, "add-spec-garden <dxf> <case>")\n')
    sys.path.insert(0, os.path.join(HERE, 'regress'))
    import regress  # noqa: E402
    check('the app\'s regress folder is where its cases go', same(regress.CASES) == same(os.path.join(app, 'regress', 'cases')), regress.CASES)
    check('the library\'s cases and the app\'s are read', [same(r) for r in regress.ROOTS] == [same(os.path.join(HERE, 'regress', 'cases')),
                                                                                                    same(os.path.join(app, 'regress', 'cases'))])
    regress.load_kinds()
    check('an app\'s kind of case added', 'spec-garden' in regress.KINDS and 'flat' in regress.KINDS)
    check('an app\'s regress command added', 'add-spec-garden' in regress.COMMANDS and 'run' in regress.COMMANDS)
    said = refused(regress.register_kind, 'flat', lambda folder, case, work: {})
    check('a kind of case registered twice refused', said == 'The kind of case flat is registered twice.', said)
    said = refused(regress.register_kind, 'spec-garden', lambda folder, case, work: {})
    check('an app\'s kind of case registered twice refused', said == 'The kind of case spec-garden is registered twice.', said)
    said = refused(regress.register_command, 'run', None, lambda *names: None, '')
    check('a regress command registered twice refused', said == 'The command run is registered twice.', said)
finally:
    os.environ.pop('FLOORPLAN_STEPS', None)
    shutil.rmtree(app, ignore_errors=True)

print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
