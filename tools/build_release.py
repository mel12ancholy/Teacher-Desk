#!/usr/bin/env python3
"""Build Teacher Desk release artifacts (wheel, two npm tgz packages, acceptance zip).

Usage:
    python tools/build_release.py

Only standard library + external `node`/`npm` subprocesses are used by the generated
`verify.py`; this builder itself uses stdlib + installed `build`/`setuptools`/`wheel`.
Never runs any git write command.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10
    import tomli as tomllib  # type: ignore[no-redef]

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DOMAINS = [
    "auth", "users", "classes", "students", "subjects", "teachers", "semesters",
    "scores", "analytics", "dashboard", "attendance", "seating", "conduct",
    "points", "homework", "notifications", "parent", "settings", "logs", "page_access",
]
SHA256_FILENAME = "SHA256SUMS.txt"
MANIFEST_FILENAME = "manifest.json"

STAGING_PACKAGES = {
    "web": {
        "name": "@teacher-desk/web",
        "bin_name": "teacher-desk-web",
        "title": "Teacher Desk Teacher Frontend",
    },
    "parent": {
        "name": "@teacher-desk/parent",
        "bin_name": "teacher-desk-parent",
        "title": "Teacher Desk Parent Portal Frontend",
    },
}

def build_acceptance_readme(version: str) -> str:
    """Version-parameterized README-ACCEPTANCE.md content written into every acceptance zip."""
    return f"""# Teacher Desk {version} Acceptance Bundle / 验收包说明

## 中文说明

本压缩包用于在**不依赖项目源码**的机器上做黑盒验收。包内包含：

- `packages/`：`teacher-desk` Python wheel、`@teacher-desk/web` 与 `@teacher-desk/parent` 两个独立 npm `.tgz` 包
- `verify.py`：仅依赖 Python 标准库及外部 `node`/`npm` 子进程的自动验收脚本
- `manifest.json`：版本、git SHA、构建时间与各文件 SHA-256 / 大小清单
- `SHA256SUMS.txt`：本压缩包内除自身以外全部文件的 SHA-256 校验值
- `README.md`：项目主说明；`docs/`：完整架构、功能与交付文档

### 一键自动验收

要求：Python 3.10+、Node.js >= 20.19（建议 22）与 npm；机器需能获取 wheel 依赖（可提前配置 `PIP_INDEX_URL` 或 `PIP_FIND_LINKS`）。

```bash
# 解压后在本目录执行（推荐直接以 bundle 目录模式运行；同目录只有一个验收 zip 时直接 python verify.py 也可）
python verify.py --bundle-dir .

# 或者在能访问原始 zip 的位置执行
python verify.py --zip teacher-desk-{version}-acceptance.zip
```

脚本会在临时目录创建隔离 venv、安装 wheel 并用 `--init-only --no-xlsx` 初始化临时数据库，
随后启动服务检查 `/health`、OpenAPI、登录与角色越权 403、教师/家长 HTML 与静态资源、`/parent/` 前缀资源，
再安装两个 `.tgz` 并验证 `bin/serve.mjs` 的 SPA fallback 与 `/api`、`/health` 代理。
全部检查结束后自动关闭子进程并清理临时环境（默认写 `acceptance-report.json`）。

常用参数：`--work-dir DIR`（指定工作目录）、`--keep-work-dir`（成功时也保留临时工作目录；失败时无论是否传入都保留现场）、`--report PATH`（报告路径）、
`--skip-npm-packages`（跳过 `.tgz` 安装与代理验收）。

### 手动启动单包（wheel）

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate    Linux/macOS: source .venv/bin/activate
pip install packages/teacher_desk-{version}-py3-none-any.whl
teacher-desk
```

- 教师端：`http://localhost:8001/`（默认 `admin / admin123`，请立即改密）
- 家长端：`http://localhost:8001/parent/`（使用教师端「学生管理」生成的 8 位家长码）
- API 文档：`http://localhost:8001/docs`

### 手动使用独立前端 `.tgz`

