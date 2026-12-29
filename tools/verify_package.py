#!/usr/bin/env python3
"""Black-box acceptance verifier for Teacher Desk release bundles.

Standard library ONLY (plus external `node`, `npm` and venv `python`/`teacher-desk` subprocesses).
Can be copied out of `teacher-desk-*-acceptance.zip` and executed without the source tree.

Usage:
    python verify.py [--zip PATH | --bundle-dir DIR] [--work-dir DIR] [--keep-work-dir]
                     [--report PATH] [--skip-npm-packages]
"""
from __future__ import annotations

import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import venv
import zipfile

SHA256_FILENAME = "SHA256SUMS.txt"
MANIFEST_FILENAME = "manifest.json"
WEAK_SECRETS = {
    "",
    "secret",
    "change-me",
    "change-me-to-a-long-random-string",
    "your-super-secret-key-change-in-production",
}


class VerificationError(RuntimeError):
    pass


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_sha256sums(text: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "*" in line:
            digest, name = line.split(" *", 1)
        else:
            parts = line.split(None, 1)
            if len(parts) != 2:
                raise VerificationError(f"Malformed SHA256SUMS line: {raw!r}")
            digest, name = parts[0], parts[1]
        digest = digest.strip().lower()
        name = name.strip().replace("\\", "/")
        if not re.fullmatch(r"[0-9a-f]{64}", digest) or not name or name == SHA256_FILENAME:
            raise VerificationError(f"Invalid SHA256SUMS entry: {raw!r}")
        if ".." in name.split("/") or name.startswith("/"):
            raise VerificationError(f"Unsafe path in SHA256SUMS: {name}")
        result[name] = digest
    if not result:
        raise VerificationError("SHA256SUMS.txt is empty")
    return result


def verify_sha256sums(base_dir: Path, sums_file: Path | None = None) -> int:
    sums_file = sums_file or (base_dir / SHA256_FILENAME)
    entries = parse_sha256sums(sums_file.read_text(encoding="utf-8"))
    for rel_name, expected in entries.items():
        target = base_dir / rel_name
        if not target.is_file():
            raise VerificationError(f"Checksummed file missing: {rel_name}")
        actual = sha256_file(target)
        if actual != expected:
            raise VerificationError(f"SHA256 mismatch for {rel_name}: {actual} != {expected}")
    return len(entries)


def verify_manifest(base_dir: Path, expected_version: str | None = None) -> dict:
    manifest_path = base_dir / MANIFEST_FILENAME
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not manifest.get("version"):
        raise VerificationError("manifest.json missing version")
    if expected_version and manifest["version"] != expected_version:
        raise VerificationError(f"Version mismatch: {manifest['version']} != {expected_version}")
    files = manifest.get("files") or []
    if not files:
        raise VerificationError("manifest.json files list is empty")
    for entry in files:
        rel = entry["path"]
        target = base_dir / rel
        if not target.is_file():
            raise VerificationError(f"Manifest file missing: {rel}")
        if sha256_file(target) != entry["sha256"] or target.stat().st_size != int(entry["size"]):
            raise VerificationError(f"Manifest hash/size mismatch for {rel}")
    return manifest


def redact_secrets(text: str, secrets: list[str]) -> str:
    out = text or ""
    for secret in secrets:
        if secret and len(secret) >= 4:
            out = out.replace(secret, "***")
    # Never leak bearer tokens if one slipped into an exception string
    out = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._\-]+", r"\1***", out)
    return out


def tail_file(path: Path, lines: int = 40) -> str:
    try:
        content = path.read_text(encoding="utf-8", errors="replace").splitlines()
        return "\n".join(content[-lines:])
    except Exception as exc:
        return f"<unable to read log {path}: {exc}>"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def npm_executable() -> str:
    return shutil.which("npm.cmd") or shutil.which("npm") or "npm"


def venv_python(venv_dir: Path) -> Path:
    return venv_dir / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def console_script(venv_dir: Path, name: str) -> Path:
    return venv_dir / ("Scripts/" + name + ".exe" if os.name == "nt" else "bin/" + name)


class AssetParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.scripts: list[str] = []
        self.styles: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        d = {k: (v or "") for k, v in attrs}
        if tag.lower() == "script" and d.get("src"):
            self.scripts.append(d["src"])
        elif tag.lower() == "link" and d.get("href"):
            rel = d.get("rel", "").lower()
            if "stylesheet" in rel or d["href"].endswith(".css"):
                self.styles.append(d["href"])


