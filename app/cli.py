"""Teacher Desk 命令行入口（console script `teacher-desk` 与 `python -m app.cli`）。

设计约束：argparse 解析必须发生在任何配置导入与文件写入之前，确保 `--help` 零副作用。
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
from typing import Any

from app import __version__


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="teacher-desk",
        description="Teacher Desk（班主任工作台）一键初始化与单端口服务启动",
    )
    parser.add_argument("--host", default=None, help="监听地址（默认取 .env BACKEND_HOST，缺省 0.0.0.0）")
    parser.add_argument("--port", type=int, default=None, help="监听端口（默认取 .env BACKEND_PORT，缺省 8001）")
    parser.add_argument("--reload", action="store_true", help="开发模式热重载（使用 app.main:app import string）")
    parser.add_argument("--init-only", action="store_true", help="仅初始化数据库与运行环境，不启动服务")
    parser.add_argument("--reset-db", action="store_true", help="清空数据库后重新初始化（危险：删除全部数据）")
    parser.add_argument("--no-xlsx", action="store_true", help="初始化时跳过七下期末.xlsx 学生与成绩种子")
    parser.add_argument("--data-dir", type=Path, default=None,
                        help="运行数据目录（默认 .env 与 ddclass.db 所在目录；teacher-desk 默认 cwd）")
    parser.add_argument("--env-file", type=Path, default=None,
                        help="指定 dotenv 文件路径（优先于 <data_dir>/.env）")
    parser.add_argument("--xlsx", type=Path, default=None,
                        help="指定用于种子导入的期末成绩 xlsx 路径（不存在则跳过）")
    parser.add_argument("--no-seed", action="store_true",
                        help="跳过用户/学期/班级等默认演示种子（仍建表并升级/登记 alembic head）")
    parser.add_argument("--no-ui", action="store_true",
                        help="仅提供 API 不托管 SPA 静态页面（GET / 返回 JSON）")
    parser.add_argument("--static-dir", type=Path, default=None,
                        help="自定义前端静态资源根目录（默认 app/static 或 TEACHER_DESK_STATIC_DIR）")
    parser.add_argument("--public", action="store_true",
                        help="本次启动临时开启 cpolar 公网隧道（等同 PUBLIC_ACCESS=true）")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return parser


def _detect_lan_ip() -> str:
    """探测本机局域网 IP（探测失败回退 127.0.0.1）"""
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def _start_public_tunnels(
    port: int | None = None,
    public_override: bool = False,
    settings_obj: Any | None = None,
) -> list:
    """PUBLIC_ACCESS=true 或 --public 时通过 cpolar 建立到本地服务端口的公网隧道。

    单端口架构下隧道直接映射后端端口（班主任 SPA、家长端 /parent 与 /api 同端口可达），
    cpolar 子进程列表返回给调用方用于退出清理。
    """
    import re
    import shutil
    import subprocess
    import threading

    if settings_obj is None:
        from app.core.config import settings as settings_obj

    if not (public_override or settings_obj.PUBLIC_ACCESS):
        return []

    print("[public] 公网访问模式已开启（PUBLIC_ACCESS=true 或 --public，测试完请及时关闭）")
    repo_tools_cpolar = Path(__file__).resolve().parent.parent / "tools" / "cpolar" / "cpolar.exe"
    candidates = []
    for p in (
        shutil.which("cpolar"),
        str(repo_tools_cpolar),
        str(Path.cwd() / "tools" / "cpolar" / "cpolar.exe"),
        r"C:\Program Files\cpolar\cpolar.exe",
        r"C:\Program Files (x86)\cpolar\cpolar.exe",
    ):
        if p and os.path.exists(p):
            candidates.append(p)
    if not candidates:
        print("[public] 警告: 未找到 cpolar（已尝试 PATH、tools\\cpolar\\cpolar.exe 及默认安装目录）")
        return []

    if not settings_obj.CPOLAR_AUTHTOKEN:
        print("[public] 警告: CPOLAR_AUTHTOKEN 为空，跳过公网隧道（仅本地启动）")
        return []

    cpolar = candidates[0]
    r = subprocess.run([cpolar, "authtoken", settings_obj.CPOLAR_AUTHTOKEN],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print(f"[public] 警告: cpolar authtoken 配置失败: {(r.stdout or r.stderr or '').strip()}")

    target_port = port if port is not None else settings_obj.BACKEND_PORT
    procs: list[Any] = []
    try:
        p = subprocess.Popen(
            [cpolar, "http", str(target_port), "-log", "stdout", "-log-level", "INFO"],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace",
            cwd=str(Path.cwd()),
        )
    except Exception as e:
        print(f"[public] 警告: 启动公网隧道失败: {e}")
        return []

    procs.append(p)

    def watch(proc=p):
        found = set()
        try:
            for line in proc.stdout:
                if "Tunnel established at" not in line and "->" not in line:
                    continue
                m = re.search(r"https?://[^\s'\"]+", line)
                if m and m.group(0) not in found:
                    print(f"[public] 公网地址: {m.group(0)}", flush=True)
                    found.add(m.group(0))
            if not found and proc.poll() is not None:
                print("[public] 警告: 公网隧道已退出（请检查 authtoken / 隧道额度）")
        except Exception:
            pass

    threading.Thread(target=watch, daemon=True).start()
    return procs


def _stop_public_tunnels(procs: list) -> None:
    """退出时清理 cpolar 子进程，避免隧道残留"""
    for p in procs:
        try:
            p.terminate()
        except Exception:
            pass


def main(argv: list[str] | None = None, *, default_data_dir: str | Path | None = None) -> int | None:
    """CLI 主入口：先解析参数，再准备 .env 与 os.environ，最后导入 config/main 执行初始化与服务。

    - teacher-desk / python -m app.cli 默认 data_dir = Path.cwd()；
    - run.py 委托时传 default_data_dir=仓库根目录，保持 python run.py 兼容。
    """
    parser = _build_parser()
    args = parser.parse_args(argv)  # --help / --version 在此直接退出，零文件副作用

    from app.bootstrap import ensure_runtime_env

    if args.data_dir is not None:
        data_dir = args.data_dir.expanduser().resolve()
    elif default_data_dir is not None:
        data_dir = Path(default_data_dir).expanduser().resolve()
    else:
        data_dir = Path.cwd().resolve()

    env_file = args.env_file.expanduser().resolve() if args.env_file is not None else None
    env_path = ensure_runtime_env(
        data_dir,
        env_file=env_file,
        backend_port=args.port or 8001,
        frontend_port=3000,
        parent_port=5174,
    )

    os.environ["TEACHER_DESK_ENV_FILE"] = str(env_path)
    os.environ["TEACHER_DESK_DATA_DIR"] = str(data_dir)

    # 仅用 python-dotenv 读取 DATABASE_URL 用于 --data-dir 隔离与 reload 子进程继承；
    # 其余 dotenv 键绝不写入/覆盖 os.environ，交由 Settings 保持原生「env > dotenv」优先级。
    from dotenv import dotenv_values

    dotenv_map = dotenv_values(str(env_path), encoding="utf-8")
    default_db_url = f"sqlite:///{(data_dir / 'ddclass.db').as_posix()}"
    dotenv_db = dotenv_map.get("DATABASE_URL")
    target_db_url = str(dotenv_db).strip() if dotenv_db and str(dotenv_db).strip() else default_db_url
    if args.data_dir is not None:
        # 显式 --data-dir 具有数据隔离语义：目标目录的 DB 优先于进程残留的 DATABASE_URL。
        os.environ["DATABASE_URL"] = target_db_url
    else:
        # 未显式传 --data-dir 时保留外部显式 DATABASE_URL（env > dotenv），未设置时补默认目标库供子进程继承。
        os.environ.setdefault("DATABASE_URL", target_db_url)

    if args.no_ui:
        os.environ["TEACHER_DESK_NO_UI"] = "1"
    if args.static_dir is not None:
        os.environ["TEACHER_DESK_STATIC_DIR"] = str(args.static_dir.expanduser().resolve())

    # 以下导入必须发生在 .env 与 os.environ 就绪之后；每次用新鲜 Settings() 实例读取当前 dotenv + env。
    from app.core.config import Settings
    from app.bootstrap import init_database

    cli_settings = Settings()

    init_database(
        reset=args.reset_db,
        with_xlsx=not args.no_xlsx,
        xlsx_path=args.xlsx,
        seed_defaults=not args.no_seed,
        data_dir=data_dir,
        database_url=cli_settings.DATABASE_URL,
        env_file=env_path,
    )

    if args.init_only:
        return 0

    import uvicorn

    host = args.host or cli_settings.BACKEND_HOST
    port = args.port or cli_settings.BACKEND_PORT

    public_procs = _start_public_tunnels(
        port=port, public_override=args.public, settings_obj=cli_settings
    )
    ip = cli_settings.SERVER_IP or _detect_lan_ip()
    print("=" * 56)
    print(f"[run] Teacher Desk 监听地址: http://{host}:{port}")
    if not args.no_ui:
        print(f"[run] 本机/局域网入口（SERVER_IP={ip}）: http://{ip}:{port}/")
        print(f"[run] 家长端入口: http://{ip}:{port}/parent/")
    else:
        print(f"[run] 仅 API 模式，健康检查: http://{ip}:{port}/health")
    print("=" * 56)

    try:
        if args.reload:
            uvicorn.run("app.main:app", host=host, port=port, reload=True)
        else:
            from app.main import create_app
            static_arg = False if args.no_ui else args.static_dir
            application = create_app(static_dir=static_arg)
            uvicorn.run(application, host=host, port=port)
    finally:
        _stop_public_tunnels(public_procs)
    return 0


if __name__ == "__main__":
    raise SystemExit(main() or 0)
