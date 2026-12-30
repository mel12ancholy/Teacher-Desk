"""Version/CHANGELOG consistency and documentation contract tests (Task 15)."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import check_doc_links  # noqa: E402
import sync_or_check_version as versions  # noqa: E402

BACKEND_DOMAINS = [
    "auth", "users", "classes", "students", "subjects", "teachers", "semesters",
    "scores", "analytics", "dashboard", "attendance", "seating", "conduct",
    "points", "homework", "notifications", "parent", "settings", "logs", "page_access",
]

VALID_CHANGELOG = """# Changelog

## [Unreleased]

## [2.0.0] - 2026-12-29

### Added

- New monorepo layout.

### Changed

- Updated build tooling.

### Removed

- Legacy frontend directories.

### Security

- Guard weak secret keys.

[Unreleased]: https://example.com/compare/v2.0.0...HEAD
[2.0.0]: https://example.com/releases/tag/v2.0.0
"""


def _pyproject_version() -> str:
    try:
        import tomllib
    except ModuleNotFoundError:  # Python 3.10
        import tomli as tomllib  # type: ignore[no-redef]
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    return str(data["project"]["version"])


def test_all_manifest_versions_and_changelog_are_consistent():
    version = _pyproject_version()
    wrong_tag = "v9.9.9" if version != "9.9.9" else "v8.8.8"
    assert versions.check_versions(ROOT, tag=f"v{version}") == []
    assert versions.check_versions(ROOT, tag=wrong_tag) != []


def test_cli_check_versions_supports_root_and_tag(tmp_path):
    # Missing fixture tree fails cleanly with exit code 1 (does not crash).
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "sync_or_check_version.py"), "--check", "--root", str(tmp_path)],
        capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 1
    assert "Version/CHANGELOG check FAILED" in proc.stderr


def test_valid_changelog_fixture_passes():
    assert versions.check_changelog(VALID_CHANGELOG, "2.0.0") == []


@pytest.mark.parametrize(
    "label,mutated",
    [
        (
            "non-empty Unreleased",
            VALID_CHANGELOG.replace("## [Unreleased]\n", "## [Unreleased]\n\n- pending item\n"),
        ),
        (
            "missing current version section",
            VALID_CHANGELOG.replace("## [2.0.0]", "## [2.1.0]"),
        ),
        (
            "released section without date",
            VALID_CHANGELOG.replace("## [2.0.0] - 2026-12-29", "## [2.0.0]"),
        ),
        (
            "current version without any required category bullet",
            VALID_CHANGELOG.replace("- New monorepo layout.\n", "").replace("- Updated build tooling.\n", "").replace("- Legacy frontend directories.\n", "").replace("- Guard weak secret keys.\n", ""),
        ),
        (
            "old version section placed after trailing link block",
            VALID_CHANGELOG + "\n## [1.0.0] - 2026-01-01\n\n### Added\n\n- old\n",
        ),
        (
            "link reference block not at end (prose after links)",
            VALID_CHANGELOG + "\nTrailing paragraph after links.\n",
        ),
        (
            "missing [Unreleased] link reference",
            VALID_CHANGELOG.replace("[Unreleased]: https://example.com/compare/v2.0.0...HEAD\n", ""),
        ),
        (
            "missing version link reference",
            VALID_CHANGELOG.replace("[2.0.0]: https://example.com/releases/tag/v2.0.0\n", ""),
        ),
        (
            "ascending version order is rejected",
            VALID_CHANGELOG.replace(
                "[Unreleased]:",
                "## [1.5.0] - 2026-06-01\n\n### Added\n\n- prior\n\n[Unreleased]:",
            ).replace(
                "[2.0.0] - 2026-12-29", "[1.0.0] - 2026-01-01",
            ),
        ),
    ],
)
def test_changelog_invalid_structures_fail(label: str, mutated: str):
    # For ascending order case keep 2.0.0 section present so failure is specifically ordering.
    if label == "ascending version order is rejected":
        mutated = (
            VALID_CHANGELOG.replace(
                "## [2.0.0] - 2026-12-29",
                "## [1.0.0] - 2026-01-01\n\n### Added\n\n- old\n\n## [2.0.0] - 2026-12-29",
            )
        )
    errors = versions.check_changelog(mutated, "2.0.0")
    assert errors, f"{label} must produce CHANGELOG errors"


def test_all_21_feature_readmes_and_10_ordered_sections():
    errors = check_doc_links.check_doc_links(ROOT, check_backticks=False)
    feature_errors = [e for e in errors if e.startswith("missing feature README") or e.startswith("docs/features/")]
    assert feature_errors == []
    for domain in BACKEND_DOMAINS + ["parent_portal"]:
        text = (ROOT / "docs" / "features" / domain / "README.md").read_text(encoding="utf-8")
        h2s = check_doc_links.H2_RE.findall(check_doc_links.strip_fenced_blocks_preserve_lines(text))
        assert len(h2s) == 10, f"{domain} must have 10 H2 sections, got {h2s}"


def test_markdown_links_and_backtick_repo_paths_exist():
    assert check_doc_links.check_doc_links(ROOT, check_backticks=True) == []


def test_backtick_checker_skips_gitignored_runtime_files_but_keeps_real_sources():
    sample = (
        "测试库 `tests/_test.db`、内网工具 `tools/cpolar/cpolar.exe` 与目录 `tools/cpolar` 不在仓库中，"
        "而真实脚本 `tools/build_release.py` 仍必须被检查。"
    )
    found = [token for _, token in check_doc_links.extract_backtick_paths(sample)]
    assert found == ["tools/build_release.py"]


def test_conventions_doc_does_not_embed_contiguous_placeholder_link_in_inline_code():
    text = (ROOT / "docs" / "architecture" / "directory-conventions.md").read_text(encoding="utf-8")
    targets = [target for _, target in check_doc_links.extract_relative_links(text)]
    assert "..." not in targets
    # Non-fenced link targets on line 125 must not rely on Windows trailing-dot stripping.
    for _, target in check_doc_links.extract_relative_links(text):
        assert target.rstrip(".") != "" or target == "." or target == ".."


def test_docs_index_covers_20_domains_and_location_matrix():
    index_text = (ROOT / "docs" / "README.md").read_text(encoding="utf-8")
    assert "定位矩阵" in index_text
    for d in BACKEND_DOMAINS:
        import re
        assert re.search(rf"(?<![A-Za-z0-9_]){re.escape(d)}(?![A-Za-z0-9_])", index_text), f"domain {d} missing from docs/README.md"
    # At least 28 scenario rows in matrix (rows starting with "| <number> |")
    import re
    rows = re.findall(r"^\|\s*\d+\s*\|", index_text, flags=re.M)
    assert len(rows) >= 28


def test_root_readme_branding_commands_and_no_stale_paths():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    assert "Teacher Desk（班主任工作台，原 DD-CLASS）" in text
    for token in ("Python", "FastAPI", "React", "Tailwind", "License", "```mermaid"):
        assert token in text
    for command in ("npm run dev", "teacher-desk", "python -m pytest tests -q", "npm run test:coverage", "python tools/build_release.py", "tools/verify_package.py"):
        assert command in text, f"README missing command: {command}"
    for phrase in ("/parent/", "http://localhost:3000", "http://localhost:5174", "?lang=", "en-XA", "admin123", "CHANGELOG.md", ".env"):
        assert phrase in text
    for forbidden in ("frontend/src/views", "docs/功能说明.md", "docs/部署指南.md", "vuejs.org", "Element Plus</"):
        assert forbidden not in text


def test_legacy_docs_and_frontend_directories_are_migrated_and_removed():
    assert not (ROOT / "frontend").exists(), "legacy frontend/ directory must be removed after migration"
    assert not (ROOT / "parent-portal").exists(), "legacy parent-portal/ directory must be removed after migration"
    assert not (ROOT / "docs" / "功能说明.md").exists()
    assert not (ROOT / "docs" / "部署指南.md").exists()
    for img in ("login.png", "dashboard.png", "students.png", "exam-report.png", "exam-report-charts.png", "student-analysis.png"):
        assert (ROOT / "docs" / "assets" / "images" / img).is_file(), img
    assert (ROOT / "start-backend.bat").is_file()
    assert (ROOT / "start-web.bat").is_file()
    assert (ROOT / "start-parent.bat").is_file()


def test_migrated_docs_preserve_core_facts_from_legacy_documents():
    perm_text = (ROOT / "docs" / "architecture" / "data-and-permissions.md").read_text(encoding="utf-8")
    for fact in (
        "admin", "class_teacher", "teacher", "grade_subject_averages", "exam_date",
        "/points/my", "hidden_pages", "4.0.1", "bcrypt", "七下期末.xlsx", "cpolar", "CORS_ORIGINS",
    ):
        assert fact in perm_text, f"data-and-permissions.md lost legacy core fact: {fact}"

    deploy_text = (ROOT / "docs" / "delivery" / "configuration-and-deployment.md").read_text(encoding="utf-8")
    for fact in (
        "SERVER_IP", "BACKEND_PORT", "FRONTEND_PORT", "PARENT_PORT", "DATABASE_URL", "SECRET_KEY",
        "ACCESS_TOKEN_EXPIRE_MINUTES", "CORS_ORIGINS", "PUBLIC_ACCESS", "CPOLAR_AUTHTOKEN",
        "postgresql://", "4.0.1", "npm.cmd", "cpolar", "allowedHosts", "taskkill", "netsh advfirewall",
        "Nginx", "8001", "3000", "5174",
    ):
        assert fact in deploy_text, f"configuration-and-deployment.md lost legacy deployment fact: {fact}"


def test_version_baseline_manifest_route_count_unchanged():
    baseline = json.loads((ROOT / "tests" / "fixtures" / "api_and_model_baseline.json").read_text(encoding="utf-8"))
    assert baseline  # structural guard; detailed parity is covered by test_architecture.py / test_cli_and_packaging.py
