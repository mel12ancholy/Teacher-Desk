#!/usr/bin/env python3
"""Black-box verifier for the Windows x64 Teacher Desk portable zip.

Runs on Windows with only Python stdlib (+ sibling verify_package helpers). It
extracts the zip into a temporary work directory, launches ``Start Teacher Desk.bat``
with a stripped PATH (only Windows System32; no Python, Node.js or virtualenv), and
verifies:

1. archive layout (single ``TeacherDesk/`` root, launcher/readme/runtime, no ``.whl``);
2. bundled runtime isolation (``sys.prefix``/``sys.path`` confined to runtime dir);
3. real ``.bat`` boot on an ephemeral port and ``/health`` readiness;
4. SPA HTML + hashed assets (teacher + ``/parent/``), admin/teacher login, RBAC, 404;
5. SQLite ``data/ddclass.db`` and ``data/.env`` creation inside the package dir;
6. restart persistence (``.env`` SECRET_KEY untouched, login still works, clean stop).

Usage:
    python tools/verify_portable.py [--zip PATH] [--report PATH] [--work-dir DIR] [--keep-work-dir]
"""
from __future__ import annotations

import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.parse
import zipfile

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import build_portable as bp  # noqa: E402
from tools import verify_package as vp  # noqa: E402

PORTABLE_ZIP_GLOB = "teacher-desk-*-win-x64-portable.zip"


def resolve_portable_zip(explicit: Path | None, release_dist: Path) -> Path:
    """Resolve explicit zip or the single matching portable zip in release_dist."""
    if explicit is not None:
        p = Path(explicit).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Portable zip not found: {p}")
        return p
    rd = Path(release_dist)
    candidates = sorted(p for p in rd.glob(PORTABLE_ZIP_GLOB) if p.is_file())
    if not candidates:
        raise FileNotFoundError(f"No {PORTABLE_ZIP_GLOB} found in {rd}")
    if len(candidates) > 1:
        names = [p.name for p in candidates]
        raise ValueError(f"Multiple portable zips found in {rd}: {names}; pass --zip explicitly")
    return candidates[0].resolve()


def public_launcher_cmd(bat_path: Path, port: int) -> list[str]:
    """Build cmd invocation using absolute backslash cmd.exe path and `call`.

    `cmd /c call "<bat>" <port>` handles paths containing spaces safely; using an
    os.path.join'd cmd.exe avoids forward-slash argv[0] parsing quirks in cmd.exe.
    """
    system_root = os.environ.get("SystemRoot") or os.environ.get("WINDIR") or r"C:\Windows"
    cmd_exe = os.path.join(system_root, "System32", "cmd.exe")
    return [cmd_exe, "/c", "call", str(bat_path), str(port)]


def minimal_clean_env(work_dir: Path, no_browser: bool = True) -> dict[str, str]:
    """Windows-only environment with PATH limited to System32 (no Python/Node/venv)."""
    system_root = (os.environ.get("SystemRoot") or os.environ.get("WINDIR") or r"C:\Windows").rstrip("\\")
    # Always use Windows backslash and ';' PATH separator regardless of the host OS running unit tests.
    system32 = f"{system_root}\\System32"
    env = {
        "SystemRoot": system_root,
        "WINDIR": system_root,
        "SystemDrive": os.environ.get("SystemDrive", "C:"),
        "PATH": f"{system32};{system_root}",
        "PATHEXT": ".COM;.EXE;.BAT;.CMD",
        "COMSPEC": f"{system32}\\cmd.exe",
        "TEMP": str(work_dir),
        "TMP": str(work_dir),
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUTF8": "1",
    }
    if no_browser:
        env["TEACHER_DESK_NO_BROWSER"] = "1"
    return env


def render_report_json(checks: list[dict], secrets: list[str], zip_name: str) -> str:
    passed = sum(1 for c in checks if c.get("status") == "passed")
    payload = {
        "tool": "teacher-desk-portable-verifier",
        "success": bool(checks) and passed == len(checks),
        "zip": zip_name,
        "checks": checks,
        "summary": {"total": len(checks), "passed": passed, "failed": len(checks) - passed},
    }
    text = vp.redact_secrets(json.dumps(payload, indent=2, ensure_ascii=False), secrets)
    text = re.sub(r"(?i)(token[=:\s]+)[A-Za-z0-9._\-]+", r"\1***", text)
    return text + "\n"


def _is_relative_to(child: Path, parent: Path) -> bool:
    try:
        child.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


