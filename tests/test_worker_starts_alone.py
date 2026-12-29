"""
Module:   test_worker_starts_alone
Purpose:  The outbox worker is its own process: it loads its modules in its own
          order, not in the web app's. A circle between two modules can be
          hidden in the web app, which happens to load a third one first, and
          stop the worker, so no email leaves (staging, 29/12/2026: the worker
          crashed on start while the site and every test were green).
Related:  backend/app/worker.py, backend/app/startup.py (its jobs).
History:  29/12/2026 (MEH-4467).
"""

import ast
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Timer

BACKEND = Path(__file__).resolve().parents[1] / "backend"


# worker.run_once and main, and the two jobs of startup.py the worker runs.
WORKER_FUNCTIONS = {
    "app/worker.py": {"run_once", "main"},
    "app/startup.py": {"_run_email_outbox_job", "_run_product_order_jobs"},
}


def _modules_loaded_late(path: Path, functions: set[str]) -> set[str]:
    """What these functions of a file import from the app."""
    found: set[str] = set()
    for fn in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if not isinstance(fn, ast.FunctionDef) or fn.name not in functions:
            continue
        for node in ast.walk(fn):
            if isinstance(node, ast.ImportFrom) and (node.module or "").startswith(
                "app"
            ):
                for name in node.names:
                    whole = f"{node.module}.{name.name}"
                    file = BACKEND / whole.replace(".", "/")
                    is_module = file.with_suffix(".py").exists() or file.is_dir()
                    found.add(whole if is_module else node.module or "")
    return found


def _error(module: str) -> str:
    """Import one module first, in a new process; its last error line or ''."""
    done = subprocess.run(
        [sys.executable, "-c", f"import {module}"],
        cwd=BACKEND,
        env={**os.environ, "PYTHONPATH": str(BACKEND)},
        capture_output=True,
        text=True,
        timeout=120,
    )
    if done.returncode == 0:
        return ""
    return f"{module}: {(done.stderr.strip().splitlines() or ['no output'])[-1]}"


def test_every_module_the_worker_loads_can_be_loaded_first() -> None:
    modules = sorted(
        set().union(
            *(_modules_loaded_late(BACKEND / f, w) for f, w in WORKER_FUNCTIONS.items())
        )
    )
    assert "app.services.product_order_guards" in modules, modules
    assert "app.services.email_outbox" in modules, modules
    with ThreadPoolExecutor(max_workers=4) as pool:
        errors = [e for e in pool.map(_error, modules) if e]
    assert not errors, "loaded first, these do not import:\n" + "\n".join(errors)


def test_the_worker_process_itself_starts_ticks_and_stops() -> None:
    """The command Railway runs, in its real order of imports, for one tick.

    The address of the database answers nobody, so no row is ever read and
    nothing can be sent; the jobs log that and go on. An import that fails is
    not caught by them, and ends the process, as it did on 29/12."""
    worker = subprocess.Popen(
        [sys.executable, "-u", "-m", "app.worker"],
        cwd=BACKEND,
        env={
            **os.environ,
            "PYTHONPATH": str(BACKEND),
            "DATABASE_URL": "postgresql://nobody:nobody@127.0.0.1:1/nothing",
            "DATABASE_URL_PRODUCTION": "",
            "DATABASE_URL_STAGING": "",
            "RESEND_API_KEY": "re_test_not_a_key",
            "PRODUCT_ORDERS_ENABLED": "true",
            "SENTRY_DSN": "",
        },
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    too_long = Timer(120, worker.kill)
    too_long.start()
    seen: list[str] = []
    try:
        assert worker.stdout is not None
        for line in worker.stdout:
            seen.append(line)
            if "worker_tick" in line:
                worker.terminate()
        code = worker.wait()
    finally:
        too_long.cancel()
        worker.kill()
    tail = "".join(seen[-15:])
    ticks = [line for line in seen if "worker_tick" in line]
    assert ticks, tail
    assert "product_orders" in ticks[0], ticks[0]
    assert "worker_stopped" in tail, tail
    assert code == 0, tail
