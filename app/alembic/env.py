"""Alembic 迁移环境（内嵌于 app/alembic，兼容源码 checkout 与 wheel 安装）。

数据库 URL 优先级：ALEMBIC_DATABASE_URL 环境变量 > 程序化 Config 的 sqlalchemy.url > Settings.DATABASE_URL。
SQLite 自动启用 render_as_batch。
"""

import os
import sys
from logging.config import fileConfig
from pathlib import Path

from sqlalchemy import create_engine, pool
from alembic import context

# 仅在源码仓库布局（上两级存在 pyproject.toml）且项目根尚未在 sys.path 时补充导入路径；
# wheel 安装到 site-packages 时不污染 sys.path，直接导入已安装的 app.*。
_repo_root = Path(__file__).resolve().parents[2]
if (_repo_root / "pyproject.toml").is_file():
    _resolved_paths = {str(Path(p or ".").resolve()) for p in sys.path}
    if str(_repo_root) not in sys.path and str(_repo_root.resolve()) not in _resolved_paths:
        sys.path.insert(0, str(_repo_root))

from app.core.database import Base  # noqa: E402
import app.models  # noqa: E402,F401 导入以注册全部 ORM 模型
from app.core.config import settings  # noqa: E402

config = context.config

if config.config_file_name is not None and Path(config.config_file_name).is_file():
    fileConfig(config.config_file_name)

database_url = (
    os.environ.get("ALEMBIC_DATABASE_URL")
    or config.get_main_option("sqlalchemy.url")
    or settings.DATABASE_URL
)
config.set_main_option("sqlalchemy.url", database_url)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """离线模式：只生成 SQL 脚本不连库"""
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=database_url.startswith("sqlite"),
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """在线模式：连库执行迁移（直接绑定已解析的 database_url）"""
    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    connectable = create_engine(database_url, poolclass=pool.NullPool, connect_args=connect_args)

    try:
        with connectable.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                render_as_batch=database_url.startswith("sqlite"),
            )

            with context.begin_transaction():
                context.run_migrations()
    finally:
        connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