def http_request(url: str, method: str = "GET", data: bytes | None = None, headers: dict[str, str] | None = None, timeout: float = 15.0) -> tuple[int, str, bytes]:
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), str(resp.headers.get("Content-Type") or ""), resp.read()
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read()
        except Exception:
            body = b""
        return int(exc.code), str(exc.headers.get("Content-Type") if exc.headers else ""), body
    except urllib.error.URLError as exc:
        raise VerificationError(f"HTTP request failed for {url.split('?')[0]}: {exc.reason}") from exc


class Verifier:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.original_cwd = Path.cwd()
        zip_arg = getattr(args, "zip", None)
        bundle_dir_arg = getattr(args, "bundle_dir", None)
        self.zip_arg = Path(zip_arg).expanduser().resolve() if zip_arg else None
        self.bundle_dir_arg = Path(bundle_dir_arg).expanduser().resolve() if bundle_dir_arg else None
        self.report_path = Path(args.report).expanduser().resolve() if args.report else (Path.cwd() / "acceptance-report.json").resolve()
        self.user_specified_work_dir = args.work_dir is not None
        self.work_dir = Path(args.work_dir).resolve() if args.work_dir else Path(tempfile.mkdtemp(prefix="teacher-desk-verify-")).resolve()
        self.logs_dir = self.work_dir / "logs"
        self.checks: list[dict] = []
        self.processes: list[subprocess.Popen] = []
        self.open_handles = []
        self.secrets: list[str] = ["admin123", "123456"]
        self.manifest: dict = {}
        self.script_dir = Path(__file__).resolve().parent
        self.source_dir: Path | None = None
        self.venv_dir = self.work_dir / "venv"
        self.runtime_dir = self.work_dir / "runtime"
        self.backend_port: int | None = None
        self.base_url = ""

    # ---------- lifecycle ----------

    def log(self, msg: str) -> None:
        print(f"[verify] {msg}", flush=True)

    def run_check(self, name: str, fn) -> bool:
        start = time.monotonic()
        self.log(f"RUN  {name}")
        try:
            detail = fn() or "ok"
            entry = {
                "name": name,
                "status": "passed",
                "duration_ms": round((time.monotonic() - start) * 1000, 2),
                "detail": redact_secrets(str(detail), self.secrets),
            }
            self.checks.append(entry)
            self.log(f"PASS {name} ({entry['duration_ms']} ms)")
            return True
        except Exception as exc:
            entry = {
                "name": name,
                "status": "failed",
                "duration_ms": round((time.monotonic() - start) * 1000, 2),
                "detail": redact_secrets(str(exc), self.secrets),
            }
            self.checks.append(entry)
            self.log(f"FAIL {name}: {entry['detail'][:300]}")
            return False

    def run_subprocess_logged(self, cmd: list[str], *, cwd: Path, env: dict[str, str] | None = None, timeout: int = 600, log_name: str) -> None:
        log_path = self.logs_dir / log_name
        log_path.parent.mkdir(parents=True, exist_ok=True)
        with open(log_path, "wb") as fh:
            try:
                proc = subprocess.run(cmd, cwd=str(cwd), env=env, stdout=fh, stderr=subprocess.STDOUT, timeout=timeout)
            except subprocess.TimeoutExpired as exc:
                raise VerificationError(f"{log_name} timed out after {timeout}s:\n{tail_file(log_path)}") from exc
        if proc.returncode != 0:
            raise VerificationError(f"{log_name} failed with code {proc.returncode}:\n{tail_file(log_path)}")

    def start_process(self, cmd: list[str], *, cwd: Path, env: dict[str, str], log_name: str) -> subprocess.Popen:
        log_path = self.logs_dir / log_name
        log_path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(log_path, "wb")
        self.open_handles.append(fh)
        creationflags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        proc = subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=fh, stderr=subprocess.STDOUT, creationflags=creationflags)
        self.processes.append(proc)
        proc._teacher_desk_log = log_path  # type: ignore[attr-defined]
        return proc

    def stop_process(self, proc: subprocess.Popen) -> None:
        if proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
            else:
                proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass

    def cleanup(self, success: bool) -> None:
        for proc in reversed(self.processes):
            try:
                self.stop_process(proc)
            except Exception:
                pass
        for fh in self.open_handles:
            try:
                fh.close()
            except Exception:
                pass
        self.processes.clear()
        self.open_handles.clear()

        if not success:
            failure_dest = self.report_path.parent / "acceptance-failure-logs"
            try:
                if failure_dest.exists():
                    shutil.rmtree(failure_dest)
                if self.logs_dir.is_dir():
                    # Redact secrets before copying logs (CI uploads acceptance-failure-logs/ as artifact).
                    for src in self.logs_dir.rglob("*"):
                        if src.is_file():
                            dst = failure_dest / src.relative_to(self.logs_dir)
                            dst.parent.mkdir(parents=True, exist_ok=True)
                            redacted = redact_secrets(src.read_text(encoding="utf-8", errors="replace"), self.secrets)
                            dst.write_text(redacted, encoding="utf-8")
                    self.log(f"Failure logs copied (redacted) to {failure_dest}")
            except Exception as exc:
                self.log(f"Could not copy failure logs: {exc}")
            self.log(f"Keeping work directory for debugging: {self.work_dir}")
            return

        keep = bool(self.args.keep_work_dir)
        if not keep:
            if self.user_specified_work_dir:
                for child in ("venv", "runtime", "npm-web", "npm-parent", "unpacked"):
                    target = self.work_dir / child
                    if target.exists():
                        shutil.rmtree(target, ignore_errors=True)
            else:
                shutil.rmtree(self.work_dir, ignore_errors=True)

    def write_report(self, success: bool) -> None:
        payload = {
            "tool": "teacher-desk-acceptance-verifier",
            "success": success,
            "version": self.manifest.get("version"),
            "git_sha": self.manifest.get("git_sha"),
            "checks": self.checks,
            "summary": {
                "total": len(self.checks),
                "passed": sum(1 for c in self.checks if c["status"] == "passed"),
                "failed": sum(1 for c in self.checks if c["status"] != "passed"),
            },
        }
        text = redact_secrets(json.dumps(payload, indent=2, ensure_ascii=False), self.secrets)
        self.report_path.parent.mkdir(parents=True, exist_ok=True)
        self.report_path.write_text(text + "\n", encoding="utf-8")
        self.log(f"Report written to {self.report_path}")

    # ---------- source resolution & checks ----------

    @staticmethod
    def _is_acceptance_bundle_dir(d: Path) -> bool:
        """True for an extracted acceptance bundle (never the flat release-dist root)."""
        pkg_dir = d / "packages"
        if not (d / "verify.py").is_file() or not pkg_dir.is_dir():
            return False
        wheels = list(pkg_dir.glob("*.whl"))
        tgzs = list(pkg_dir.glob("*.tgz"))
        return len(wheels) == 1 and len(tgzs) == 2

    def resolve_source(self) -> Path:
        work_unpack = self.work_dir / "unpacked"
        if self.zip_arg is not None:
            if not self.zip_arg.is_file():
                raise VerificationError(f"Zip not found: {self.zip_arg}")
            return self.resolve_zip_path(self.zip_arg, work_unpack)

        if self.bundle_dir_arg is not None:
            if not self.bundle_dir_arg.is_dir():
                raise VerificationError(f"Bundle dir not found: {self.bundle_dir_arg}")
            return self.bundle_dir_arg

        script_dir = self.script_dir
        base_dirs = [self.original_cwd, script_dir, script_dir.parent]
        raw_candidates = [
            p
            for d in base_dirs
            for p in (d, d / "release-dist", d / "release-dist" / "acceptance")
        ]
        candidates_dir: list[Path] = []
        seen_dirs: set[str] = set()
        for p in raw_candidates:
            rp = str(p.resolve())
            if rp not in seen_dirs:
                seen_dirs.add(rp)
                candidates_dir.append(p.resolve())

        zips: list[Path] = []
        seen_zips: set[str] = set()
        for d in candidates_dir:
            for zp in sorted(d.glob("teacher-desk-*-acceptance.zip")):
                key = str(zp.resolve())
                if zp.is_file() and key not in seen_zips:
                    seen_zips.add(key)
                    zips.append(zp.resolve())
        if len(zips) == 1:
            return self.resolve_zip_path(zips[0], work_unpack)
        if len(zips) > 1:
            listing = ", ".join(str(z) for z in zips)
            raise VerificationError(f"Multiple acceptance zips found ({listing}); specify --zip explicitly")

        bundles = [d for d in candidates_dir if self._is_acceptance_bundle_dir(d)]
        if len(bundles) == 1:
            return bundles[0]
        if len(bundles) > 1:
            listing = ", ".join(str(b) for b in bundles)
            raise VerificationError(f"Multiple acceptance bundle directories found ({listing}); specify --bundle-dir explicitly")
        raise VerificationError("Could not locate acceptance zip or bundle directory; pass --zip or --bundle-dir")

    @staticmethod
    def resolve_zip_path(zip_path: Path, unpack_dir: Path) -> Path:
        if unpack_dir.exists():
            shutil.rmtree(unpack_dir)
        unpack_dir.mkdir(parents=True)
        with zipfile.ZipFile(zip_path) as zf:
            for info in zf.infolist():
                parts = Path(info.filename).parts
                if ".." in parts or info.filename.startswith(("/", "\\")):
                    raise VerificationError(f"Unsafe zip member: {info.filename}")
            zf.extractall(unpack_dir)
        return unpack_dir

    def check_archive(self) -> str:
        assert self.source_dir is not None
        count = verify_sha256sums(self.source_dir)
        self.manifest = verify_manifest(self.source_dir)
        pkg_dir = self.source_dir / "packages"
        pkgs = sorted(p.name for p in pkg_dir.iterdir() if p.is_file())
        wheels = [n for n in pkgs if n.endswith(".whl")]
        tgzs = [n for n in pkgs if n.endswith(".tgz")]
        if len(wheels) != 1 or len(tgzs) != 2:
            raise VerificationError(f"Expected 1 wheel + 2 tgz in {pkg_dir}, found {pkgs}")
        return f"verified {count} SHA256SUMS entries and {len(self.manifest['files'])} manifest files (version {self.manifest['version']})"

    def find_package_files(self) -> tuple[Path, Path, Path]:
        assert self.source_dir is not None
        pkg_dir = self.source_dir / "packages"
        wheel = next(pkg_dir.glob("*.whl"), None)
        web_tgz = next((p for p in pkg_dir.glob("*.tgz") if "web" in p.name), None)
        parent_tgz = next((p for p in pkg_dir.glob("*.tgz") if "parent" in p.name), None)
        if not wheel or not web_tgz or not parent_tgz:
            raise VerificationError(f"Missing wheel/tgz in {pkg_dir}")
        return wheel, web_tgz, parent_tgz

    def clean_subprocess_env(self, **extra: str) -> dict[str, str]:
        env = os.environ.copy()
        env.pop("PYTHONPATH", None)
        env.pop("VIRTUAL_ENV", None)
        env["PIP_DISABLE_PIP_VERSION_CHECK"] = "1"
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env.update(extra)
        return env

    def setup_venv_and_init(self) -> str:
        wheel, _, _ = self.find_package_files()
        self.venv_dir.parent.mkdir(parents=True, exist_ok=True)
        venv.EnvBuilder(with_pip=True, clear=True).create(str(self.venv_dir))
        py = venv_python(self.venv_dir)
        env = self.clean_subprocess_env()
        self.run_subprocess_logged(
            [str(py), "-m", "pip", "install", str(wheel)],
            cwd=self.work_dir,
            env=env,
            timeout=600,
            log_name="pip-install.log",
        )
        self.runtime_dir.mkdir(parents=True, exist_ok=True)
        exe = console_script(self.venv_dir, "teacher-desk")
        init_cmd = [str(exe), "--init-only", "--no-xlsx", "--data-dir", str(self.runtime_dir)] if exe.is_file() else [str(py), "-m", "app.cli", "--init-only", "--no-xlsx", "--data-dir", str(self.runtime_dir)]
        self.run_subprocess_logged(init_cmd, cwd=self.runtime_dir, env=env, timeout=300, log_name="init-only.log")

        # Confirm installed package was imported from venv, not source tree
        check_out = self.runtime_dir / "import-check.txt"
        probe_env = self.clean_subprocess_env()
        probe = subprocess.run(
            [str(py), "-c", "import app, sys; sys.stdout.write(app.__file__ or '')"],
            cwd=str(self.runtime_dir), env=probe_env, capture_output=True, text=True, timeout=60,
        )
        check_out.write_text(probe.stdout or "", encoding="utf-8")
        imported_file = (probe.stdout or "").strip()
        if probe.returncode != 0 or not imported_file:
            raise VerificationError(f"Cannot import installed app from venv: {probe.stderr}")
        if not Path(imported_file).resolve().is_relative_to(self.venv_dir.resolve()):
            raise VerificationError(f"Imported app from outside isolated venv: {imported_file}")

        # Check generated .env SECRET_KEY and SQLite path isolation
        env_file = self.runtime_dir / ".env"
        if not env_file.is_file():
            raise VerificationError(f"Expected generated .env missing: {env_file}")
        env_values: dict[str, str] = {}
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env_values[k.strip()] = v.strip().strip('"').strip("'")
        secret_key = env_values.get("SECRET_KEY", "")
        if len(secret_key) < 32 or secret_key in WEAK_SECRETS:
            raise VerificationError("Generated .env SECRET_KEY is missing or weak")
        db_url = env_values.get("DATABASE_URL", "")
        if not db_url.startswith("sqlite:///"):
            raise VerificationError(f"Expected SQLite DATABASE_URL in isolated runtime, got {db_url.split(':', 1)[0]}")
        db_path_raw = urllib.parse.unquote(db_url[len("sqlite:///"):])
        db_path = Path(db_path_raw)
        if not db_path.is_absolute():
            db_path = (self.runtime_dir / db_path).resolve()
        if self.runtime_dir not in db_path.resolve().parents:
            raise VerificationError(f"SQLite DB is outside temp runtime dir: {db_path}")
        self.secrets.append(secret_key)
        return f"wheel installed in isolated venv; init ok; random SECRET_KEY ({len(secret_key)} chars) and SQLite path confined to work dir"

    def start_backend(self) -> str:
        py = venv_python(self.venv_dir)
        exe = console_script(self.venv_dir, "teacher-desk")
        self.backend_port = free_port()
        env = self.clean_subprocess_env()
        if exe.is_file():
            cmd = [str(exe), "--host", "127.0.0.1", "--port", str(self.backend_port), "--data-dir", str(self.runtime_dir), "--no-xlsx"]
        else:
            cmd = [str(py), "-m", "app.cli", "--host", "127.0.0.1", "--port", str(self.backend_port), "--data-dir", str(self.runtime_dir), "--no-xlsx"]
        proc = self.start_process(cmd, cwd=self.runtime_dir, env=env, log_name="backend-server.log")
        self.base_url = f"http://127.0.0.1:{self.backend_port}"

        deadline = time.time() + 60
        while time.time() < deadline:
            if proc.poll() is not None:
                raise VerificationError(f"Backend exited early (code {proc.returncode}):\n{tail_file(proc._teacher_desk_log)}")  # type: ignore[attr-defined]
            try:
                status, _, body = http_request(f"{self.base_url}/health", timeout=3)
                if status == 200:
                    return f"backend healthy at 127.0.0.1:{self.backend_port} ({body.decode('utf-8', errors='replace')[:80]})"
            except Exception:
                pass
            time.sleep(0.5)
        raise VerificationError(f"Backend did not become healthy within 60s:\n{tail_file(proc._teacher_desk_log)}")  # type: ignore[attr-defined]

    def _login(self, username: str, password: str) -> str:
        body = urllib.parse.urlencode({"username": username, "password": password}).encode("utf-8")
        status, _, raw = http_request(
            f"{self.base_url}/api/auth/login", method="POST", data=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        if status != 200:
            raise VerificationError(f"Login for {username} returned HTTP {status}: {raw.decode('utf-8', errors='replace')[:200]}")
        token = json.loads(raw.decode("utf-8"))["access_token"]
        self.secrets.append(token)
        return token

    @staticmethod
    def _bearer(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    def _assert_html_with_assets(self, path: str, expected_prefix: str | None = None) -> str:
        status, ctype, raw = http_request(f"{self.base_url}{path}")
        text = raw.decode("utf-8", errors="replace")
        if status != 200 or ("html" not in ctype.lower() and "<html" not in text.lower()):
            raise VerificationError(f"{path} did not return HTML (status={status}, content-type={ctype})")
        parser = AssetParser()
        parser.feed(text)
        assets = parser.scripts + parser.styles
        if not assets:
            raise VerificationError(f"{path} HTML contained no script/link assets")
        checked = 0
        for asset in assets:
            if expected_prefix and not asset.startswith(expected_prefix):
                raise VerificationError(f"{path} asset {asset} does not start with {expected_prefix}")
            url = urllib.parse.urljoin(self.base_url + "/", asset)
            a_status, _, _ = http_request(url)
            if a_status != 200:
                raise VerificationError(f"Asset {asset} returned HTTP {a_status}")
            checked += 1
        return f"{path} -> 200 HTML ({checked} assets 200)"

    def check_backend_http(self) -> str:
        admin_token = self._login("admin", "admin123")
        teacher_token = self._login("teacher1", "123456")

        status, _, _ = http_request(f"{self.base_url}/openapi.json")
        if status != 200:
            raise VerificationError(f"/openapi.json returned {status}")
        for ep in ("/api/auth/me", "/api/classes", "/api/students", "/api/subjects", "/api/scores", "/api/semesters", "/api/dashboard/stats"):
            st, _, _ = http_request(f"{self.base_url}{ep}", headers=self._bearer(admin_token))
            if st != 200:
                raise VerificationError(f"{ep} with admin token returned HTTP {st}")

        st_forbidden, _, _ = http_request(f"{self.base_url}/api/users", headers=self._bearer(teacher_token))
        if st_forbidden != 403:
            raise VerificationError(f"teacher1 GET /api/users expected 403, got {st_forbidden}")

        details = [
            self._assert_html_with_assets(p) for p in ("/", "/login", "/dashboard", "/students")
        ]
        details += [self._assert_html_with_assets(p, expected_prefix="/parent/") for p in ("/parent/", "/parent/login", "/parent/scores")]

        st404, ctype404, _ = http_request(f"{self.base_url}/api/teacher-desk-nonexistent-endpoint-404")
        if st404 != 404 or "html" in ctype404.lower():
            raise VerificationError(f"Unknown /api route expected JSON 404, got status={st404} content-type={ctype404}")

        return f"login admin+teacher ok; 7 admin endpoints 200; teacher /api/users 403; {len(details)} HTML pages+assets 200; unknown API 404 JSON"

    def _install_and_run_npm(self, label: str, tgz: Path, expected_pkg: str, default_port: int) -> str:
        npm_dir = self.work_dir / f"npm-{label}"
        npm_dir.mkdir(parents=True, exist_ok=True)
        (npm_dir / "package.json").write_text(
            json.dumps({"name": f"verify-{label}", "version": "1.0.0", "private": True}) + "\n", encoding="utf-8"
        )
        self.run_subprocess_logged(
            [npm_executable(), "install", "--ignore-scripts", "--no-audit", "--no-fund", str(tgz)],
            cwd=npm_dir,
            env=self.clean_subprocess_env(),
            timeout=300,
            log_name=f"npm-install-{label}.log",
        )
        serve_mjs = npm_dir / "node_modules" / expected_pkg / "bin" / "serve.mjs"
        if not serve_mjs.is_file():
            raise VerificationError(f"Expected serve.mjs missing after npm install: {serve_mjs}")

        node_exe = shutil.which("node")
        if not node_exe:
            raise VerificationError("node executable not found in PATH")
        node_port = free_port()
        env = self.clean_subprocess_env(API_TARGET=f"http://127.0.0.1:{self.backend_port}", PORT=str(node_port))
        proc = self.start_process(
            [node_exe, str(serve_mjs), "--host", "127.0.0.1", "--port", str(node_port)],
            cwd=npm_dir, env=env, log_name=f"serve-{label}.log",
        )
        base = f"http://127.0.0.1:{node_port}"
        try:
            deadline = time.time() + 30
            while time.time() < deadline:
                if proc.poll() is not None:
                    raise VerificationError(f"{label} serve.mjs exited early:\n{tail_file(proc._teacher_desk_log)}")  # type: ignore[attr-defined]
                try:
                    st, _, _ = http_request(f"{base}/", timeout=2)
                    if st == 200:
                        break
                except Exception:
                    pass
                time.sleep(0.3)
            else:
                raise VerificationError(f"{label} serve.mjs did not respond on port {node_port}:\n{tail_file(proc._teacher_desk_log)}")  # type: ignore[attr-defined]

            routes = ("/", "/students", "/assets/nonexistent.js") if label == "web" else ("/", "/login", "/scores")
            for r in routes:
                st, _, raw = http_request(f"{base}{r}")
                if r.startswith("/assets/"):
                    if st != 404:
                        raise VerificationError(f"{label} missing asset expected 404, got {st}")
                    continue
                if st != 200 or "<" not in raw.decode("utf-8", errors="replace"):
                    raise VerificationError(f"{label} {r} expected HTML 200, got {st}")

            # Check HTML assets directly
            st, _, html_raw = http_request(f"{base}/")
            parser = AssetParser()
            parser.feed(html_raw.decode("utf-8", errors="replace"))
            for asset in parser.scripts + parser.styles:
                asset_url = urllib.parse.urljoin(base + "/", asset)
                ast_, _, _ = http_request(asset_url)
                if ast_ != 200:
                    raise VerificationError(f"{label} asset {asset} failed HTTP {ast_}")

            for proxy_path in ("/health", "/api/settings/public"):
                pst, pctype, _ = http_request(f"{base}{proxy_path}")
                if pst != 200 or "json" not in pctype.lower():
                    raise VerificationError(f"{label} proxy {proxy_path} expected JSON 200, got {pst} ({pctype})")
        finally:
            self.stop_process(proc)
            if proc in self.processes:
                self.processes.remove(proc)
        return f"{label} tgz installed in clean npm prefix; SPA routes/assets + /api & /health proxy verified"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Teacher Desk black-box package acceptance verifier (stdlib only)")
    parser.add_argument("--zip", default=None, help="Path to teacher-desk-*-acceptance.zip")
    parser.add_argument("--bundle-dir", default=None, help="Path to extracted acceptance directory")
    parser.add_argument("--work-dir", default=None, help="Working directory for venv, DB, npm prefixes and logs")
    parser.add_argument("--keep-work-dir", action="store_true", help="Keep temporary work dir on success (failure always keeps work_dir and copies redacted logs)")
    parser.add_argument("--report", default=None, help="JSON report output path")
    parser.add_argument("--skip-npm-packages", action="store_true", help="Skip npm tgz install and serve.mjs checks")
    args = parser.parse_args(argv)

    if args.zip and args.bundle_dir:
        parser.error("Specify either --zip or --bundle-dir, not both")

    original_cwd = Path.cwd()
    verifier = Verifier(args)
    verifier.work_dir.mkdir(parents=True, exist_ok=True)
    verifier.logs_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_source() -> str:
        verifier.source_dir = verifier.resolve_source()
        return str(verifier.source_dir)

    success = False
    try:
        # Change process cwd away from the source tree so nothing can accidentally import source code.
        os.chdir(str(verifier.work_dir))
        if verifier.run_check("resolve_source", _resolve_source):
            if verifier.run_check("archive_checksums_and_manifest", verifier.check_archive):
                if verifier.run_check("venv_pip_install_and_init", verifier.setup_venv_and_init):
                    if verifier.run_check("start_packaged_backend", verifier.start_backend):
                        verifier.run_check("backend_http_auth_permissions_dual_spa", verifier.check_backend_http)
                        if not args.skip_npm_packages:
                            verifier.run_check(
                                "npm_web_tgz_static_and_proxy",
                                lambda: verifier._install_and_run_npm(
                                    "web",
                                    next((verifier.source_dir / "packages").glob("*web*.tgz")),  # type: ignore[arg-type]
                                    "@teacher-desk/web",
                                    3000,
                                ),
                            )
                            verifier.run_check(
                                "npm_parent_tgz_static_and_proxy",
                                lambda: verifier._install_and_run_npm(
                                    "parent",
                                    next((verifier.source_dir / "packages").glob("*parent*.tgz")),  # type: ignore[arg-type]
                                    "@teacher-desk/parent",
                                    5174,
                                ),
                            )
        success = bool(verifier.checks) and all(c["status"] == "passed" for c in verifier.checks)
    except Exception as exc:
        verifier.checks.append({
            "name": "fatal_error", "status": "failed", "duration_ms": 0.0,
            "detail": redact_secrets(str(exc), verifier.secrets),
        })
        success = False
    finally:
        # Restore cwd BEFORE removing work_dir: on Windows a process cannot delete its own cwd.
        os.chdir(str(original_cwd))
        try:
            verifier.cleanup(success)
        finally:
            verifier.write_report(success)

    return 0 if success else 1


if __name__ == "__main__":
    raise SystemExit(main())