```bash
# 全局安装：使用全局 bin 命令启动（不依赖当前目录的 node_modules）
npm install -g packages/teacher-desk-web-{version}.tgz
API_TARGET=http://127.0.0.1:8001 teacher-desk-web --port 3000

# 项目内局部安装（包落在 node_modules/@teacher-desk/web/ 下）：
npm install packages/teacher-desk-web-{version}.tgz
# 下面 npx 与 node_modules 路径均以该局部安装为前提：
API_TARGET=http://127.0.0.1:8001 npx teacher-desk-web --port 3000
# 或：node node_modules/@teacher-desk/web/bin/serve.mjs --port 3000 --api-target http://127.0.0.1:8001
```

---

## English Summary

This zip is a self-contained black-box acceptance bundle. Run `python verify.py --bundle-dir .`
after extracting (or `python verify.py --zip <path-to-zip>`). It verifies SHA-256 checksums and the
manifest, installs the wheel into an isolated temporary venv, boots `teacher-desk` against a temporary
SQLite database, checks API/auth/permission and dual-SPA routes/assets, then installs both npm `.tgz`
archives and checks static hosting plus `/api` and `/health` proxying. Child processes and temporary
files are cleaned up automatically; a redacted JSON report is written (`acceptance-report.json`).
"""


def read_project_version(root: Path) -> str:
    data = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
    return str(data["project"]["version"])


def build_staging_package_json(package_key: str, version: str) -> dict:
    """Pure staging package.json factory for publishable tgz archives (no workspace deps)."""
    if package_key not in STAGING_PACKAGES:
        raise ValueError(f"Unknown staging package key: {package_key!r}")
    spec = STAGING_PACKAGES[package_key]
    return {
        "name": spec["name"],
        "version": version,
        "description": f"{spec['title']} prebuilt dist and zero-dependency static/proxy server",
        "type": "module",
        "bin": {spec["bin_name"]: "bin/serve.mjs"},
        "files": ["dist", "bin"],
        "engines": {"node": ">=20.19"},
    }


def build_staging_readme(package_key: str, version: str) -> str:
    spec = STAGING_PACKAGES[package_key]
    bin_name = spec["bin_name"]
    pkg_name = spec["name"]
    return f"""# {spec['title']} (`{pkg_name}`)

Prebuilt Teacher Desk {spec['title']} (v{version}) with a zero-dependency Node static server and
`/api` + `/health` reverse proxy. No `workspace:` dependencies are included.

## Usage / 使用方法

```bash
npm install ./teacher-desk-{package_key}-{version}.tgz
# or run directly after installing the tarball into a project:
API_TARGET=http://127.0.0.1:8001 npx {bin_name} --port {3000 if package_key == 'web' else 5174}
# or without global/bin link:
API_TARGET=http://127.0.0.1:8001 node node_modules/{pkg_name}/bin/serve.mjs --port {3000 if package_key == 'web' else 5174}
```

Options / 参数:
- CLI: `--host` (default `0.0.0.0`), `--port`, `--api-target`, `--dist`
- Env / 环境变量: `HOST`, `PORT`, `API_TARGET` (default `http://127.0.0.1:8001`), `DIST_DIR`

