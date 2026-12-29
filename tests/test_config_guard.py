"""SECRET_KEY 弱密钥守卫与 .env / 环境变量优先级回归（canonical app.core.config 子进程验证）。"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent

WEAK_KEYS = [
    "",  # 空值同样命中黑名单
    "change-me",
    "change-me-to-a-long-random-string",          # .env.example 模板值
    "your-super-secret-key-change-in-production",  # config.py 默认值
    "secret",
]


def _clean_env(**extra: str) -> dict[str, str]:
    env = os.environ.copy()
    for key in (
        "SECRET_KEY", "DATABASE_URL", "TEACHER_DESK_ENV_FILE",
        "TEACHER_DESK_DATA_DIR", "ALEMBIC_DATABASE_URL",
    ):
        env.pop(key, None)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    env["PYTHONPATH"] = str(PROJECT_ROOT)
    env.update(extra)
    return env


def _run_import_config(*, cwd: Path, env: dict[str, str]) -> subprocess.CompletedProcess:
    # Never print SECRET_KEY values (could be real local secrets if misconfigured).
    return subprocess.run(
        [sys.executable, "-c", "import app.core.config as c; print('IMPORT_OK', len(c.settings.SECRET_KEY))"],
        cwd=str(cwd), env=env,
        capture_output=True, text=True, timeout=60,
        encoding="utf-8", errors="replace",
    )


@pytest.mark.parametrize("key", WEAK_KEYS)
def test_weak_secret_keys_refuse_startup(tmp_path, key: str):
    cwd = tmp_path / "cwd"
    cwd.mkdir(exist_ok=True)
    env_file = tmp_path / "guard.env"
    env_file.write_text("DATABASE_URL=sqlite:///:memory:\n", encoding="utf-8")
    result = _run_import_config(
        cwd=cwd,
        env=_clean_env(SECRET_KEY=key, TEACHER_DESK_ENV_FILE=str(env_file)),
    )
    assert result.returncode != 0, f"弱密钥 {key!r} 不应通过启动校验"
    assert "SECRET_KEY" in (result.stdout + result.stderr)
    assert list(cwd.iterdir()) == []


def test_strong_secret_key_passes(tmp_path):
    cwd = tmp_path / "cwd"
    cwd.mkdir()
    env_file = tmp_path / "guard.env"
    env_file.write_text("DATABASE_URL=sqlite:///:memory:\n", encoding="utf-8")
    result = _run_import_config(
        cwd=cwd,
        env=_clean_env(
            SECRET_KEY="a-strong-random-key-for-testing-0123456789abcdef",
            TEACHER_DESK_ENV_FILE=str(env_file),
        ),
    )
    assert result.returncode == 0, result.stderr


def test_dotenv_loaded_and_environment_overrides_dotenv(tmp_path):
    strong_dotenv = "d" * 64
    strong_env = "e" * 64
    env_file = tmp_path / "custom.env"
    env_file.write_text(
        f"SECRET_KEY={strong_dotenv}\nDATABASE_URL=sqlite:///{(tmp_path / 'from-dotenv.db').as_posix()}\n",
        encoding="utf-8",
    )
    # Print booleans only — never echo key material to stdout/stderr.
    code = (
        "import os\n"
        "from app.core.config import settings\n"
        "print('KEY_MATCH=' + str(settings.SECRET_KEY == os.environ['EXPECTED_KEY']))\n"
        "print('DB_MATCH=' + str(settings.DATABASE_URL == os.environ['EXPECTED_DB']))\n"
    )
    expected_db = f"sqlite:///{(tmp_path / 'from-dotenv.db').as_posix()}"

    r_dotenv = subprocess.run(
        [sys.executable, "-c", code],
        cwd=str(tmp_path),
        env=_clean_env(TEACHER_DESK_ENV_FILE=str(env_file),
                       EXPECTED_KEY=strong_dotenv, EXPECTED_DB=expected_db),
        capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace",
    )
    assert r_dotenv.returncode == 0, r_dotenv.stderr
    assert "KEY_MATCH=True" in r_dotenv.stdout
    assert "DB_MATCH=True" in r_dotenv.stdout

    r_override = subprocess.run(
        [sys.executable, "-c", code],
        cwd=str(tmp_path),
        env=_clean_env(TEACHER_DESK_ENV_FILE=str(env_file), SECRET_KEY=strong_env,
                       EXPECTED_KEY=strong_env, EXPECTED_DB=expected_db),
        capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace",
    )
    assert r_override.returncode == 0, r_override.stderr
    assert "KEY_MATCH=True" in r_override.stdout
    assert "DB_MATCH=True" in r_override.stdout

    # Weak key in dotenv refused when env does not override; overridden when env supplies strong key.
    env_file.write_text("SECRET_KEY=secret\n", encoding="utf-8")
    r_weak_dotenv = subprocess.run(
        [sys.executable, "-c", code],
        cwd=str(tmp_path),
        env=_clean_env(TEACHER_DESK_ENV_FILE=str(env_file),
                       EXPECTED_KEY=strong_dotenv, EXPECTED_DB=expected_db),
        capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace",
    )
    assert r_weak_dotenv.returncode != 0

    r_weak_overridden = subprocess.run(
        [sys.executable, "-c", code],
        cwd=str(tmp_path),
        env=_clean_env(TEACHER_DESK_ENV_FILE=str(env_file), SECRET_KEY=strong_env,
                       EXPECTED_KEY=strong_env, EXPECTED_DB=expected_db),
        capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace",
    )
    assert r_weak_overridden.returncode == 0, r_weak_overridden.stderr


def _assert_key_matches(actual: str, expected: str, label: str) -> None:
    # Never include key material in assertion repr/diff output.
    if actual != expected:
        raise AssertionError(f"{label}: SECRET_KEY did not match expected source")


def test_settings_dynamic_env_file_and_default_db_per_instance(tmp_path, monkeypatch):
    """Important 1: config 模块已 import 后，新 Settings() 仍按当前环境重绑 dotenv 与默认 DB。"""
    key_d1 = "1" * 64
    key_d2 = "2" * 64

    d1 = tmp_path / "d1"
    d1.mkdir()
    env1 = d1 / ".env"
    env1.write_text(
        f"SECRET_KEY={key_d1}\nDATABASE_URL=sqlite:///{(d1 / 'one.db').as_posix()}\nBACKEND_PORT=8101\n",
        encoding="utf-8",
    )

    d2 = tmp_path / "d2"
    d2.mkdir()
    env2 = d2 / ".env"
    env2.write_text(
        f"SECRET_KEY={key_d2}\nDATABASE_URL=sqlite:///{(d2 / 'two.db').as_posix()}\nBACKEND_PORT=8102\n",
        encoding="utf-8",
    )

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("SECRET_KEY", raising=False)
    monkeypatch.delenv("BACKEND_PORT", raising=False)
    monkeypatch.delenv("TEACHER_DESK_DATA_DIR", raising=False)
    monkeypatch.setenv("TEACHER_DESK_ENV_FILE", str(env1))

    import sys
    from app.core.config import Settings

    assert "app.core.config" in sys.modules, "module must already be imported before switching env file"

    s1 = Settings()
    _assert_key_matches(s1.SECRET_KEY, key_d1, "s1 d1 dotenv")
    assert s1.DATABASE_URL == f"sqlite:///{(d1 / 'one.db').as_posix()}"
    assert s1.BACKEND_PORT == 8101

    # Switch TEACHER_DESK_ENV_FILE in-process after module import.
    monkeypatch.setenv("TEACHER_DESK_ENV_FILE", str(env2))
    s2 = Settings()
    _assert_key_matches(s2.SECRET_KEY, key_d2, "s2 d2 dotenv after env_file switch")
    assert s2.DATABASE_URL == f"sqlite:///{(d2 / 'two.db').as_posix()}"
    assert s2.BACKEND_PORT == 8102

    # External os.environ non-DB key beats dotenv; dotenv still supplies SECRET_KEY / DATABASE_URL.
    monkeypatch.setenv("BACKEND_PORT", "9991")
    monkeypatch.setenv("SERVER_IP", "203.0.113.9")
    s3 = Settings()
    assert s3.BACKEND_PORT == 9991
    assert s3.SERVER_IP == "203.0.113.9"
    _assert_key_matches(s3.SECRET_KEY, key_d2, "s3 d2 dotenv with env overrides")
    assert s3.DATABASE_URL == f"sqlite:///{(d2 / 'two.db').as_posix()}"

    # Default DATABASE_URL factory must also re-evaluate at instantiation time (not import time).
    d3_env_only = tmp_path / "d3_env_only"
    d3_env_only.mkdir()
    (d3_env_only / ".env").write_text(f"SECRET_KEY={key_d1}\n", encoding="utf-8")
    data3 = tmp_path / "data3-default-db"
    data3.mkdir()
    (data3 / ".env").write_text(f"SECRET_KEY={key_d1}\n", encoding="utf-8")
    monkeypatch.delenv("TEACHER_DESK_ENV_FILE", raising=False)
    monkeypatch.setenv("TEACHER_DESK_DATA_DIR", str(data3))
    s4 = Settings()
    assert s4.DATABASE_URL == f"sqlite:///{(data3 / 'ddclass.db').as_posix()}"

    other_data = tmp_path / "other-data-default-db"
    monkeypatch.setenv("TEACHER_DESK_DATA_DIR", str(other_data))
    s5 = Settings()
    assert s5.DATABASE_URL == f"sqlite:///{(other_data.resolve() / 'ddclass.db').as_posix()}"