class PortableVerifier:
    def __init__(self, args: argparse.Namespace) -> None:
        self.zip_arg = Path(args.zip).expanduser().resolve() if args.zip else None
        self.report_path = (
            Path(args.report).expanduser().resolve()
            if args.report
            else (ROOT / "release-dist" / "portable-acceptance-report.json").resolve()
        )
        self.user_work_dir = Path(args.work_dir).expanduser().resolve() if args.work_dir else None
        self.keep_work_dir = bool(args.keep_work_dir)
        self.work_dir: Path | None = None
        self.logs_dir: Path | None = None
        self.zip_path: Path | None = None
        self.top_dir: Path | None = None
        self.checks: list[dict] = []
        self.secrets: list[str] = ["admin123", "123456"]
        self.proc: subprocess.Popen | None = None
        self.log_fh = None
        self.log_path: Path | None = None
        self.port: int | None = None
        self.base_url = ""
        self._saved_secret = ""

    def log(self, msg: str) -> None:
        print(f"[verify-portable] {msg}", flush=True)

    def run_check(self, name: str, fn) -> bool:
        start = time.monotonic()
        self.log(f"RUN  {name}")
        try:
            detail = fn() or "ok"
            entry = {
                "name": name,
                "status": "passed",
                "duration_ms": round((time.monotonic() - start) * 1000, 2),
                "detail": vp.redact_secrets(str(detail), self.secrets),
            }
            self.checks.append(entry)
            self.log(f"PASS {name} ({entry['duration_ms']} ms)")
            return True
        except Exception as exc:  # noqa: BLE001 - report and continue remaining independent checks
            entry = {
                "name": name,
                "status": "failed",
                "duration_ms": round((time.monotonic() - start) * 1000, 2),
                "detail": vp.redact_secrets(str(exc), self.secrets),
            }
            self.checks.append(entry)
            self.log(f"FAIL {name}: {entry['detail'][:300]}")
            return False

    def _bat_log_tail(self, lines: int = 60) -> str:
        if not self.log_path or not self.log_path.is_file():
            return "<no bat log>"
        raw = self.log_path.read_bytes().decode("utf-8", errors="replace")
        return "\n".join(raw.splitlines()[-lines:])

    def _stop_bat(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            subprocess.run(
                ["taskkill", "/PID", str(self.proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30,
            )
            try:
                self.proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                pass
        if self.log_fh is not None:
            try:
                self.log_fh.close()
            except Exception:
                pass
            self.log_fh = None
        self.proc = None

    def _port_open(self) -> bool:
        if self.port is None:
            return False
        import socket
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.5)
            return s.connect_ex(("127.0.0.1", self.port)) == 0

    def _start_bat(self) -> str:
        if os.name != "nt":
            raise RuntimeError("Portable verifier only runs on Windows")
        assert self.top_dir is not None and self.work_dir is not None and self.logs_dir is not None
        bat = self.top_dir / bp.PORTABLE_LAUNCHER_NAME
        self.port = vp.free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        env = minimal_clean_env(self.work_dir, no_browser=True)
        self.log_path = self.logs_dir / "portable-bat.log"
        self.log_fh = open(self.log_path, "ab")
        # cwd deliberately outside top_dir to verify `cd /d "%~dp0"` and --data-dir isolation.
        self.proc = subprocess.Popen(
            public_launcher_cmd(bat, self.port),
            cwd=str(self.work_dir),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=self.log_fh,
            stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
        )
        deadline = time.time() + 90
        while time.time() < deadline:
            if self.proc.poll() is not None:
                self.log_fh.flush()
                raise AssertionError(
                    f".bat exited early rc={self.proc.returncode}:\n{self._bat_log_tail()}"
                )
            try:
                st, _, body = vp.http_request(f"{self.base_url}/health", timeout=3)
                if st == 200:
                    return f"{bp.PORTABLE_LAUNCHER_NAME} healthy at 127.0.0.1:{self.port}: {body.decode('utf-8', errors='replace')[:60]}"
            except Exception:
                pass
            time.sleep(0.5)
        raise AssertionError(f"Server not healthy within 90s:\n{self._bat_log_tail()}")

    def _login(self, username: str, password: str) -> str:
        body = urllib.parse.urlencode({"username": username, "password": password}).encode("utf-8")
        st, _, raw = vp.http_request(
            f"{self.base_url}/api/auth/login", method="POST", data=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        if st != 200:
            raise AssertionError(f"Login {username} HTTP {st}: {raw.decode('utf-8', errors='replace')[:200]}")
        token = json.loads(raw.decode("utf-8"))["access_token"]
        self.secrets.append(token)
        return token

    @staticmethod
    def _bearer(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    def _assert_html_assets(self, path: str, expected_prefix: str | None = None) -> None:
        st, ctype, raw = vp.http_request(f"{self.base_url}{path}")
        text = raw.decode("utf-8", errors="replace")
        if st != 200 or ("html" not in ctype.lower() and "<html" not in text.lower()):
            raise AssertionError(f"{path} not HTML: status={st} content-type={ctype}")
        parser = vp.AssetParser()
        parser.feed(text)
        assets = parser.scripts + parser.styles
        if not assets:
            raise AssertionError(f"{path} has no script/link assets")
        for asset in assets:
            if expected_prefix and not asset.startswith(expected_prefix):
                raise AssertionError(f"{path} asset {asset} lacks prefix {expected_prefix}")
            a_st, _, _ = vp.http_request(urllib.parse.urljoin(self.base_url + "/", asset))
            if a_st != 200:
                raise AssertionError(f"Asset {asset} returned HTTP {a_st}")

    # ---------- 6 black-box checks ----------

    def check_archive_layout(self) -> str:
        assert self.zip_path is not None and self.work_dir is not None
        unpack = self.work_dir / "unpacked"
        unpack.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(self.zip_path) as zf:
            names = zf.namelist()
            if not names or not all(n.startswith(bp.PORTABLE_TOP_DIR + "/") for n in names):
                raise AssertionError("Zip entries must all live under single TeacherDesk/ root")
            if any(n.endswith(".whl") for n in names):
                raise AssertionError("Portable zip must not contain .whl files")
            zf.extractall(unpack)
        top = unpack / bp.PORTABLE_TOP_DIR
        for rel in ("runtime/python.exe", bp.PORTABLE_LAUNCHER_NAME, "使用说明.txt"):
            if not (top / rel).is_file():
                raise AssertionError(f"Missing expected entry in portable package: {rel}")
        if (top / "data").exists():
            raise AssertionError("Fresh portable package must not ship a pre-created data/ directory")
        self.top_dir = top
        return f"{len(names)} files extracted to {top.parent.name}/{bp.PORTABLE_TOP_DIR}; launcher/readme/runtime present, no whl"

    def check_runtime_isolation(self) -> str:
        assert self.top_dir is not None and self.work_dir is not None
        rt = (self.top_dir / "runtime").resolve()
        py = rt / "python.exe"
        code = (
            "import json, sys, sqlite3, ssl, app; "
            "print(json.dumps({'prefix': sys.prefix, 'app_file': app.__file__, 'path': sys.path}))"
        )
        proc = subprocess.run(
            [str(py), "-B", "-c", code], cwd=str(self.work_dir),
            env=minimal_clean_env(self.work_dir, no_browser=True),
            capture_output=True, text=True, timeout=60,
        )
        if proc.returncode != 0:
            raise AssertionError(f"Runtime probe failed rc={proc.returncode}: {proc.stderr[-500:]}")
        info = json.loads(proc.stdout.strip().splitlines()[-1])
        if Path(info["prefix"]).resolve() != rt:
            raise AssertionError(f"sys.prefix not isolated: {info['prefix']} != {rt}")
        if not _is_relative_to(Path(info["app_file"]), rt):
            raise AssertionError(f"app imported outside bundled runtime: {info['app_file']}")
        for entry in info["path"]:
            if not _is_relative_to(Path(entry), rt):
                raise AssertionError(f"Foreign sys.path entry outside bundled runtime: {entry}")
        return f"sys.prefix={info['prefix']}; sys.path confined to {len(info['path'])} runtime dirs (PATH has no python/node)"

    def check_bat_boot_health(self) -> str:
        return self._start_bat()

    def check_http_spa_auth(self) -> str:
        admin_token = self._login("admin", "admin123")
        teacher_token = self._login("teacher1", "123456")
        st_openapi, _, _ = vp.http_request(f"{self.base_url}/openapi.json")
        if st_openapi != 200:
            raise AssertionError(f"/openapi.json returned {st_openapi}")
        for ep in ("/api/auth/me", "/api/classes", "/api/students", "/api/subjects", "/api/scores", "/api/semesters", "/api/dashboard/stats"):
            st, _, _ = vp.http_request(f"{self.base_url}{ep}", headers=self._bearer(admin_token))
            if st != 200:
                raise AssertionError(f"{ep} with admin token returned {st}")
        st_forbidden, _, _ = vp.http_request(f"{self.base_url}/api/users", headers=self._bearer(teacher_token))
        if st_forbidden != 403:
            raise AssertionError(f"teacher1 GET /api/users expected 403, got {st_forbidden}")
        for p in ("/", "/login", "/dashboard", "/students"):
            self._assert_html_assets(p)
        for p in ("/parent/", "/parent/login", "/parent/scores"):
            self._assert_html_assets(p, expected_prefix="/parent/")
        st404, ctype404, _ = vp.http_request(f"{self.base_url}/api/portable-nonexistent-404")
        if st404 != 404 or "html" in ctype404.lower():
            raise AssertionError(f"Unknown API route expected JSON 404, got {st404} ({ctype404})")
        return "admin+teacher login OK; 7 admin endpoints 200; teacher /api/users 403; 7 HTML pages+assets 200; API 404 JSON"

    def check_sqlite_data_files(self) -> str:
        assert self.top_dir is not None and self.work_dir is not None
        db_file = self.top_dir / "data" / "ddclass.db"
        env_file = self.top_dir / "data" / ".env"
        if not db_file.is_file() or db_file.stat().st_size <= 0:
            raise AssertionError(f"SQLite database missing or empty: {db_file}")
        if not env_file.is_file():
            raise AssertionError(f"data/.env not generated: {env_file}")
        env_text = env_file.read_text(encoding="utf-8")
        secret_lines = [ln for ln in env_text.splitlines() if ln.startswith("SECRET_KEY=")]
        secret = secret_lines[0].split("=", 1)[1].strip() if secret_lines else ""
        if len(secret) < 32:
            raise AssertionError("Generated SECRET_KEY missing or shorter than 32 chars")
        self.secrets.append(secret)
        self._saved_secret = secret
        if not any(ln.startswith("DATABASE_URL=") and "ddclass.db" in ln for ln in env_text.splitlines()):
            raise AssertionError("data/.env DATABASE_URL does not point to bundled SQLite ddclass.db")
        if (self.work_dir / ".env").exists() or (self.work_dir / "ddclass.db").exists() or (self.top_dir / "ddclass.db").exists():
            raise AssertionError("Database or .env leaked outside TeacherDesk/data/")
        # Use contextlib.closing: sqlite3's own __exit__ commits/rolls back but does NOT close the file handle,
        # which otherwise locks data/ddclass.db (WinError 32) and prevents cleanup on Windows.
        with closing(sqlite3.connect(f"file:{db_file.as_posix()}?mode=ro", uri=True)) as conn:
            tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
            users = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
        if len(tables) < 20 or users < 1:
            raise AssertionError(f"Unexpected SQLite tables={len(tables)} users={users}")
        return f"data/ddclass.db ({db_file.stat().st_size} bytes) tables={len(tables)} users={users}; data/.env SECRET_KEY generated"

    def check_restart_persistence(self) -> str:
        assert env_file_ok(self.top_dir)
        self._stop_bat()
        deadline = time.time() + 15
        while time.time() < deadline and self._port_open():
            time.sleep(0.3)
        if self._port_open():
            raise AssertionError(f"Port {self.port} still occupied after stopping first instance")
        health = self._start_bat()
        env_after = (self.top_dir / "data" / ".env").read_text(encoding="utf-8")  # type: ignore[union-attr]
        secret_after = [ln for ln in env_after.splitlines() if ln.startswith("SECRET_KEY=")][0].split("=", 1)[1].strip()
        if secret_after != self._saved_secret:
            raise AssertionError("SECRET_KEY in data/.env was overwritten on second launch")
        token = self._login("admin", "admin123")
        st, _, _ = vp.http_request(f"{self.base_url}/api/auth/me", headers=self._bearer(token))
        if st != 200:
            raise AssertionError(f"Admin /api/auth/me after restart returned {st}")
        return f"restart healthy ({health[:40]}...), SECRET_KEY unchanged, admin login 200"

    # ---------- lifecycle ----------

    def cleanup(self, success: bool) -> None:
        self._stop_bat()
        assert self.logs_dir is not None and self.work_dir is not None
        if not success and self.logs_dir.is_dir():
            failure_dest = self.report_path.parent / "portable-failure-logs"
            try:
                if failure_dest.exists():
                    shutil.rmtree(failure_dest)
                for src in self.logs_dir.rglob("*"):
                    if src.is_file():
                        dst = failure_dest / src.relative_to(self.logs_dir)
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        dst.write_text(vp.redact_secrets(src.read_text(encoding="utf-8", errors="replace"), self.secrets), encoding="utf-8")
                self.log(f"Failure logs copied (redacted) to {failure_dest}")
            except Exception as exc:  # noqa: BLE001
                self.log(f"Could not copy failure logs: {exc}")
        if success and not self.keep_work_dir:
            # Give taskkill'd child processes / AV scanners a moment to release file handles on Windows.
            time.sleep(1.0)
            cleanup_errors: list[str] = []

            def _onerr(fn, p, exc_info):
                try:
                    os.chmod(p, 0o700)
                    fn(p)
                except Exception as inner:  # noqa: BLE001
                    if len(cleanup_errors) < 5:
                        cleanup_errors.append(f"{getattr(exc_info[1], 'winerror', '?')} {type(exc_info[1]).__name__} on {fn.__name__} {p}: {inner}")
            for _ in range(15):
                shutil.rmtree(self.work_dir, onerror=_onerr)
                if not self.work_dir.exists():
                    break
                time.sleep(0.6)
            self.log(f"Work directory cleanup done (removed={not self.work_dir.exists()}): {self.work_dir}")
            for err in cleanup_errors:
                self.log(f"Cleanup error sample: {err}")
        else:
            self.log(f"Keeping work directory: {self.work_dir}")

    def write_report(self, success: bool) -> None:
        self.report_path.parent.mkdir(parents=True, exist_ok=True)
        zip_name = self.zip_path.name if self.zip_path else (self.zip_arg.name if self.zip_arg else "")
        text = render_report_json(self.checks, self.secrets, zip_name)
        # Overall success must reflect both completed checks and lifecycle result.
        if not success:
            payload = json.loads(text)
            payload["success"] = False
            text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
        self.report_path.write_text(text, encoding="utf-8")
        self.log(f"Report written to {self.report_path}")

    def run(self) -> bool:
        self.work_dir = self.user_work_dir or Path(tempfile.mkdtemp(prefix="teacher-desk-portable-verify-")).resolve()
        self.work_dir.mkdir(parents=True, exist_ok=True)
        self.logs_dir = self.work_dir / "logs"
        self.logs_dir.mkdir(parents=True, exist_ok=True)

        if os.name != "nt":
            raise SystemExit("tools/verify_portable.py must be run on Windows (portable zip contains win_amd64 Python).")

        try:
            self.zip_path = resolve_portable_zip(self.zip_arg, ROOT / "release-dist")
        except Exception as exc:
            self.checks.append({"name": "resolve_zip", "status": "failed", "duration_ms": 0.0, "detail": str(exc)})
            self.write_report(False)
            self.cleanup(False)
            return False

        self.log(f"Verifying portable zip: {self.zip_path} ({self.zip_path.stat().st_size} bytes)")
        steps = [
            ("archive_layout", self.check_archive_layout),
            ("runtime_isolation", self.check_runtime_isolation),
            ("bat_boot_health", self.check_bat_boot_health),
            ("http_spa_auth", self.check_http_spa_auth),
            ("sqlite_data_files", self.check_sqlite_data_files),
            ("restart_persistence", self.check_restart_persistence),
        ]
        all_ok = True
        for name, fn in steps:
            if not self.run_check(name, fn):
                all_ok = False
                break
        self._stop_bat()
        self.cleanup(all_ok)
        self.write_report(all_ok)
        summary = f"{sum(1 for c in self.checks if c['status'] == 'passed')}/{len(self.checks)} passed"
        self.log(f"Portable verification {'PASSED' if all_ok else 'FAILED'} ({summary})")
        return all_ok


def env_file_ok(top_dir: Path | None) -> bool:
    return top_dir is not None and (top_dir / "data" / ".env").is_file()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Black-box verify Windows portable Teacher Desk zip")
    parser.add_argument("--zip", default=None, help=f"Path to portable zip (default: unique {PORTABLE_ZIP_GLOB} in release-dist)")
    parser.add_argument("--report", default=None, help="Output JSON report path (default: release-dist/portable-acceptance-report.json)")
    parser.add_argument("--work-dir", default=None, help="Working directory for unpack/logs (default: system temp)")
    parser.add_argument("--keep-work-dir", action="store_true", help="Keep unpack and logs even on success")
    args = parser.parse_args(argv)
    verifier = PortableVerifier(args)
    return 0 if verifier.run() else 1


if __name__ == "__main__":
    raise SystemExit(main())
