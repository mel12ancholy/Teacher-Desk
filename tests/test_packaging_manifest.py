"""Packaging manifests and dependency installation contracts (Task 1).

These tests only inspect declarative metadata and lockfiles. They must not
import `app.cli` (created in Task 4) or TypeScript sources (created in Task 2+).
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10
    import tomli as tomllib

import pytest

ROOT = Path(__file__).resolve().parents[1]

RUNTIME_LOCK_LINES = [
    "fastapi==0.109.0",
    "uvicorn==0.27.0",
    "sqlalchemy==2.0.25",
    "psycopg2-binary==2.9.9",
    "pydantic==2.5.3",
    "pydantic-settings==2.1.0",
    "python-jose[cryptography]==3.3.0",
    "passlib[bcrypt]==1.7.4",
    "bcrypt==4.0.1",
    "python-multipart==0.0.6",
    "openpyxl==3.1.5",
    "httpx==0.26.0",
    "alembic==1.20.1",
]

WORKSPACES = {
    "apps/web": "@teacher-desk/web",
    "apps/parent": "@teacher-desk/parent",
    "packages/ui": "@teacher-desk/ui",
    "packages/shared": "@teacher-desk/shared",
    "packages/i18n": "@teacher-desk/i18n",
}

REQUIRED_ROOT_SCRIPTS = [
    "dev",
    "dev:api",
    "dev:web",
    "dev:parent",
    "build",
    "typecheck",
    "test",
    "test:coverage",
    "i18n:extract",
    "i18n:check",
    "i18n:pseudo",
    "check:docs",
    "check:versions",
    "build:package",
]

REQUIRED_ROOT_DEV_DEPS = {
    "typescript": "^5.7",
    "vite": "^6.0",
    "@vitejs/plugin-react": "^4.3",
    "tailwindcss": "^4.0",
    "@tailwindcss/vite": "^4.0",
    "vitest": "^2.1",
    "@vitest/coverage-v8": "^2.1",
    "jsdom": "^25",
    "@testing-library/react": "^16",
    "@testing-library/jest-dom": "^6",
    "@testing-library/user-event": "^14",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "@types/node": "^22",
}

FORBIDDEN_FRONTEND_DEPS = {
    "vue",
    "vue-router",
    "pinia",
    "element-plus",
    "@element-plus/icons-vue",
    "@vitejs/plugin-vue",
}


def load_json(path: Path) -> dict:
    assert path.is_file(), f"Missing expected file: {path.relative_to(ROOT)}"
    return json.loads(path.read_text(encoding="utf-8"))


def load_pyproject() -> dict:
    path = ROOT / "pyproject.toml"
    assert path.is_file(), "pyproject.toml must exist"
    return tomllib.loads(path.read_text(encoding="utf-8"))


def requirement_lines(text: str) -> list[str]:
    return [
        line.strip()
        for line in text.splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]


# ---------------------------------------------------------------------------
# pyproject.toml and requirements.txt
# ---------------------------------------------------------------------------


def test_pyproject_project_metadata_and_console_script():
    data = load_pyproject()
    project = data["project"]
    assert project["name"] == "teacher-desk"
    assert re.fullmatch(r"\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?", project["version"])
    assert project.get("readme") == "README.md"
    assert project.get("requires-python")
    scripts = project.get("scripts", {})
    assert scripts.get("teacher-desk") == "app.cli:main"

    build_system = data["build-system"]
    assert "setuptools.build_meta" == build_system["build-backend"]
    assert any(req.startswith("setuptools") for req in build_system["requires"])


def test_pyproject_dependencies_match_runtime_lock_and_dev_extra():
    data = load_pyproject()
    project = data["project"]
    assert project["requires-python"] == ">=3.10"
    deps = project["dependencies"]
    assert sorted(deps) == sorted(RUNTIME_LOCK_LINES)
    assert not any(d.lower().startswith("pytest") for d in deps)

    raw_dev = project["optional-dependencies"]["dev"]
    dev = [re.sub(r"\s+", "", d).lower() for d in raw_dev]
    assert "pytest==9.1.1" in dev
    assert "pytest-cov>=5,<7" in dev
    assert "build>=1.2,<2" in dev
    assert "pyyaml>=6,<7" in dev
    # `python -m build --wheel --no-isolation` is used by tests and build_release.py,
    # so every [build-system].requires package must also be installed by dev extras.
    for req in data["build-system"]["requires"]:
        req_name = re.split(r"[<>=!~;\[]", req)[0].strip().lower()
        dev_names = [re.split(r"[<>=!~;\[]", d)[0] for d in dev]
        assert req_name in dev_names, f"build-system req {req_name} missing from dev extra for --no-isolation"
    assert any(
        re.sub(r"\s+", "", d).lower() == "tomli>=2;python_version<'3.11'"
        for d in raw_dev
    ), "dev extra must declare tomli>=2 for python_version < '3.11'"


def test_pyproject_setuptools_find_and_package_data():
    tool_setuptools = load_pyproject()["tool"]["setuptools"]
    find_cfg = tool_setuptools["packages"]["find"]
    assert "app*" in find_cfg["include"]

    package_data = tool_setuptools["package-data"]
    assert isinstance(package_data, dict) and package_data
    patterns = [p for values in package_data.values() for p in values]

    assert "alembic/versions/*.py" in patterns
    assert "alembic/*.mako" in patterns
    assert any("static/" in p for p in patterns)
    # Patterns must cover the real in-wheel locations under app/ (recursive globs).
    from fnmatch import fnmatch

    def covered(rel_path: str) -> bool:
        return any(
            fnmatch(rel_path, p) or fnmatch(f"app/{rel_path}", p) or fnmatch(rel_path, f"*/{p}")
            for p in patterns
        )

    assert covered("alembic/script.py.mako")
    assert covered("alembic/versions/4f0f45de5d48_initial_schema.py")
    assert covered("static/web/index.html")
    assert covered("static/web/assets/index-abc123.js")
    assert covered("static/parent/assets/parent-def456.css")


def test_requirements_txt_keeps_lock_lines_and_points_to_pyproject():
    text = (ROOT / "requirements.txt").read_text(encoding="utf-8")
    lines = requirement_lines(text)
    assert lines == RUNTIME_LOCK_LINES + ["pytest==9.1.1"]
    header_comments = [
        line for line in text.splitlines() if line.lstrip().startswith("#")
    ][:4]
    assert any("pyproject.toml" in line for line in header_comments)


def test_pytest_configuration_still_scopes_tests_directory():
    data = load_pyproject()
    assert "pytest" not in data.get("tool", {}), (
        "pytest config must live solely in pytest.ini, not [tool.pytest.ini_options]"
    )
    ini = (ROOT / "pytest.ini").read_text(encoding="utf-8")
    assert re.search(r"^\s*testpaths\s*=\s*tests\s*$", ini, re.MULTILINE)
    for marker in ("unit", "integration", "slow"):
        assert re.search(rf"^\s*{marker}\s*:", ini, re.MULTILINE)


# ---------------------------------------------------------------------------
# Root and workspace package.json manifests
# ---------------------------------------------------------------------------


def test_root_package_json_version_workspaces_and_scripts():
    pkg = load_json(ROOT / "package.json")
    assert pkg["name"]
    assert pkg["version"] == load_pyproject()["project"]["version"]
    assert pkg.get("private") is True
    assert pkg["workspaces"] == ["apps/*", "packages/*"]
    for script in REQUIRED_ROOT_SCRIPTS:
        assert isinstance(pkg["scripts"].get(script), str) and pkg["scripts"][script].strip()


def test_root_package_json_dev_dependencies():
    dev_deps = load_json(ROOT / "package.json")["devDependencies"]
    for name, spec in REQUIRED_ROOT_DEV_DEPS.items():
        assert dev_deps.get(name) == spec, f"{name} expected {spec}, got {dev_deps.get(name)}"
    web_deps = load_json(ROOT / "apps" / "web" / "package.json")["dependencies"]
    for name in ("react-router-dom", "@tanstack/react-query"):
        assert dev_deps.get(name) == web_deps[name], (
            f"root devDependencies {name} should match apps/web range {web_deps[name]}"
        )


@pytest.mark.parametrize("rel_dir,expected_name", sorted(WORKSPACES.items()))
def test_workspace_package_json_contract(rel_dir: str, expected_name: str):
    pkg = load_json(ROOT / rel_dir / "package.json")
    assert pkg["name"] == expected_name
    assert pkg["version"] == load_pyproject()["project"]["version"]
    assert pkg["type"] == "module"

    scripts = pkg.get("scripts", {})
    for name in ("build", "typecheck"):
        assert isinstance(scripts.get(name), str) and scripts[name].strip()
    if rel_dir.startswith("apps/"):
        for name in ("dev", "preview"):
            assert isinstance(scripts.get(name), str) and scripts[name].strip()
        deps = pkg.get("dependencies", {})
        dev_deps = pkg.get("devDependencies", {})
        all_deps = {**deps, **dev_deps}
        assert "react" in deps and "react-dom" in deps
        assert "tailwindcss" in all_deps
        for forbidden in FORBIDDEN_FRONTEND_DEPS:
            assert forbidden not in all_deps
    else:
        assert pkg.get("main") == "./src/index.ts"
        exports = pkg.get("exports")
        export_values = (
            [exports]
            if isinstance(exports, str)
            else [v for v in _flatten_strings(exports)]
        )
        assert "./src/index.ts" in export_values

    # Local workspace package dependencies use the npm-linkable "*" protocol.
    for section in ("dependencies", "devDependencies", "peerDependencies"):
        for dep_name, dep_spec in pkg.get(section, {}).items():
            if dep_name.startswith("@teacher-desk/"):
                assert dep_spec == "*", f"{dep_name} must use '*', got {dep_spec}"


def _flatten_strings(node) -> list[str]:
    if isinstance(node, str):
        return [node]
    if isinstance(node, dict):
        out: list[str] = []
        for value in node.values():
            out.extend(_flatten_strings(value))
        return out
    if isinstance(node, list):
        out = []
        for item in node:
            out.extend(_flatten_strings(item))
        return out
    return []


def test_workspace_specific_runtime_dependencies():
    manifests = {
        rel: load_json(ROOT / rel / "package.json") for rel in WORKSPACES
    }

    def deps(rel: str) -> dict:
        pkg = manifests[rel]
        return {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}

    shared_deps = deps("packages/shared")
    assert shared_deps.get("axios") == "^1.7"
    assert shared_deps.get("xlsx") == "0.18.5"

    ui_deps = deps("packages/ui")
    for name, spec in {
        "sonner": "^2",
        "clsx": "^2.1",
        "tailwind-merge": "^2.6",
        "class-variance-authority": "^0.7",
        "@radix-ui/react-dialog": "^1.1",
        "@radix-ui/react-tabs": "^1.1",
        "@radix-ui/react-dropdown-menu": "^2.1",
        "@radix-ui/react-switch": "^1.1",
        "@radix-ui/react-slot": "^1.1",
        "echarts": "^5.6",
        "lucide-react": "^0.468",
    }.items():
        assert ui_deps.get(name) == spec, f"ui {name} expected {spec}"

    i18n_deps = deps("packages/i18n")
    for name, spec in {
        "i18next": "^27",
        "react-i18next": "^18",
        "i18next-icu": "^2.7",
        "intl-messageformat": "^11",
    }.items():
        assert i18n_deps.get(name) == spec, f"i18n {name} expected {spec}"

    for app in ("apps/web", "apps/parent"):
        app_deps = deps(app)
        for name, spec in {
            "react": "^19",
            "react-dom": "^19",
            "react-router-dom": "^7",
            "@tanstack/react-query": "^5",
        }.items():
            assert app_deps.get(name) == spec, f"{app} {name} expected {spec}"


# ---------------------------------------------------------------------------
# TS / Vitest configs, gitignore, lockfile sync
# ---------------------------------------------------------------------------


def test_tsconfig_paths_and_vitest_config_exist():
    tsconfig = load_json(ROOT / "tsconfig.json")
    assert tsconfig["compilerOptions"]["strict"] is True
    assert "apps/*/vite.config.ts" in tsconfig["include"]
    assert "scripts/**/*.ts" in tsconfig["include"]
    paths = tsconfig["compilerOptions"]["paths"]

    def targets(key: str) -> list[str]:
        return [p.lstrip("./") for p in paths.get(key, [])]

    assert "apps/web/src/*" in targets("@web/*")
    assert "apps/parent/src/*" in targets("@parent/*")
    for pkg_name in ("ui", "shared", "i18n"):
        assert f"packages/{pkg_name}/src/index.ts" in targets(f"@teacher-desk/{pkg_name}")

    vitest_text = (ROOT / "vitest.config.ts").read_text(encoding="utf-8")
    assert "vitest/config" in vitest_text
    assert "@web" in vitest_text and "@parent" in vitest_text


def test_gitignore_covers_release_build_cache_and_keeps_user_rules():
    text = (ROOT / ".gitignore").read_text(encoding="utf-8")
    lines = {line.strip() for line in text.splitlines() if line.strip()}
    for required in (
        "release-dist/",
        "build/",
        ".package-staging/",
        ".package-cache/",
        "app/static/",
        "coverage/",
        "*.egg-info/",
        ".superpowers/",
        ".cache/",
        ".pytest_cache/",
        ".env",
        "!.env.example",
        "node_modules/",
        "*.db",
        "七下期末.xlsx",
        "tools/cpolar/",
    ):
        assert required in lines, f".gitignore missing {required}"


@pytest.mark.parametrize(
    "rel_path,should_be_ignored",
    [
        ("tests/test_packaging_manifest.py", False),
        ("tests/test_auth.py", False),
        ("scripts/check_doc_links.py", False),
        ("scripts/migrate_helper.py", False),
        ("scripts/update_env_sample.py", False),
        ("test_api.py", True),
        ("check_local_scratch.py", True),
        ("migrate_scratch.py", True),
        ("app/modules/logs/router.py", False),
        ("app/modules/logs/service.py", False),
        ("apps/web/src/features/logs/LogsPage.tsx", False),
        ("docs/features/logs/README.md", False),
        ("logs/runtime.log", True),
    ],
)
def test_gitignore_anchors_manual_script_patterns_to_root(
    rel_path: str, should_be_ignored: bool
):
    result = subprocess.run(
        ["git", "check-ignore", "-q", "--no-index", rel_path],
        cwd=ROOT,
    )
    if should_be_ignored:
        assert result.returncode == 0, f"{rel_path} should be gitignored"
    else:
        assert result.returncode != 0, f"{rel_path} should NOT be gitignored"


def test_root_package_lock_synced_with_all_manifest_versions():
    lock = load_json(ROOT / "package-lock.json")
    assert lock.get("lockfileVersion", 0) >= 3 or lock.get("lockfileVersion") >= 2
    assert lock["version"] == load_pyproject()["project"]["version"]
    packages = lock["packages"]
    assert packages[""]["version"] == load_pyproject()["project"]["version"]
    for rel_dir, pkg_name in WORKSPACES.items():
        assert packages[rel_dir]["version"] == load_pyproject()["project"]["version"], rel_dir
        link_key = f"node_modules/{pkg_name}"
        assert link_key in packages and packages[link_key].get("link") is True

    # npm workspaces must keep a single lockfile at the repository root.
    for rel_dir in WORKSPACES:
        assert not (ROOT / rel_dir / "package-lock.json").exists()
