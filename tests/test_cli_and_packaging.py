"""Task 4 tests: SPA hosting, runtime .env bootstrap, init_database, CLI and wheel packaging.

All subprocess runs use isolated temporary cwd / data_dir / dotenv files so they never
read or write repository root `.env` or `ddclass.db`.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import sys
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

ROOT = Path(__file__).resolve().parents[1]
BASELINE_PATH = ROOT / "tests" / "fixtures" / "api_and_model_baseline.json"


def _pyproject_version() -> str:
    try:
        import tomllib
    except ModuleNotFoundError:  # Python 3.10
        import tomli as tomllib  # type: ignore[no-redef]
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    return str(data["project"]["version"])
ALEMBIC_HEAD = "b7e2d5f04a93"
WEAK_SECRETS = {
    "",
    "secret",
    "change-me",
    "change-me-to-a-long-random-string",
    "your-super-secret-key-change-in-production",
}

ENV_KEYS_TO_CLEAR = (
    "DATABASE_URL",
    "SECRET_KEY",
    "ALEMBIC_DATABASE_URL",
    "TEACHER_DESK_ENV_FILE",
    "TEACHER_DESK_DATA_DIR",
    "TEACHER_DESK_NO_UI",
    "TEACHER_DESK_STATIC_DIR",
    "BACKEND_HOST",
    "BACKEND_PORT",
    "FRONTEND_PORT",
    "PARENT_PORT",
    "PUBLIC_ACCESS",
    "CPOLAR_AUTHTOKEN",
)


def _baseline() -> dict:
    return json.loads(BASELINE_PATH.read_text(encoding="utf-8"))


def _route_pairs(app: FastAPI) -> set[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    for route in app.routes:
        methods = getattr(route, "methods", None)
        if not methods:
            continue
        for method in methods:
            method_upper = method.upper()
            if method_upper not in {"HEAD", "OPTIONS"}:
                pairs.add((method_upper, route.path))
    return pairs


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _fingerprint(path: Path) -> tuple | None:
    if not path.exists():
        return None
    st = path.stat()
    return (st.st_size, st.st_mtime_ns, _sha256(path))


@pytest.fixture(autouse=True)
def _root_dotenv_and_db_untouched():
    env_fp = _fingerprint(ROOT / ".env")
    db_fp = _fingerprint(ROOT / "ddclass.db")
    yield
    assert _fingerprint(ROOT / ".env") == env_fp, "root .env modified"
    assert _fingerprint(ROOT / "ddclass.db") == db_fp, "root ddclass.db modified/created"


def _clean_env(**extra: str) -> dict[str, str]:
    env = os.environ.copy()
    for key in ENV_KEYS_TO_CLEAR:
        env.pop(key, None)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    env["PYTHONPATH"] = str(ROOT)
    env.update(extra)
    return env


def _run(cmd: list[str], *, cwd: Path, env: dict[str, str], timeout: int = 90) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        cwd=str(cwd),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def _parse_dotenv(path: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        result[key] = value
    return result


def _sqlite_tables_and_version(db_path: Path) -> tuple[set[str], list[str]]:
    uri = f"file:{db_path.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    try:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        versions = [row[0] for row in conn.execute("SELECT version_num FROM alembic_version")]
        return tables, versions
    finally:
        conn.close()


def _write_web_layout(base: Path, *, flat: bool = False) -> tuple[Path, Path]:
    web_dir = base if flat else base / "web"
    web_assets = web_dir / "assets"
    web_assets.mkdir(parents=True, exist_ok=True)
    (web_dir / "index.html").write_text(
        '<!doctype html><html><head><title>Teacher Web</title>'
        '<script type="module" src="/assets/a.js"></script></head>'
        "<body><div id=\"root\">web-shell</div></body></html>",
        encoding="utf-8",
    )
    (web_assets / "a.js").write_text("console.log('web-a');\n", encoding="utf-8")

    parent_dir = base / "parent"
    parent_assets = parent_dir / "assets"
    parent_assets.mkdir(parents=True, exist_ok=True)
    (parent_dir / "index.html").write_text(
        '<!doctype html><html><head><title>Teacher Parent</title>'
        '<script type="module" src="/parent/assets/p.js"></script></head>'
        "<body><div id=\"root\">parent-shell</div></body></html>",
        encoding="utf-8",
    )
    (parent_assets / "p.js").write_text("console.log('parent-p');\n", encoding="utf-8")
    return web_dir, parent_dir


def _assert_is_404_non_html(response) -> None:
    assert response.status_code == 404, (response.status_code, response.text[:200])
    content_type = response.headers.get("content-type", "").lower()
    assert "application/json" in content_type, content_type
    assert "text/html" not in content_type


# ---------------------------------------------------------------------------
# SPA hosting and route/table parity
# ---------------------------------------------------------------------------


def test_unknown_api_and_missing_assets_return_404(tmp_path):
    static_base = tmp_path / "static"
    _write_web_layout(static_base, flat=False)

    from app.main import create_app
    from app.core.database import Base

    application = create_app(static_dir=static_base)
    expected_pairs = {(m.upper(), p) for m, p in _baseline()["routes"]}
    assert len(expected_pairs) == 139
    assert _route_pairs(application) == expected_pairs
    assert set(Base.metadata.tables) == set(_baseline()["tables"])
    assert len(Base.metadata.tables) == 26

    with TestClient(application) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json() == {"status": "healthy"}

        for url in ("/", "/dashboard", "/login", "/scores/123/deep"):
            r = client.get(url)
            assert r.status_code == 200, (url, r.status_code)
            assert "text/html" in r.headers["content-type"]
            assert "/assets/a.js" in r.text and "web-shell" in r.text
            assert "parent-shell" not in r.text

        asset = client.get("/assets/a.js")
        assert asset.status_code == 200
        assert "web-a" in asset.text

        for url in ("/parent", "/parent/", "/parent/scores", "/parent/login"):
            r = client.get(url)
            assert r.status_code == 200, (url, r.status_code, r.text[:200])
            assert "text/html" in r.headers["content-type"]
            assert "/parent/assets/p.js" in r.text and "parent-shell" in r.text

        parent_asset = client.get("/parent/assets/p.js")
        assert parent_asset.status_code == 200
        assert "parent-p" in parent_asset.text

        _assert_is_404_non_html(client.get("/api/definitely-missing"))
        _assert_is_404_non_html(client.get("/api/auth/definitely-missing"))
        _assert_is_404_non_html(client.get("/assets/missing.js"))
        _assert_is_404_non_html(client.get("/assets/missing-no-ext"))
        _assert_is_404_non_html(client.get("/parent/assets/missing.js"))
        _assert_is_404_non_html(client.get("/parent/assets/missing-no-ext"))
        _assert_is_404_non_html(client.get("/parent/assets/%2E%2E/secret"))
        # Normal parent deep link (normalized by httpx from ../) still serves SPA HTML.
        assert "parent-shell" in client.get("/parent/secret").text
        _assert_is_404_non_html(client.get("/missing.js"))
        _assert_is_404_non_html(client.get("/openapi.json/extra"))

        unauth = client.get("/api/auth/me")
        assert unauth.status_code == 401

        openapi = client.get("/openapi.json")
        assert openapi.status_code == 200
        assert "application/json" in openapi.headers["content-type"]
        doc_only_paths = {"/docs", "/redoc", "/docs/oauth2-redirect", "/openapi.json"}
        expected_paths = {p for _, p in _baseline()["routes"] if p not in doc_only_paths}
        assert set(openapi.json()["paths"]) == expected_paths
        assert client.get("/docs").status_code == 200
        assert "text/html" in client.get("/docs").headers["content-type"]
        assert client.get("/redoc").status_code == 200


def test_flat_static_layout_and_json_fallbacks(tmp_path, monkeypatch):
    from app.main import create_app

    flat_base = tmp_path / "flat"
    _write_web_layout(flat_base, flat=True)
    flat_app = create_app(static_dir=flat_base)
    with TestClient(flat_app) as client:
        r = client.get("/")
        assert r.status_code == 200 and "web-shell" in r.text
        r2 = client.get("/classes")
        assert r2.status_code == 200 and "web-shell" in r2.text
        assert client.get("/assets/a.js").status_code == 200
        assert client.get("/parent/scores").status_code == 200
        assert "parent-shell" in client.get("/parent/scores").text
        _assert_is_404_non_html(client.get("/assets/nope.js"))

    expected_json = {"message": "班级管理系统 API", "status": "running"}

    missing_static = create_app(static_dir=tmp_path / "no-such-static")
    with TestClient(missing_static) as client:
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert root_resp.json() == expected_json
        assert client.get("/api/auth/me").status_code == 401

    static_only_web = tmp_path / "only-web"
    _write_web_layout(static_only_web, flat=False)
    # Delete parent index so /parent mount is skipped, web mount still active.
    (static_only_web / "parent" / "index.html").unlink()
    partial_app = create_app(static_dir=static_only_web)
    with TestClient(partial_app) as client:
        assert "web-shell" in client.get("/dashboard").text
        assert client.get("/parent/scores").status_code == 404

    no_ui_flag_app = create_app(static_dir=False)
    with TestClient(no_ui_flag_app) as client:
        assert client.get("/").json() == expected_json

    monkeypatch.setenv("TEACHER_DESK_NO_UI", "1")
    env_no_ui_app = create_app(static_dir=static_only_web)
    with TestClient(env_no_ui_app) as client:
        assert client.get("/").json() == expected_json
    monkeypatch.delenv("TEACHER_DESK_NO_UI")

    import app
    import app.main as main_mod

    assert app.__version__ == _pyproject_version()
    assert isinstance(main_mod.app, FastAPI)
    assert main_mod.app.version == _pyproject_version()


# ---------------------------------------------------------------------------
# Runtime env file and Settings resolution
# ---------------------------------------------------------------------------


def test_bootstrap_and_cli_top_level_import_without_config(tmp_path):
    code = (
        "import sys\n"
        "import app.bootstrap\n"
        "import app.cli\n"
        "assert 'app.core.config' not in sys.modules, 'config imported at module top level'\n"
        "print('pure top-level imports OK')\n"
    )
    empty_cwd = tmp_path / "empty"
    empty_cwd.mkdir()
    result = _run([sys.executable, "-c", code], cwd=empty_cwd, env=_clean_env())
    assert result.returncode == 0, result.stderr
    assert "pure top-level imports OK" in result.stdout


def test_ensure_runtime_env_generates_strong_env_idempotently(tmp_path):
    from app.bootstrap import ensure_runtime_env

    data_dir = tmp_path / "nested" / "runtime"
    target = ensure_runtime_env(data_dir, backend_port=8123, frontend_port=4123, parent_port=6123)
    assert target == data_dir / ".env"
    assert target.is_file()

    values = _parse_dotenv(target)
    secret = values["SECRET_KEY"]
    assert len(secret) >= 64 and len(secret) == 64
    assert secret not in WEAK_SECRETS
    assert values["DATABASE_URL"] == f"sqlite:///{(data_dir.resolve() / 'ddclass.db').as_posix()}"
    assert values["BACKEND_PORT"] == "8123"
    assert values["FRONTEND_PORT"] == "4123"
    assert values["PARENT_PORT"] == "6123"
    assert values["PUBLIC_ACCESS"].lower() == "false"
    assert "CPOLAR_AUTHTOKEN" in values
    assert values["BACKEND_HOST"]
    if os.name != "nt":
        assert stat.S_IMODE(target.stat().st_mode) == 0o600

    # Non-empty existing file must not be overwritten (no key rotation / no clobber).
    custom_text = target.read_text(encoding="utf-8") + "\n# operator-custom-marker\nBACKEND_PORT=9999\n"
    # Replace earlier BACKEND_PORT line cleanly for check
    custom_text = custom_text.replace("BACKEND_PORT=8123\n", "")
    target.write_text(custom_text, encoding="utf-8")
    before_bytes = target.read_bytes()

    second = ensure_runtime_env(data_dir, backend_port=7000)
    assert second == target
    assert target.read_bytes() == before_bytes
    assert _parse_dotenv(target)["SECRET_KEY"] == secret
    assert _parse_dotenv(target)["BACKEND_PORT"] == "9999"

    # Empty existing file is treated as missing and regenerated.
    empty_env = tmp_path / "empty-dotenv"
    empty_env.mkdir()
    empty_target = empty_env / ".env"
    empty_target.write_text("", encoding="utf-8")
    ensure_runtime_env(empty_env, env_file=empty_target)
    assert len(_parse_dotenv(empty_target)["SECRET_KEY"]) == 64

    # Explicit env_file outside data_dir.
    outside_env = tmp_path / "custom-config" / "prod.env"
    outside_return = ensure_runtime_env(tmp_path / "other-data", env_file=outside_env)
    assert outside_return == outside_env and outside_env.is_file()
    assert not (tmp_path / "other-data" / ".env").exists()
    assert _parse_dotenv(outside_env)["DATABASE_URL"] == (
        f"sqlite:///{(tmp_path / 'other-data').resolve().as_posix()}/ddclass.db"
    )


def test_config_env_file_and_data_dir_resolution(tmp_path):
    # A. Explicit TEACHER_DESK_ENV_FILE + env var overrides dotenv.
    env_dir = tmp_path / "cfg-a"
    env_dir.mkdir()
    dotenv_a = env_dir / "service.env"
    key_a = "a" * 64
    key_env = "b" * 64
    dotenv_a.write_text(
        f"SECRET_KEY={key_a}\nBACKEND_PORT=8811\n",
        encoding="utf-8",
    )
    cwd_a = tmp_path / "cwd-a"
    cwd_a.mkdir()

    code = (
        "import os\n"
        "from app.core.config import settings\n"
        "print('KEY_OK=' + str(settings.SECRET_KEY == os.environ['EXPECTED_KEY']))\n"
        "print('PORT_OK=' + str(settings.BACKEND_PORT == int(os.environ['EXPECTED_PORT'])))\n"
        "print('DB_OK=' + str(settings.DATABASE_URL.replace('\\\\', '/') == os.environ['EXPECTED_DB']))\n"
    )
    r1 = _run(
        [sys.executable, "-c", code],
        cwd=cwd_a,
        env=_clean_env(
            TEACHER_DESK_ENV_FILE=str(dotenv_a),
            EXPECTED_KEY=key_a, EXPECTED_PORT="8811",
            EXPECTED_DB=f"sqlite:///{(cwd_a / 'ddclass.db').as_posix()}",
        ),
    )
    assert r1.returncode == 0, r1.stderr
    assert "KEY_OK=True" in r1.stdout and "PORT_OK=True" in r1.stdout and "DB_OK=True" in r1.stdout

    r2 = _run(
        [sys.executable, "-c", code],
        cwd=cwd_a,
        env=_clean_env(
            TEACHER_DESK_ENV_FILE=str(dotenv_a), SECRET_KEY=key_env,
            EXPECTED_KEY=key_env, EXPECTED_PORT="8811",
            EXPECTED_DB=f"sqlite:///{(cwd_a / 'ddclass.db').as_posix()}",
        ),
    )
    assert r2.returncode == 0, r2.stderr
    assert "KEY_OK=True" in r2.stdout

    # B. TEACHER_DESK_DATA_DIR points to <data_dir>/.env and default sqlite inside data_dir.
    data_b = tmp_path / "data-b"
    data_b.mkdir()
    key_b = "c" * 64
    (data_b / ".env").write_text(
        f"SECRET_KEY={key_b}\nBACKEND_PORT=8822\n", encoding="utf-8"
    )
    cwd_b = tmp_path / "cwd-b"
    cwd_b.mkdir()
    rb = _run(
        [sys.executable, "-c", code],
        cwd=cwd_b,
        env=_clean_env(
            TEACHER_DESK_DATA_DIR=str(data_b),
            EXPECTED_KEY=key_b, EXPECTED_PORT="8822",
            EXPECTED_DB=f"sqlite:///{(data_b / 'ddclass.db').as_posix()}",
        ),
    )
    assert rb.returncode == 0, rb.stderr
    assert "KEY_OK=True" in rb.stdout and "PORT_OK=True" in rb.stdout and "DB_OK=True" in rb.stdout
    assert not (cwd_b / "ddclass.db").exists()


# ---------------------------------------------------------------------------
# CLI flags, --help purity, init_database isolation and seeds
# ---------------------------------------------------------------------------


def test_cli_help_has_zero_filesystem_side_effects(tmp_path):
    work = tmp_path / "help-work"
    work.mkdir()

    for cmd in (
        [sys.executable, "-m", "app.cli", "--help"],
        [sys.executable, str(ROOT / "run.py"), "--help"],
        [sys.executable, "-c", "from app.cli import main; main(['--help'])"],
    ):
        subdir = work / str(len(list(work.iterdir())))
        subdir.mkdir()
        result = _run(cmd, cwd=subdir, env=_clean_env())
        assert result.returncode == 0, (cmd, result.stderr)
        for flag in ("--reload", "--host", "--port", "--init-only", "--reset-db",
                     "--no-xlsx", "--data-dir", "--env-file", "--xlsx", "--no-seed", "--no-ui"):
            assert flag in result.stdout, (flag, result.stdout)
        assert list(subdir.iterdir()) == [], f"--help left files in {subdir}: {list(subdir.iterdir())}"

    assert list(work.rglob(".env")) == []
    assert list(work.rglob("*.db")) == []


def test_cli_bootstrap_isolates_env_and_database(tmp_path):
    from app.core.security import verify_password

    data_dir = tmp_path / "isolated-data"
    cwd = tmp_path / "caller-cwd"
    cwd.mkdir()

    cmd = [
        sys.executable, "-m", "app.cli", "--init-only",
        "--data-dir", str(data_dir), "--no-xlsx",
    ]
    first = _run(cmd, cwd=cwd, env=_clean_env())
    assert first.returncode == 0, first.stderr + "\n" + first.stdout

    env_path = data_dir / ".env"
    db_path = data_dir / "ddclass.db"
    assert env_path.is_file() and db_path.is_file()
    assert list(cwd.iterdir()) == [], "running from external cwd must not write into cwd"

    values = _parse_dotenv(env_path)
    assert len(values["SECRET_KEY"]) >= 64
    assert values["SECRET_KEY"] not in WEAK_SECRETS
    expected_db_url = f"sqlite:///{db_path.resolve().as_posix()}"
    assert values["DATABASE_URL"] == expected_db_url

    baseline_tables = set(_baseline()["tables"])
    tables, versions = _sqlite_tables_and_version(db_path)
    assert baseline_tables.issubset(tables)
    assert len(baseline_tables) == 26
    assert versions == [ALEMBIC_HEAD]

    # Password hash verification, seed data and 13 subjects with 8 score-related flags.
    conn = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
    try:
        admin_row = conn.execute(
            "SELECT hashed_password FROM users WHERE username=?", ("admin",)
        ).fetchone()
        teacher_row = conn.execute(
            "SELECT hashed_password FROM users WHERE username=?", ("teacher1",)
        ).fetchone()
        assert admin_row and verify_password("admin123", admin_row[0])
        assert teacher_row and verify_password("123456", teacher_row[0])
        cls_row = conn.execute(
            "SELECT id, grade FROM classes WHERE name=?", ("管理班级",)
        ).fetchone()
        assert cls_row and cls_row[1] == 7
        sem_row = conn.execute(
            "SELECT year, is_active FROM semesters WHERE name=?", ("2026-2",)
        ).fetchone()
        assert sem_row and sem_row[0] == 2026 and bool(sem_row[1])
        subject_count = conn.execute("SELECT COUNT(*) FROM subjects").fetchone()[0]
        assert subject_count == 13
        score_flagged = {
            row[0]
            for row in conn.execute(
                "SELECT s.name FROM class_subjects cs JOIN subjects s ON s.id = cs.subject_id "
                "WHERE cs.class_id=? AND cs.is_score_related=1", (cls_row[0],)
            )
        }
        assert score_flagged == {"语文", "数学", "英语", "生物", "地理", "道德与法治", "历史", "体"}
    finally:
        conn.close()

    # Programmatic ScriptDirectory + alembic current against generated env.
    from alembic import command
    from alembic.config import Config as AlembicConfig
    from alembic.script import ScriptDirectory

    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(ROOT / "app" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", expected_db_url)
    script = ScriptDirectory.from_config(cfg)
    assert script.get_heads() == [ALEMBIC_HEAD]

    prev_alembic_url = os.environ.get("ALEMBIC_DATABASE_URL")
    os.environ["ALEMBIC_DATABASE_URL"] = expected_db_url
    try:
        command.current(cfg)
    finally:
        if prev_alembic_url is None:
            os.environ.pop("ALEMBIC_DATABASE_URL", None)
        else:
            os.environ["ALEMBIC_DATABASE_URL"] = prev_alembic_url

    # Also exercise root alembic.ini via `alembic current` in a subprocess with tmp env.
    alembic_ini_run = _run(
        [sys.executable, "-m", "alembic", "-c", str(ROOT / "alembic.ini"), "current"],
        cwd=ROOT,
        env=_clean_env(
            ALEMBIC_DATABASE_URL=expected_db_url,
            TEACHER_DESK_ENV_FILE=str(env_path),
        ),
    )
    assert alembic_ini_run.returncode == 0, alembic_ini_run.stderr
    assert ALEMBIC_HEAD in alembic_ini_run.stdout

    # Idempotent second run must not rotate SECRET_KEY or clobber operator edits.
    edited = env_path.read_text(encoding="utf-8") + "\n# keep-me\nSERVER_IP=10.20.30.40\n"
    env_path.write_text(edited, encoding="utf-8")
    before_second = env_path.read_bytes()
    second = _run(cmd, cwd=cwd, env=_clean_env())
    assert second.returncode == 0, second.stderr
    assert env_path.read_bytes() == before_second
    assert _parse_dotenv(env_path)["SECRET_KEY"] == values["SECRET_KEY"]
    assert _sqlite_tables_and_version(db_path)[1] == [ALEMBIC_HEAD]

    # Inherited DATABASE_URL / SECRET_KEY in parent env must not redirect --data-dir DB.
    polluted_db = tmp_path / "must-not-be-used.db"
    second_data = tmp_path / "second-data"
    third = _run(
        [sys.executable, "-m", "app.cli", "--init-only",
         "--data-dir", str(second_data), "--no-xlsx", "--no-seed"],
        cwd=cwd,
        env=_clean_env(
            DATABASE_URL=f"sqlite:///{polluted_db.as_posix()}",
            SECRET_KEY="inherited-secret-key-that-must-not-win-1234567890",
        ),
    )
    assert third.returncode == 0, third.stderr
    assert (second_data / "ddclass.db").is_file()
    assert not polluted_db.exists()
    assert _sqlite_tables_and_version(second_data / "ddclass.db")[1] == [ALEMBIC_HEAD]
    # --no-seed skips demo users.
    ro = sqlite3.connect(str(second_data / "ddclass.db"))
    try:
        assert ro.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
    finally:
        ro.close()


def test_init_database_in_process_uses_data_dir_and_local_engine(tmp_path):
    from app.bootstrap import init_database
    from app.core.config import settings
    from app.core.security import verify_password

    # Parent pytest process has DATABASE_URL pointing at tests/_test.db and TEACHER_DESK_DATA_DIR unset.
    conftest_db_url = settings.DATABASE_URL
    data_dir = tmp_path / "unit-init"

    init_database(reset=False, with_xlsx=False, seed_defaults=False, data_dir=data_dir)
    db_path = data_dir / "ddclass.db"
    assert db_path.is_file()
    tables, versions = _sqlite_tables_and_version(db_path)
    assert set(_baseline()["tables"]).issubset(tables)
    assert versions == [ALEMBIC_HEAD]
    ro = sqlite3.connect(str(db_path))
    try:
        assert ro.execute("SELECT COUNT(*) FROM users WHERE username='admin'").fetchone()[0] == 0
    finally:
        ro.close()

    # Missing explicit xlsx_path is skipped gracefully; defaults seed users and subjects.
    init_database(
        reset=False, with_xlsx=True, xlsx_path=tmp_path / "missing.xlsx",
        seed_defaults=True, data_dir=data_dir,
    )
    ro = sqlite3.connect(str(db_path))
    try:
        hashed = ro.execute("SELECT hashed_password FROM users WHERE username='admin'").fetchone()[0]
        assert verify_password("admin123", hashed)
    finally:
        ro.close()

    # reset=True drops and recreates cleanly, returns to head.
    init_database(reset=True, with_xlsx=False, seed_defaults=True, data_dir=data_dir)
    assert _sqlite_tables_and_version(db_path)[1] == [ALEMBIC_HEAD]

    # Global settings / conftest DATABASE_URL untouched by init_database on custom data_dir.
    from app.core.config import settings as settings_after
    assert settings_after.DATABASE_URL == conftest_db_url


def test_cli_main_uvicorn_invocation_modes(tmp_path, monkeypatch):
    import uvicorn
    from fastapi import FastAPI as FastAPIClass
    from app.cli import main as cli_main

    saved_environ = os.environ.copy()
    try:
        calls: list[tuple[tuple, dict]] = []
        monkeypatch.setattr(uvicorn, "run", lambda *a, **kw: calls.append((a, kw)))

        d1 = tmp_path / "serve-noui"
        rc = cli_main([
            "--data-dir", str(d1), "--no-xlsx", "--no-ui",
            "--host", "127.0.0.1", "--port", "18761",
        ])
        assert rc in (None, 0)
        assert len(calls) == 1
        args, kwargs = calls[0]
        assert isinstance(args[0], FastAPIClass)
        assert kwargs.get("host") == "127.0.0.1" and kwargs.get("port") == 18761
        assert not kwargs.get("reload", False)
        with TestClient(args[0]) as client:
            assert client.get("/").json() == {"message": "班级管理系统 API", "status": "running"}
            assert client.get("/api/auth/me").status_code == 401

        d2 = tmp_path / "serve-reload"
        calls.clear()
        rc2 = cli_main([
            "--reload", "--data-dir", str(d2), "--no-xlsx",
            "--host", "127.0.0.1", "--port", "18762",
        ])
        assert rc2 in (None, 0)
        assert len(calls) == 1
        args2, kwargs2 = calls[0]
        assert args2[0] == "app.main:app"
        assert kwargs2.get("reload") is True
        assert kwargs2.get("host") == "127.0.0.1" and kwargs2.get("port") == 18762
    finally:
        os.environ.clear()
        os.environ.update(saved_environ)


# ---------------------------------------------------------------------------
# Wheel build, contents and extracted-wheel packaged-mode proof
# ---------------------------------------------------------------------------


def _snapshot_tree_bytes(root: Path) -> dict[str, bytes]:
    if not root.exists():
        return {}
    return {
        p.relative_to(root).as_posix(): p.read_bytes()
        for p in root.rglob("*")
        if p.is_file()
    }


def _restore_tree_bytes(root: Path, snapshot: dict[str, bytes]) -> None:
    """恢复目录到 snapshot：移除多余文件与空目录、写回原文件；snapshot 为空时连同 root 目录一起删除。"""
    if not snapshot:
        if root.exists():
            shutil.rmtree(root, ignore_errors=True)
        return
    if not root.exists():
        root.mkdir(parents=True, exist_ok=True)
    for p in sorted(root.rglob("*"), key=lambda x: len(x.parts), reverse=True):
        rel = p.relative_to(root).as_posix()
        if p.is_file() and rel not in snapshot:
            p.unlink()
        elif p.is_dir():
            try:
                p.rmdir()  # removes empty dirs; non-empty dirs with remaining snapshot files fail and stay
            except OSError:
                pass
    for rel, content in snapshot.items():
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)


def test_wheel_contents_and_extracted_packaged_init(tmp_path):
    wheel_out = tmp_path / "wheel-out"
    wheel_out.mkdir()

    pre_egg_dirs = {p.name for p in ROOT.glob("*.egg-info")}
    snapshots = {name: _snapshot_tree_bytes(ROOT / name) for name in pre_egg_dirs}
    build_dir = ROOT / "build"
    build_existed = build_dir.exists()
    build_snapshot = _snapshot_tree_bytes(build_dir) if build_existed else {}

    try:
        build_result = _run(
            [sys.executable, "-m", "build", "--wheel", "--no-isolation",
             "--outdir", str(wheel_out)],
            cwd=ROOT,
            env=_clean_env(),
            timeout=180,
        )
        assert build_result.returncode == 0, build_result.stderr + "\n" + build_result.stdout

        wheels = sorted(wheel_out.glob(f"teacher_desk-{_pyproject_version()}-*.whl"))
        assert len(wheels) == 1, list(wheel_out.iterdir())
        wheel_path = wheels[0]

        with zipfile.ZipFile(wheel_path) as zf:
            names = zf.namelist()
            name_set = set(names)
            for required in (
                "app/cli.py", "app/bootstrap.py", "app/core/spa.py", "app/main.py",
                "app/alembic/env.py", "app/alembic/script.py.mako",
            ):
                assert required in name_set, f"missing {required} in wheel"

            source_versions = sorted(
                p.name for p in (ROOT / "app" / "alembic" / "versions").glob("*.py")
            )
            wheel_version_names = sorted(
                n.rsplit("/", 1)[-1] for n in names
                if n.startswith("app/alembic/versions/") and n.endswith(".py")
            )
            assert wheel_version_names == source_versions
            assert len(wheel_version_names) == len(source_versions)

            for domain in (
                "auth", "users", "classes", "students", "subjects", "teachers",
                "semesters", "scores", "analytics", "dashboard", "attendance", "seating",
                "conduct", "points", "homework", "notifications", "parent", "settings",
                "logs", "page_access",
            ):
                assert f"app/modules/{domain}/router.py" in name_set

            forbidden = []
            for name in names:
                lower = name.lower()
                base = name.rsplit("/", 1)[-1]
                if base.lower() == ".env" or lower.endswith(".env"):
                    forbidden.append(name)
                elif lower.endswith(".db"):
                    forbidden.append(name)
                elif "七下期末.xlsx" in name:
                    forbidden.append(name)
                elif "__pycache__" in name or lower.endswith(".pyc"):
                    forbidden.append(name)
                elif "cpolar" in lower or name.startswith("alembic/"):
                    forbidden.append(name)
            assert not forbidden, f"forbidden files in wheel: {forbidden}"

            entry_points_files = [
                n for n in names if n.endswith(".dist-info/entry_points.txt")
            ]
            assert len(entry_points_files) == 1
            ep_text = zf.read(entry_points_files[0]).decode("utf-8")
            normalized_ep = " ".join(ep_text.split())
            assert "teacher-desk = app.cli:main" in normalized_ep, ep_text

            metadata_files = [n for n in names if n.endswith(".dist-info/METADATA")]
            assert len(metadata_files) == 1
            metadata = zf.read(metadata_files[0]).decode("utf-8")
            assert f"Version: {_pyproject_version()}" in metadata.splitlines()

            extract_dir = tmp_path / "extracted"
            zf.extractall(extract_dir)

        # Verify script files physically extracted and no root alembic.ini present there.
        assert (extract_dir / "app" / "alembic" / "script.py.mako").is_file()
        assert not (extract_dir / "alembic.ini").exists()

        run_cwd = tmp_path / "extracted-run-cwd"
        run_cwd.mkdir()
        ext_data = tmp_path / "extracted-data"
        ext_env = _clean_env(PYTHONPATH=str(extract_dir))
        # Only the extracted wheel on PYTHONPATH; cwd outside repo and outside extract_dir.

        probe_code = (
            "from pathlib import Path\n"
            "import app\n"
            "extract = Path(" + repr(str(extract_dir)) + ").resolve()\n"
            "actual = Path(app.__file__).resolve()\n"
            "assert actual.is_relative_to(extract), f'imported wrong app: {actual}'\n"
            "print('APP_FILE=' + str(actual))\n"
        )
        probe = _run([sys.executable, "-c", probe_code], cwd=run_cwd, env=ext_env)
        assert probe.returncode == 0, probe.stderr
        assert str(extract_dir) in probe.stdout

        cli_help = _run([sys.executable, "-m", "app.cli", "--help"], cwd=run_cwd, env=ext_env)
        assert cli_help.returncode == 0, cli_help.stderr

        # Packaged-mode proof: run `python -m app.cli --init-only` using only extracted wheel code.
        init_run = _run(
            [sys.executable, "-m", "app.cli", "--init-only",
             "--data-dir", str(ext_data), "--no-xlsx"],
            cwd=run_cwd,
            env=ext_env,
            timeout=90,
        )
        assert init_run.returncode == 0, init_run.stderr + "\n" + init_run.stdout

        ext_db = ext_data / "ddclass.db"
        assert ext_db.is_file()
        assert (ext_data / ".env").is_file()
        ext_values = _parse_dotenv(ext_data / ".env")
        assert len(ext_values["SECRET_KEY"]) >= 64
        assert ext_values["DATABASE_URL"] == f"sqlite:///{ext_db.resolve().as_posix()}"

        tables, versions = _sqlite_tables_and_version(ext_db)
        assert set(_baseline()["tables"]).issubset(tables)
        assert versions == [ALEMBIC_HEAD]

        from app.core.security import verify_password
        conn = sqlite3.connect(f"file:{ext_db.as_posix()}?mode=ro", uri=True)
        try:
            row = conn.execute(
                "SELECT hashed_password FROM users WHERE username='admin'"
            ).fetchone()
            assert row and verify_password("admin123", row[0])
        finally:
            conn.close()
        assert list(run_cwd.iterdir()) == []
    finally:
        for name, snap in snapshots.items():
            _restore_tree_bytes(ROOT / name, snap)
        for p in ROOT.glob("*.egg-info"):
            if p.name not in pre_egg_dirs:
                _restore_tree_bytes(p, {})  # snapshot empty -> removes top-level dir itself
        if build_existed:
            _restore_tree_bytes(build_dir, build_snapshot)
        elif build_dir.exists():
            _restore_tree_bytes(build_dir, {})


# ---------------------------------------------------------------------------
# Review Fix Round 1 regressions
# ---------------------------------------------------------------------------


def test_init_database_never_targets_stale_database_url(tmp_path, monkeypatch):
    """Critical 1: 显式 data_dir 绝不使用进程残留 DATABASE_URL，即使 TEACHER_DESK_DATA_DIR 相同且 reset=True。"""
    from app.bootstrap import ensure_runtime_env, init_database

    stale_dir = tmp_path / "stale"
    init_database(reset=False, with_xlsx=False, seed_defaults=True, data_dir=stale_dir)
    stale_db = stale_dir / "ddclass.db"

    def count_users(db_file: Path) -> int:
        conn = sqlite3.connect(str(db_file))
        try:
            return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        finally:
            conn.close()

    assert count_users(stale_db) == 2

    # Reviewer reproduction: new dir prepared via ensure_runtime_env + env vars, stale DATABASE_URL exported.
    new_dir = tmp_path / "target-new"
    ensure_runtime_env(new_dir)
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{stale_db.resolve().as_posix()}")
    monkeypatch.setenv("TEACHER_DESK_ENV_FILE", str(new_dir / ".env"))
    monkeypatch.setenv("TEACHER_DESK_DATA_DIR", str(new_dir))

    init_database(reset=True, with_xlsx=False, seed_defaults=True, data_dir=new_dir)

    assert count_users(stale_db) == 2, "stale DATABASE_URL database was modified/cleared!"
    assert _sqlite_tables_and_version(stale_db)[1] == [ALEMBIC_HEAD]

    new_db = new_dir / "ddclass.db"
    assert new_db.is_file()
    assert _sqlite_tables_and_version(new_db)[1] == [ALEMBIC_HEAD]
    assert count_users(new_db) == 2

    # Variant: explicit data_dir without .env falls back to <data_dir>/ddclass.db even with stale env DB.
    no_env_dir = tmp_path / "no-env-data-dir"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{stale_db.resolve().as_posix()}")
    monkeypatch.delenv("TEACHER_DESK_ENV_FILE", raising=False)
    monkeypatch.setenv("TEACHER_DESK_DATA_DIR", str(no_env_dir))
    init_database(reset=False, with_xlsx=False, seed_defaults=False, data_dir=no_env_dir)
    assert (no_env_dir / "ddclass.db").is_file()
    assert count_users(stale_db) == 2

    # Variant: explicit env_file parameter with custom sqlite URL is honored over stale env.
    custom_dir = tmp_path / "custom-env-dir"
    custom_env = tmp_path / "explicit-custom.env"
    custom_db = custom_dir / "from-custom-env.db"
    custom_env.write_text(
        f"SECRET_KEY={'9' * 64}\nDATABASE_URL=sqlite:///{custom_db.as_posix()}\n",
        encoding="utf-8",
    )
    init_database(
        reset=False, with_xlsx=False, seed_defaults=False,
        data_dir=custom_dir, env_file=custom_env,
    )
    assert custom_db.is_file()
    assert _sqlite_tables_and_version(custom_db)[1] == [ALEMBIC_HEAD]
    assert count_users(stale_db) == 2

    # Variant: data_dir=None uses freshly instantiated Settings() honoring current TEACHER_DESK_ENV_FILE.
    data_none_dir = tmp_path / "data-none-dotenv-dir"
    data_none_dir.mkdir()
    data_none_db = data_none_dir / "dotenv-bound.db"
    data_none_env = data_none_dir / "env-for-none.env"
    data_none_env.write_text(
        f"SECRET_KEY={'8' * 64}\nDATABASE_URL=sqlite:///{data_none_db.as_posix()}\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("TEACHER_DESK_ENV_FILE", str(data_none_env))
    init_database(reset=False, with_xlsx=False, seed_defaults=False, data_dir=None)
    assert data_none_db.is_file()
    assert _sqlite_tables_and_version(data_none_db)[1] == [ALEMBIC_HEAD]
    assert count_users(stale_db) == 2


def test_cli_dotenv_inline_comment_export_and_env_port_precedence(tmp_path):
    """Important 2: dotenv_values 语义（行内注释/export）+ 外部 BACKEND_PORT 优先于 dotenv。"""
    data_dir = tmp_path / "cli-dotenv-data"
    data_dir.mkdir()
    dotenv_db = data_dir / "cli-custom.db"
    key = "7" * 64
    (data_dir / ".env").write_text(
        f"SECRET_KEY={key}\n"
        "BACKEND_PORT=8124 # port\n"
        "export BACKEND_HOST=127.0.0.1\n"
        f"DATABASE_URL=sqlite:///{dotenv_db.as_posix()}\n",
        encoding="utf-8",
    )
    cwd = tmp_path / "external-cwd"
    cwd.mkdir()

    code = (
        "import json\n"
        "import uvicorn\n"
        "captured = {}\n"
        "def fake_run(app, **kwargs):\n"
        "    captured['host'] = kwargs.get('host')\n"
        "    captured['port'] = kwargs.get('port')\n"
        "    captured['is_app_instance'] = not isinstance(app, str)\n"
        "uvicorn.run = fake_run\n"
        "from app.cli import main\n"
        "rc = main(['--data-dir', " + repr(str(data_dir)) + ", '--no-xlsx'])\n"
        "print('CAPTURE_JSON=' + json.dumps({'rc': rc, **captured}))\n"
    )
    result = _run(
        [sys.executable, "-c", code],
        cwd=cwd,
        env=_clean_env(BACKEND_PORT="9990"),
    )
    assert result.returncode == 0, result.stderr + "\n" + result.stdout
    cap_line = next(l for l in result.stdout.splitlines() if l.startswith("CAPTURE_JSON="))
    info = json.loads(cap_line.split("=", 1)[1])
    assert info["rc"] == 0
    assert info["port"] == 9990, info  # external env BACKEND_PORT must beat dotenv 8124
    assert info["host"] == "127.0.0.1", info  # export BACKEND_HOST from dotenv must be parsed
    assert info["is_app_instance"] is True
    assert dotenv_db.is_file(), "CLI must initialize the DATABASE_URL from target dotenv"
    assert not (data_dir / "ddclass.db").exists() or dotenv_db.name == "ddclass.db"
    assert list(cwd.iterdir()) == []


def test_cli_preserves_external_no_ui_and_static_dir_env(tmp_path):
    """Minor 2: 未传 --no-ui / --static-dir 时不得 pop 外部 TEACHER_DESK_NO_UI / TEACHER_DESK_STATIC_DIR。"""
    import uvicorn
    from app.cli import main as cli_main

    static_root = tmp_path / "external-static"
    _write_web_layout(static_root, flat=False)

    saved_environ = os.environ.copy()
    try:
        # Case A: external TEACHER_DESK_NO_UI=1 without --no-ui flag -> stays set and app serves JSON at /
        calls = []
        orig_run = uvicorn.run
        uvicorn.run = lambda *a, **kw: calls.append((a, kw))
        try:
            os.environ["TEACHER_DESK_NO_UI"] = "1"
            os.environ.pop("TEACHER_DESK_STATIC_DIR", None)
            rc = cli_main([
                "--data-dir", str(tmp_path / "d-noui-env"),
                "--no-xlsx", "--host", "127.0.0.1", "--port", "18771",
            ])
            assert rc in (None, 0)
            assert os.environ.get("TEACHER_DESK_NO_UI") == "1"
            assert len(calls) == 1 and not isinstance(calls[0][0][0], str)
            with TestClient(calls[0][0][0]) as client:
                assert client.get("/").json() == {"message": "班级管理系统 API", "status": "running"}

            # Case B: external TEACHER_DESK_STATIC_DIR without --static-dir -> stays set and mounts SPA
            calls.clear()
            os.environ.pop("TEACHER_DESK_NO_UI", None)
            os.environ["TEACHER_DESK_STATIC_DIR"] = str(static_root)
            rc2 = cli_main([
                "--data-dir", str(tmp_path / "d-static-env"),
                "--no-xlsx", "--host", "127.0.0.1", "--port", "18772",
            ])
            assert rc2 in (None, 0)
            assert os.environ.get("TEACHER_DESK_STATIC_DIR") == str(static_root)
            assert len(calls) == 1 and not isinstance(calls[0][0][0], str)
            with TestClient(calls[0][0][0]) as client:
                r = client.get("/dashboard")
                assert r.status_code == 200 and "web-shell" in r.text
                assert client.get("/assets/a.js").status_code == 200
        finally:
            uvicorn.run = orig_run
    finally:
        os.environ.clear()
        os.environ.update(saved_environ)


def test_non_spa_paths_return_404_json_on_post(tmp_path):
    """Minor 1: POST 到缺失 API/静态路径返回 404 JSON，真实 API 路由鉴权不受影响。"""
    static_base = tmp_path / "static-post"
    _write_web_layout(static_base, flat=False)
    from app.main import create_app

    app = create_app(static_dir=static_base)
    with TestClient(app) as client:
        for url in ("/api/nonexistent", "/api/definitely-missing-post", "/assets/missing.js", "/parent/assets/missing.js", "/missing.js"):
            r = client.post(url)
            _assert_is_404_non_html(r)
        # Real registered API route still matches its own router and enforces auth (401 without token).
        assert client.get("/api/auth/me").status_code == 401


def test_wheel_cleanup_helpers_remove_root_dirs(tmp_path):
    """Minor 5: _restore_tree_bytes/remove helper 能完整清除新建顶层目录与空目录。"""
    target = tmp_path / "build"
    (target / "sub").mkdir(parents=True)
    (target / "sub" / "file.txt").write_text("x", encoding="utf-8")
    (target / "empty_dir").mkdir()

    # Restoring a pre-existing snapshot removes new nested and empty directories.
    snap = _snapshot_tree_bytes(target)
    _restore_tree_bytes(target, snap)
    assert (target / "sub" / "file.txt").is_file()
    assert not (target / "empty_dir").exists()

    # Removing a newly created tree removes the root directory itself.
    _restore_tree_bytes(target, {})
    assert not target.exists()


def test_run_py_is_thin_wrapper_and_env_bat_updated():
    run_text = (ROOT / "run.py").read_text(encoding="utf-8")
    assert "app.cli" in run_text
    assert "default_data_dir" in run_text
    assert "docs/delivery/" in run_text
    assert "def _seed_students_and_scores" not in run_text
    assert not (ROOT / "alembic").exists()
    assert (ROOT / "app" / "alembic" / "env.py").is_file()

    ini_text = (ROOT / "alembic.ini").read_text(encoding="utf-8")
    assert "script_location = app/alembic" in ini_text

    bat_text = (ROOT / "start-backend.bat").read_text(encoding="utf-8")
    assert "python run.py" in bat_text