Routes / 路由:
- Non-file routes fall back to `index.html` (SPA history routing); missing `/assets/*` return 404.
- `/api`, `/api/*` and `/health` are proxied to `API_TARGET` preserving method, body and client IP (`X-Forwarded-For`).
"""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build_sha256sums_text(entries: dict[str, bytes]) -> str:
    """Build sha256sum-compatible text (`<hex>  <relpath>`), excluding SHA256SUMS.txt itself."""
    lines = [
        f"{sha256_bytes(data)}  {name}"
        for name, data in sorted(entries.items())
        if name != SHA256_FILENAME
    ]
    return "".join(f"{line}\n" for line in lines)


def build_manifest_dict(version: str, git_sha: str, build_time_utc: str, entries: dict[str, bytes]) -> dict:
    files = [
        {"path": name, "sha256": sha256_bytes(data), "size": len(data)}
        for name, data in sorted(entries.items())
        if name not in (SHA256_FILENAME, MANIFEST_FILENAME)
    ]
    return {
        "version": version,
        "git_sha": git_sha,
        "build_time_utc": build_time_utc,
        "files": files,
    }


def npm_executable() -> str:
    return shutil.which("npm.cmd") or shutil.which("npm") or "npm"


def run_logged(cmd: list[str], *, cwd: Path, env: dict[str, str] | None = None, timeout: int = 600) -> subprocess.CompletedProcess:
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Command failed ({proc.returncode}): {' '.join(cmd)}\n"
            f"--- stdout ---\n{(proc.stdout or '')[-4000:]}\n--- stderr ---\n{(proc.stderr or '')[-4000:]}"
        )
    return proc


def safe_clean_release_dir(root: Path) -> Path:
    target = (root / "release-dist").resolve()
    if target != root.resolve() / "release-dist" or root.resolve() not in target.parents:
        raise RuntimeError(f"Refusing to clean unexpected path: {target}")
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    return target


def copy_tree(src: Path, dst: Path) -> None:
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)


def build_staging_tgz(
    root: Path,
    package_key: str,
    version: str,
    staging_root: Path,
    pack_dest: Path,
) -> Path:
    staging_dir = staging_root / package_key
    if staging_dir.exists():
        shutil.rmtree(staging_dir)
    shutil.copytree(root / "apps" / package_key / "dist", staging_dir / "dist")
    bin_dir = staging_dir / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    serve_src = root / "apps" / package_key / "bin" / "serve.mjs"
    if not serve_src.is_file():
        raise FileNotFoundError(f"Missing standalone static server: {serve_src}")
    shutil.copy2(serve_src, bin_dir / "serve.mjs")
    pkg_json = build_staging_package_json(package_key, version)
    (staging_dir / "package.json").write_text(
        json.dumps(pkg_json, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (staging_dir / "README.md").write_text(build_staging_readme(package_key, version), encoding="utf-8")

    pack_dest.mkdir(parents=True, exist_ok=True)
    before = set(pack_dest.glob("*.tgz"))
    proc = run_logged(
        [npm_executable(), "pack", str(staging_dir), "--pack-destination", str(pack_dest)],
        cwd=root,
        timeout=300,
    )
    new_tgzs = [p for p in pack_dest.glob("*.tgz") if p not in before]
    if len(new_tgzs) == 1:
        return new_tgzs[0]
    stdout_lines = [ln.strip() for ln in (proc.stdout or "").splitlines() if ln.strip()]
    for candidate in reversed(stdout_lines):
        p = pack_dest / candidate
        if p.is_file():
            return p
    expected = pack_dest / f"{STAGING_PACKAGES[package_key]['bin_name']}-{version}.tgz"
    if expected.is_file():
        return expected
    raise RuntimeError(f"npm pack produced no identifiable tgz in {pack_dest}")


def verify_tgz_archive(tgz_path: Path) -> None:
    with tarfile.open(tgz_path, "r:gz") as tf:
        names = set(tf.getnames())
        for required in ("package/dist/index.html", "package/bin/serve.mjs", "package/package.json"):
            if required not in names:
                raise RuntimeError(f"{tgz_path.name} missing {required}")
        raw = tf.extractfile("package/package.json")
        assert raw is not None
        pkg = json.loads(raw.read().decode("utf-8"))
        serialized = json.dumps(pkg)
        if "workspace:" in serialized:
            raise RuntimeError(f"{tgz_path.name} package.json still references workspace:")
        if pkg.get("dependencies") or pkg.get("devDependencies"):
            raise RuntimeError(f"{tgz_path.name} package.json must not declare runtime dependencies")


def verify_wheel_archive(wheel_path: Path) -> None:
    if not zipfile.is_zipfile(wheel_path):
        raise RuntimeError(f"Wheel is not a valid zip: {wheel_path}")
    with zipfile.ZipFile(wheel_path) as zf:
        names = set(zf.namelist())
        required = {
            "app/static/web/index.html",
            "app/static/parent/index.html",
            "app/alembic/script.py.mako",
        }
        for d in BACKEND_DOMAINS:
            required.add(f"app/modules/{d}/router.py")
        missing = sorted(r for r in required if r not in names)
        if missing:
            raise RuntimeError(f"Wheel missing required entries: {missing[:10]}")
        versions = [n for n in names if n.startswith("app/alembic/versions/") and n.endswith(".py")]
        if not versions:
            raise RuntimeError("Wheel contains no app/alembic/versions/*.py migration scripts")
        if not any(n.endswith(".dist-info/entry_points.txt") for n in names):
            raise RuntimeError("Wheel missing dist-info/entry_points.txt")


def collect_docs_entries(root: Path) -> dict[str, bytes]:
    entries: dict[str, bytes] = {}
    docs_dir = root / "docs"
    for p in sorted(docs_dir.rglob("*")):
        if not p.is_file():
            continue
        if "__pycache__" in p.parts or ".cache" in p.parts:
            continue
        rel = p.relative_to(root).as_posix()
        entries[rel] = p.read_bytes()
    return entries


def git_head_sha(root: Path) -> str:
    try:
        r = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=str(root), capture_output=True, text=True, timeout=20
        )
        return (r.stdout or "").strip() if r.returncode == 0 else "unknown"
    except Exception:
        return "unknown"


def write_zip(zip_path: Path, entries: dict[str, bytes]) -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for name in sorted(entries):
            zf.writestr(name, entries[name])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build Teacher Desk release artifacts")
    parser.parse_args(argv)
    root = ROOT.resolve()

    version = read_project_version(root)
    run_logged([sys.executable, str(root / "scripts" / "sync_or_check_version.py"), "--check"], cwd=root)

    release_dir = safe_clean_release_dir(root)
    packages_dest = release_dir / "packages"
    packages_dest.mkdir(parents=True, exist_ok=True)

    staging_parent = Path(tempfile.mkdtemp(prefix="teacher-desk-staging-"))
    wheel_tmp = staging_parent / "wheel-out"
    wheel_tmp.mkdir(parents=True, exist_ok=True)
    cached_dist_parent = staging_parent / "root-dist-cache"
    cached_dist_parent.mkdir(parents=True, exist_ok=True)

    static_dir = root / "app" / "static"
    static_preexisted = static_dir.exists()
    before_egg_infos = set(root.glob("*.egg-info"))

    try:
        # 1. Normal root-base build for both apps
        env_root = os.environ.copy()
        env_root.pop("VITE_APP_BASE", None)
        env_root["VITE_APP_BASE"] = "/"
        run_logged(["npm", "run", "build"] if os.name != "nt" else ["npm.cmd", "run", "build"], cwd=root, env=env_root, timeout=900)

        for key in ("web", "parent"):
            dist_src = root / "apps" / key / "dist"
            if not (dist_src / "index.html").is_file():
                raise RuntimeError(f"Expected dist/index.html after normal build: {dist_src}")
            copy_tree(dist_src, cached_dist_parent / key)

        # 2. Standalone npm staging packages from root-base dist
        tgz_paths: dict[str, Path] = {}
        for key in ("web", "parent"):
            tgz_path = build_staging_tgz(root, key, version, staging_parent / "npm-staging", packages_dest)
            verify_tgz_archive(tgz_path)
            tgz_paths[key] = tgz_path

        # 3. Embedded wheel build (teacher at base '/', parent at base '/parent/')
        env_parent = os.environ.copy()
        env_parent["VITE_APP_BASE"] = "/parent/"
        run_logged(
            [npm_executable(), "run", "build", "--workspace=@teacher-desk/parent"],
            cwd=root,
            env=env_parent,
            timeout=900,
        )
        copy_tree(root / "apps" / "web" / "dist", static_dir / "web")
        copy_tree(root / "apps" / "parent" / "dist", static_dir / "parent")

        # Remove any stale build/ tree first: setuptools build_py merges into build/lib without
        # pruning old hashed static assets from a previous wheel build.
        shutil.rmtree(root / "build", ignore_errors=True)
        run_logged(
            [sys.executable, "-m", "build", "--wheel", "--no-isolation", "--outdir", str(wheel_tmp)],
            cwd=root,
            timeout=900,
        )

        wheels = sorted(wheel_tmp.glob("teacher_desk-*.whl")) or sorted(wheel_tmp.glob("*.whl"))
        if len(wheels) != 1:
            raise RuntimeError(f"Expected exactly one wheel in {wheel_tmp}, found {wheels}")
        wheel_path = wheels[0]
        verify_wheel_archive(wheel_path)

        # 4. Copy flat package files to release-dist root (for Release asset upload)
        flat_wheel = release_dir / wheel_path.name
        shutil.copy2(wheel_path, flat_wheel)
        flat_tgzs: dict[str, Path] = {}
        for key, tgz_path in tgz_paths.items():
            dst = release_dir / tgz_path.name
            shutil.copy2(tgz_path, dst)
            flat_tgzs[key] = dst

        # 5. Assemble acceptance zip in memory (payload -> manifest -> internal SHA256SUMS)
        zip_name = f"teacher-desk-{version}-acceptance.zip"
        zip_entries: dict[str, bytes] = {
            f"packages/{flat_wheel.name}": flat_wheel.read_bytes(),
            f"packages/{flat_tgzs['web'].name}": flat_tgzs["web"].read_bytes(),
            f"packages/{flat_tgzs['parent'].name}": flat_tgzs["parent"].read_bytes(),
            "verify.py": (root / "tools" / "verify_package.py").read_bytes(),
            "README.md": (root / "README.md").read_bytes(),
            "README-ACCEPTANCE.md": build_acceptance_readme(version).encode("utf-8"),
        }
        zip_entries.update(collect_docs_entries(root))

        manifest = build_manifest_dict(version, git_head_sha(root), dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), zip_entries)
        manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        zip_entries[MANIFEST_FILENAME] = manifest_bytes
        zip_entries[SHA256_FILENAME] = build_sha256sums_text(zip_entries).encode("utf-8")

        zip_tmp = staging_parent / zip_name
        write_zip(zip_tmp, zip_entries)
        zip_path = release_dir / zip_name
        shutil.copy2(zip_tmp, zip_path)

        # Extracted acceptance directory for local/CI direct verification
        acceptance_dir = release_dir / "acceptance"
        with zipfile.ZipFile(zip_path) as zf:
            zf.extractall(acceptance_dir)

        # Top-level manifest, README and SHA256SUMS (5 files hashed, excluding itself and later reports)
        shutil.copy2(root / "README.md", release_dir / "README.md")
        (release_dir / MANIFEST_FILENAME).write_bytes(manifest_bytes)
        top_hash_targets = {
            zip_name: zip_path.read_bytes(),
            flat_wheel.name: flat_wheel.read_bytes(),
            flat_tgzs["web"].name: flat_tgzs["web"].read_bytes(),
            flat_tgzs["parent"].name: flat_tgzs["parent"].read_bytes(),
            MANIFEST_FILENAME: manifest_bytes,
        }
        # Write bytes with LF explicitly so Git Bash `sha256sum -c` also works when built on Windows.
        (release_dir / SHA256_FILENAME).write_bytes(build_sha256sums_text(top_hash_targets).encode("utf-8"))

        print("Release build complete:")
        for p in sorted(release_dir.iterdir()):
            if p.is_file():
                print(f"  {p.resolve()} ({p.stat().st_size} bytes)")
        print(f"  {acceptance_dir.resolve()}/ (extracted acceptance bundle)")
        return 0
    finally:
        # Restore app/static and root-base dist state
        if (static_dir / "web").exists():
            shutil.rmtree(static_dir / "web", ignore_errors=True)
        if (static_dir / "parent").exists():
            shutil.rmtree(static_dir / "parent", ignore_errors=True)
        if not static_preexisted and static_dir.exists():
            try:
                static_dir.rmdir()
            except OSError:
                pass
        for key in ("web", "parent"):
            cached = cached_dist_parent / key
            target = root / "apps" / key / "dist"
            if cached.is_dir():
                copy_tree(cached, target)
        shutil.rmtree(root / "build", ignore_errors=True)
        for egg in root.glob("*.egg-info"):
            if egg not in before_egg_infos and egg.exists():
                shutil.rmtree(egg, ignore_errors=True)
        shutil.rmtree(staging_parent, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
