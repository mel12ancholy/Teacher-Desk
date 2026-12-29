#!/usr/bin/env python3
"""Run backend (run.py --reload) and both frontend Vite dev servers together.

Any child exiting (especially non-zero) or Ctrl+C tears down the entire child
process group / process tree cleanly on both Windows and POSIX.
"""
from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def build_commands(python_exe=None, npm_cmd=None):
    """Return the 3 child command argv lists (pure, no side effects)."""
    py = python_exe or sys.executable
    npm = npm_cmd or ("npm.cmd" if os.name == "nt" else "npm")
    return [
        [py, "run.py", "--reload"],
        [npm, "-w", "@teacher-desk/web", "run", "dev"],
        [npm, "-w", "@teacher-desk/parent", "run", "dev"],
    ]


def _spawn(command):
    kwargs = {
        "cwd": str(REPO_ROOT),
        "stdin": None,
        "stdout": None,
        "stderr": None,
    }
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(command, **kwargs)


def _signal_tree(proc, force=False):
    try:
        if proc.poll() is not None:
            return
    except Exception:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        else:
            sig = signal.SIGKILL if force else signal.SIGTERM
            try:
                os.killpg(os.getpgid(proc.pid), sig)
            except Exception:
                if force:
                    proc.kill()
                else:
                    proc.terminate()
    except Exception:
        pass


def _terminate_all(procs):
    for proc in procs:
        _signal_tree(proc, force=False)
    deadline = time.time() + 5.0
    for proc in procs:
        remaining = max(0.1, deadline - time.time())
        try:
            proc.wait(timeout=remaining)
        except Exception:
            _signal_tree(proc, force=True)
    for proc in procs:
        try:
            proc.wait(timeout=5)
        except Exception:
            pass


class _ChildExited(Exception):
    def __init__(self, code):
        super().__init__(str(code))
        self.code = code


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=(
            "Start Teacher Desk dev servers in parallel: "
            "python run.py --reload, @teacher-desk/web Vite, @teacher-desk/parent Vite. "
            "Ctrl+C or any child exit stops all three process trees."
        )
    )
    parser.parse_args(argv)

    commands = build_commands()
    procs = []
    exit_code = 0
    try:
        for command in commands:
            procs.append(_spawn(command))
        while True:
            for proc in procs:
                rc = proc.poll()
                if rc is not None:
                    raise _ChildExited(rc)
            time.sleep(0.3)
    except KeyboardInterrupt:
        exit_code = 130
    except _ChildExited as exc:
        exit_code = int(exc.code) if exc.code is not None else 0
    finally:
        _terminate_all(procs)
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
