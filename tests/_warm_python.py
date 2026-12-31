"""Module:   _warm_python (shared by tests, not collected)
Purpose:  Stands in for `subprocess.run([sys.executable, script, ...])` when a
          test starts many scripts in a row. Each script still runs whole, as
          `__main__`, in a process of its own; that process is forked from one
          that has already imported the app, so the import is paid once.
Does NOT: prove that a script finds the app when started from nothing: here
          the app is already imported. test_reset_staging.py checks that each
          step puts the backend on sys.path itself.
Related:  test_reset_staging.py (11 scripts, 56 of its 60 s on 24/12/2026).
"""

import json
import subprocess
import sys

SERVER = """
import json, os, runpy, sys, traceback
sys.path.insert(0, os.getcwd())
import app.auth, app.database, app.models, app.schemas
for line in sys.stdin:
    step = json.loads(line)
    sys.stdout.flush()
    child = os.fork()
    if child == 0:
        code = 0
        try:
            sys.argv = step
            sys.path[0] = os.path.dirname(os.path.abspath(step[0]))
            os.dup2(2, 1)
            runpy.run_path(step[0], run_name="__main__")
        except SystemExit as stop:
            code = stop.code if isinstance(stop.code, int) else int(stop.code is not None)
        except BaseException:
            traceback.print_exc()
            code = 1
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(code)
    status = os.waitstatus_to_exitcode(os.waitpid(child, 0)[1])
    print(f"exit {status}", flush=True)
"""


class WarmPython:
    def __init__(self, cwd):
        self.ran = []
        self._server = subprocess.Popen(
            [sys.executable, "-c", SERVER],
            cwd=cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )

    def run(self, command, *, cwd=None, check=False):
        python, *step = command
        assert python == sys.executable
        self._server.stdin.write(json.dumps(step) + "\n")
        self._server.stdin.flush()
        answer = self._server.stdout.readline()
        assert answer.startswith("exit "), f"the server died on {step}"
        code = int(answer.split()[1])
        self.ran.append(tuple(step))
        if check and code:
            raise subprocess.CalledProcessError(code, command)
        return subprocess.CompletedProcess(command, code)

    def close(self):
        self._server.stdin.close()
        self._server.wait(timeout=10)
        self._server.stdout.close()
