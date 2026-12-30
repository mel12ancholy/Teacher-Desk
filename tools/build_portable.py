#!/usr/bin/env python3
"""Build a self-contained Windows x64 portable zip for non-technical end users.

The resulting zip contains:
  - Python 3.11 runtime copied from the build machine's base Python installation
    (interpreter DLLs, stdlib ``Lib`` and ``DLLs``, isolated via ``python3XX._pth``);
  - the project ``app`` package (with prebuilt teacher/parent SPA assets and Alembic
    migrations from the built wheel) plus all runtime dependencies installed into
    ``runtime/Lib/site-packages``;
  - ``Start Teacher Desk.bat`` pure-ASCII one-click launcher and ``使用说明.txt`` (UTF-8 BOM).

End users need neither Python, Node.js nor an external database server: SQLite
(``data/ddclass.db``) and ``data/.env`` are auto-created on first launch.

Usage:
    python tools/build_portable.py [--skip-wheel-build]
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PORTABLE_TOP_DIR = "TeacherDesk"
PORTABLE_DEFAULT_PORT = 8001
PORTABLE_LAUNCHER_NAME = "Start Teacher Desk.bat"

try:
    import tomllib
except ModuleNotFoundError:  # pragma: no cover - Python 3.10 fallback
    import tomli as tomllib  # type: ignore[no-redef]


def load_version(root: Path = ROOT) -> str:
    with open(root / "pyproject.toml", "rb") as fh:
        return str(tomllib.load(fh)["project"]["version"])


def python_pth_lines(py_major: int, py_minor: int) -> str:
    """Isolated sys.path file placed next to python.exe (relative to runtime dir)."""
    return "\n".join([".", "Lib", "Lib\\site-packages", "import site", ""])


def build_start_bat(default_port: int = PORTABLE_DEFAULT_PORT) -> str:
    """Pure-ASCII CRLF batch launcher (parses identically on CP437/CP936/CP65001).

    Pass port as optional %1. Set TEACHER_DESK_NO_BROWSER=1 to skip browser auto-open.
    Console prompts are ASCII by design so Chinese GBK trail bytes can never be
    misread as cmd metacharacters on non-Chinese Windows locales.
    """
    lines = [
        "@echo off",
        "setlocal",
        'cd /d "%~dp0"',
        "set \"PORT=%~1\"",
        f'if "%PORT%"=="" set "PORT={default_port}"',
        "title Teacher Desk (Port %PORT%)",
        "echo ============================================================",
        "echo   Teacher Desk is starting...",
        "echo   First launch creates SQLite database automatically (5-15s).",
        "echo   Teacher web : http://localhost:%PORT%/",
        "echo   Parent web  : http://localhost:%PORT%/parent/",
        "echo   SQLite file : %~dp0data\\ddclass.db",
        "echo   Close this window (or press Ctrl+C) to stop the server.",
        "echo   See readme txt file (UTF-8) for Chinese instructions.",
        "echo ============================================================",
        'if not defined TEACHER_DESK_NO_BROWSER start "" /min cmd /c "timeout /t 5 /nobreak >nul & start http://localhost:%PORT%/"',
        '"%~dp0runtime\\python.exe" -B -m app.cli --data-dir "%~dp0data" --port %PORT%',
        "echo.",
        "echo Server stopped. Press any key to close this window...",
        "pause >nul",
        "",
    ]
    return "\r\n".join(lines)


def build_portable_readme(version: str) -> str:
    return (
        "Teacher Desk（班主任工作台）绿色免安装版 使用说明\n"
        f"版本：v{version}（Windows 64 位）\n"
        "\n"
        "一、运行环境\n"
        "  - Windows 10 / 11 64 位电脑。\n"
        "  - 不需要安装 Python、Node.js，也不需要安装 MySQL/PostgreSQL 等数据库服务。\n"
        "  - 程序内置 Python 运行时，数据库使用项目自带的 SQLite（单文件数据库）。\n"
        "\n"
        "二、如何启动与停止\n"
        "  1. 将压缩包完整解压到普通文件夹（例如 D:\\TeacherDesk\\），不要放在需要管理员权限的\n"
        "     C:\\Program Files 目录中。\n"
        f"  2. 双击「{PORTABLE_LAUNCHER_NAME}」（纯英文脚本与文件名，兼容中英文 Windows）。\n"
        "     首次启动会自动生成配置和数据库，约需 5~15 秒。\n"
        "     黑色窗口内显示英文提示属于正常现象（为避免不同系统代码页导致中文脚本乱码）。\n"
        "  3. 稍等约 5 秒浏览器会自动打开；若未自动打开，请手动访问：\n"
        "       教师端：http://localhost:8001/\n"
        "       家长端：http://localhost:8001/parent/\n"
        f"  4. 想修改端口：在命令行执行 `{PORTABLE_LAUNCHER_NAME} 8002`（后面的数字即端口号）。\n"
        "  5. 停止服务：在黑色运行窗口中按 Ctrl+C，或直接关闭该窗口。\n"
        "\n"
        "三、默认账号（首次登录后请立即修改密码）\n"
        "  - 管理员：admin / admin123\n"
        "  - 班主任演示账号：teacher1 / 123456\n"
        "  - 家长端：登录教师端后，在「学生管理」为学生生成 8 位家长码，凭家长码查询。\n"
        "\n"
        "四、数据保存与升级\n"
        "  - 所有数据库数据保存在解压目录下的 data\\ddclass.db。\n"
        "  - 密钥与配置保存在 data\\.env（请勿外发此文件）。\n"
        "  - 以后升级新版本：解压新版压缩包后，把旧文件夹里的 data 文件夹整个复制过来即可\n"
        "    保留原有学生、成绩、考勤、积分等全部数据。\n"
        "  - 备份数据：停止服务后复制 data\\ddclass.db 文件即可。\n"
        "\n"
        "五、局域网内给其他老师访问\n"
        "  - 本机启动后，同一局域网的其他电脑可用 http://<本机IP>:8001/ 访问。\n"
        "  - 若打不开，请在 Windows「防火墙和网络保护」中允许 Python/本程序通过专用网络。\n"
        "\n"
        "注意：本绿色包为本地/局域网自用版本；公网部署请改用带 HTTPS 反向代理的服务器方案。\n"
    )


def _ignore_stdlib(dir_path: str, names: list[str]) -> set[str]:
    skip = {
        "site-packages", "__pycache__", "test", "tests", "idlelib", "turtledemo", "tkinter",
        # Bundled pip/setuptools wheels and nested venv launcher exes are not needed at runtime
        "ensurepip", "venv",
    }
    ignored = {n for n in names if n in skip or n.endswith((".pyc", ".pyo"))}
    return ignored


def copy_python_runtime(runtime_dir: Path) -> None:
    """Copy a self-contained CPython win_amd64 runtime from sys.base_prefix."""
    base = Path(sys.base_prefix).resolve()
    if not (base / "python.exe").is_file() or not (base / "python311.dll").is_file():
        raise RuntimeError(
            f"Expected Python 3.11 base installation at {base} (python.exe and python311.dll required). "
            "Build the portable zip on Windows x64 with Python 3.11."
        )
    runtime_dir.mkdir(parents=True, exist_ok=True)

    for name in ("python.exe", "pythonw.exe", "python3.dll", "python311.dll", "LICENSE.txt"):
        src = base / name
        if src.is_file():
            shutil.copy2(src, runtime_dir / name)
    for dll in base.glob("vcruntime*.dll"):
        shutil.copy2(dll, runtime_dir / dll.name)

    # Put .pyd and DLLs directly in runtime root (standard embeddable layout):
    # root is on sys.path via `._pth` and is searched for dependent DLLs by Windows.
    dlls_dir = base / "DLLs"
    for item in dlls_dir.iterdir():
        if item.suffix.lower() in (".pyd", ".dll") and item.is_file():
            shutil.copy2(item, runtime_dir / item.name)

    shutil.copytree(base / "Lib", runtime_dir / "Lib", ignore=_ignore_stdlib)

    pth_name = f"python{sys.version_info[0]}{sys.version_info[1]}._pth"
    (runtime_dir / pth_name).write_text(python_pth_lines(*sys.version_info[:2]), encoding="utf-8")


def install_app_and_deps(wheel_path: Path, runtime_dir: Path) -> None:
    target = runtime_dir / "Lib" / "site-packages"
    target.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        "--no-compile",
        "--target",
        str(target),
        str(wheel_path),
    ]
    print("[portable] Installing wheel and runtime dependencies into isolated target...")
    proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900)
    if proc.returncode != 0:
        tail = "\n".join((proc.stdout + "\n" + proc.stderr).splitlines()[-40:])
        raise RuntimeError(f"pip install --target failed (rc={proc.returncode}):\n{tail}")
    print("[portable] Dependencies installed OK")

    for pycache in target.rglob("__pycache__"):
        shutil.rmtree(pycache, ignore_errors=True)
    for bindir in (target / "bin", target / "Scripts"):
        if bindir.is_dir():
            shutil.rmtree(bindir, ignore_errors=True)


def build_portable_zip(out_zip: Path, version: str, *, skip_wheel_build: bool = False) -> Path:
    wheel_path = ROOT / "release-dist" / f"teacher_desk-{version}-py3-none-any.whl"
    if not skip_wheel_build or not wheel_path.is_file():
        print("[portable] Running tools/build_release.py to build fresh embedded-frontend wheel...")
        subprocess.run([sys.executable, str(ROOT / "tools" / "build_release.py")], cwd=str(ROOT), check=True, timeout=900)
    if not wheel_path.is_file():
        raise FileNotFoundError(f"Built wheel not found: {wheel_path}")

    tmp = Path(tempfile.mkdtemp(prefix="teacher-desk-portable-"))
    try:
        stage_root = tmp / PORTABLE_TOP_DIR
        runtime_dir = stage_root / "runtime"
        copy_python_runtime(runtime_dir)
        install_app_and_deps(wheel_path, runtime_dir)

        (stage_root / PORTABLE_LAUNCHER_NAME).write_bytes(
            build_start_bat().encode("ascii")
        )
        (stage_root / "使用说明.txt").write_text(build_portable_readme(version), encoding="utf-8-sig")

        out_zip.parent.mkdir(parents=True, exist_ok=True)
        if out_zip.exists():
            out_zip.unlink()
        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for f in sorted(stage_root.rglob("*")):
                if f.is_file():
                    arc = f"{PORTABLE_TOP_DIR}/{f.relative_to(stage_root).as_posix()}"
                    zf.write(f, arc)
        print(f"[portable] Wrote portable zip: {out_zip} ({out_zip.stat().st_size} bytes)")
        return out_zip
    finally:
        def _onerr(fn, p, _exc):
            try:
                os.chmod(p, 0o700)
                fn(p)
            except Exception:
                pass
        shutil.rmtree(tmp, onerror=_onerr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build Windows x64 portable Teacher Desk zip")
    parser.add_argument("--skip-wheel-build", action="store_true", help="Reuse existing release-dist wheel")
    parser.add_argument("--out", type=Path, default=None, help="Output zip path")
    args = parser.parse_args(argv)

    version = load_version(ROOT)
    out_zip = args.out or (ROOT / "release-dist" / f"teacher-desk-{version}-win-x64-portable.zip")
    build_portable_zip(out_zip.resolve(), version, skip_wheel_build=args.skip_wheel_build)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
