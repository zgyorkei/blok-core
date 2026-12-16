"""Runs the tool's steps in this one process, as job.py drives them, and
reports on stdout in JSON lines the app reads: what step it is on, what
each step prints, and whether it went through.

Each step is still a script of its own, run as if from the command line, so
it can be run by hand just the same.

An app adds steps of its own (blok.ai its site plans) in a folder of its own:
FLOORPLAN_STEPS names such folders, os.pathsep apart, when the tool runs from
its sources; the frozen tool has their modules bundled beside the library's.
Every *_steps.py among them is imported as job.py starts, and adds its commands
with register_command.
"""
import contextlib
import glob
import hashlib
import importlib
import io
import json
import os
import runpy
import sys
import traceback

# Where the steps are: beside this file, or, in the frozen tool, where its
# bundle unpacks them.
HERE = getattr(sys, '_MEIPASS', None) or os.path.dirname(os.path.abspath(__file__))
# derive.py asks to be run again, with a wider region round the labels.
RERUN = 75
# job.py's commands: name -> (how many arguments, None for any; run(args); its usage).
COMMANDS = {}


def step_folders():
    """The library's folder, then each of the app's that FLOORPLAN_STEPS names and that is there."""
    folders = [HERE]
    for folder in os.environ.get('FLOORPLAN_STEPS', '').split(os.pathsep):
        folder = folder.strip()
        if folder and os.path.isdir(folder) and os.path.abspath(folder) not in map(os.path.abspath, folders):
            folders.append(folder)
    return folders


def find_script(name):
    """Where a step's script is: the first of the step folders that has it."""
    for folder in step_folders():
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            return path
    return os.path.join(HERE, name)


def register_command(name, arity, run, usage):
    """Adds a command to job.py: `arity` arguments (None for any number), run(args), and its usage line."""
    if not isinstance(name, str) or not name or not callable(run):
        raise ValueError('A command has a name and a function to run.')
    if name in COMMANDS:
        raise ValueError(f'The command {name} is registered twice.')
    COMMANDS[name] = (arity, run, usage)


def load_steps():
    """Imports every *_steps.py in the app's step folders (and, frozen, beside the library's), each adding its commands."""
    for folder in step_folders():
        if folder not in sys.path:
            sys.path.append(folder)
    seen = set()
    for folder in step_folders():
        for file in sorted(glob.glob(os.path.join(folder, '*_steps.py'))):
            name = os.path.basename(file)[:-3]
            if name not in seen:
                seen.add(name)
                importlib.import_module(name)


def _counted(name):
    """Whether a module is part of what reads a drawing: not job.py, a test or a fixture."""
    return name.endswith('.py') and not name.startswith('test_') and not name.endswith('_fixture.py') and name != 'job.py'


def fingerprint():
    """Which code read a drawing: the steps' and modules' sources, the library's and the app's, hashed, as the frozen
    tool and the source tree both have them. Kept with what was read, so a reading can be told apart from one made by
    other code."""
    files = {}
    for folder in step_folders():
        for file in glob.glob(os.path.join(folder, '*.py')):
            files.setdefault(os.path.basename(file), file)
    digest = hashlib.sha256()
    for name in sorted(files):
        if _counted(name):
            digest.update(name.encode())
            digest.update(open(files[name], 'rb').read().replace(b'\r\n', b'\n'))
    return digest.hexdigest()[:16]


def emit(event, **fields):
    """One line of the report. ASCII only, so no console code page can garble it."""
    stream = sys.__stdout__
    stream.write(json.dumps({'event': event, **fields}) + '\n')
    stream.flush()


class StepError(Exception):
    """A step stopped, with a message meant for the person running it."""

    def __init__(self, message, step=None):
        super().__init__(message)
        self.step = step


class _Log(io.TextIOBase):
    """What a step prints, passed on line by line as `log` events."""

    def __init__(self, step):
        self.step = step
        self.pending = ''

    def writable(self):
        return True

    def write(self, text):
        self.pending += text
        while '\n' in self.pending:
            line, self.pending = self.pending.split('\n', 1)
            if line.strip():
                emit('log', step=self.step, text=line.rstrip())
        return len(text)

    def flush(self):
        if self.pending.strip():
            emit('log', step=self.step, text=self.pending.rstrip())
        self.pending = ''


def run_script(name, args, step=None):
    """Runs one step's script with these arguments. Returns 0, or RERUN when
    derive.py asks for another go; raises StepError when it stops short."""
    path = find_script(name)
    saved = sys.argv
    sys.argv = [path] + [str(a) for a in args]
    log = _Log(step or name)
    os.environ['FLOORPLAN_RERUN'] = 'exit'
    try:
        with contextlib.redirect_stdout(log):
            runpy.run_path(path, run_name='__main__')
        return 0
    except SystemExit as stop:
        code = stop.code
        if code in (None, 0):
            return 0
        if code == RERUN:
            return RERUN
        if isinstance(code, str):
            raise StepError(code, step) from None
        raise StepError(f'{name} stopped with status {code}.', step) from None
    except StepError:
        raise
    except Exception as error:  # noqa: BLE001 - a step's own failure, reported as that step's
        log.flush()
        emit('log', step=step or name, text=traceback.format_exc())
        raise StepError(f'{name} failed: {type(error).__name__}: {error}', step) from None
    finally:
        log.flush()
        sys.argv = saved


@contextlib.contextmanager
def captured(step):
    """What code run here prints, as `log` events, and its failures as the step's own."""
    log = _Log(step)
    try:
        with contextlib.redirect_stdout(log):
            yield
    except StepError:
        raise
    except SystemExit as stop:
        if stop.code not in (None, 0):
            raise StepError(stop.code if isinstance(stop.code, str) else f'{step} stopped with status {stop.code}.', step) from None
    except Exception as error:  # noqa: BLE001 - reported as the step's own failure
        log.flush()
        emit('log', step=step, text=traceback.format_exc())
        raise StepError(f'{step} failed: {type(error).__name__}: {error}', step) from None
    finally:
        log.flush()


def derive_flat(out, flat, margin=150, step='derive'):
    """derive.py, widening the region round the labels until no room is cut off by it."""
    while run_script('derive.py', [out, flat, margin], step) == RERUN:
        margin += 100
    return margin
