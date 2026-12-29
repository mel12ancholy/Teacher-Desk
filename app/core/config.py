import os
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# 源码仓库根目录（仅用于定位源码 tools 等辅助资源；.env 默认按运行时环境动态解析）
BASE_DIR = Path(__file__).resolve().parent.parent.parent


def _resolve_env_file() -> Path:
    """解析 dotenv 路径：TEACHER_DESK_ENV_FILE > TEACHER_DESK_DATA_DIR/.env > cwd/.env。"""
    explicit = os.environ.get("TEACHER_DESK_ENV_FILE")
    if explicit and explicit.strip():
        return Path(explicit).expanduser().resolve()
    data_dir = os.environ.get("TEACHER_DESK_DATA_DIR")
    if data_dir and data_dir.strip():
        return Path(data_dir).expanduser().resolve() / ".env"
    return Path.cwd() / ".env"


def _default_database_url() -> str:
    """未在 env / dotenv 指定 DATABASE_URL 时的默认 SQLite URL（实例化时求值，posix 路径）。"""
    data_dir = os.environ.get("TEACHER_DESK_DATA_DIR")
    base = Path(data_dir).expanduser().resolve() if data_dir and data_dir.strip() else Path.cwd()
    return f"sqlite:///{(base / 'ddclass.db').as_posix()}"


class Settings(BaseSettings):
    # 服务器地址：本机局域网 IP，仅用于启动时打印访问提示（换网络只需改这一项）
    SERVER_IP: str = "127.0.0.1"
    # 后端服务
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8001
    # 主前端（班主任端）端口（用于 CORS 默认白名单兼容）
    FRONTEND_HOST: str = "0.0.0.0"
    FRONTEND_PORT: int = 3000
    # 家长端前端端口（用于 CORS 默认白名单兼容）
    PARENT_HOST: str = "0.0.0.0"
    PARENT_PORT: int = 5174
    # 数据库 / 安全（环境变量优先于 dotenv，dotenv 优先于字段默认值）
    DATABASE_URL: str = Field(default_factory=_default_database_url)
    SECRET_KEY: str = "your-super-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    CORS_ORIGINS: str = ""
    # 公网访问（cpolar 内网穿透，临时远程测试用）
    PUBLIC_ACCESS: bool = False
    CPOLAR_AUTHTOKEN: str = ""

    model_config = SettingsConfigDict(
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def __init__(self, **kwargs):
        # 每次实例化 Settings() 都按当前进程环境重新解析 dotenv 路径，避免 import 时冻结。
        kwargs.setdefault("_env_file", str(_resolve_env_file()))
        kwargs.setdefault("_env_file_encoding", "utf-8")
        super().__init__(**kwargs)


settings = Settings()

# 已知弱密钥（config 默认值与 .env.example 模板值）：命中则拒绝启动，
# 防止 .env 缺失/未改时用公开默认值签发 JWT（任何人可伪造登录令牌）
_WEAK_SECRET_KEYS = {
    "",
    "your-super-secret-key-change-in-production",
    "change-me-to-a-long-random-string",
    "change-me",
    "secret",
}

if settings.SECRET_KEY.strip().lower() in _WEAK_SECRET_KEYS:
    import secrets as _secrets
    import sys

    print(
        "[config] 错误: SECRET_KEY 未配置或仍为模板默认值，为安全起见拒绝启动。\n"
        f"[config] 当前加载的配置文件: {_resolve_env_file()}\n"
        "[config] 请设置 SECRET_KEY 环境变量或编辑对应 .env，改为随机长字符串，例如：\n"
        f"[config]   SECRET_KEY={_secrets.token_hex(32)}\n"
        "[config] （上面这行是本机刚生成的随机密钥，可直接复制粘贴）",
        file=sys.stderr,
    )
    raise SystemExit(1)
