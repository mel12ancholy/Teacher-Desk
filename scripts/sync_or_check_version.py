#!/usr/bin/env python3
"""Verify monorepo package versions and CHANGELOG Keep-a-Changelog structure.

Usage:
    python scripts/sync_or_check_version.py --check [--tag v2.0.0] [--root PATH]

Only standard library is used. Never mutates files or runs git write commands.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10
    import tomli as tomllib  # type: ignore[no-redef]

SEMVER_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$")
HEADING_RE = re.compile(r"^## \[([^\]]+)\](?:\s*-\s*(\S+))?\s*$")
SUBSECTION_RE = re.compile(r"^###\s+(.+?)\s*$")
LINK_REF_RE = re.compile(r"^\[([^\]]+)\]:\s+\S+.*$")
REQUIRED_NONEMPTY_CATEGORIES = ("Added", "Changed", "Removed", "Security")


def _semver_key(version: str):
    m = SEMVER_RE.match(version)
    if not m:
        return None
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    pre = m.group(4)
    # A release (no prerelease) sorts higher than any prerelease of the same core;
    # mixed prerelease identifiers are typed so int and str are never compared.
    # Avoid comparing int and str tuples on mixed prerelease identifiers:
    norm_pre = () if pre is None else tuple((0, int(p)) if p.isdigit() else (1, p) for p in pre.split("."))
    return (major, minor, patch, (1 if pre is None else 0, norm_pre))


def _load_json(path: Path, errors: list[str]) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"missing manifest: {path.name} ({path})")
    except Exception as exc:
        errors.append(f"invalid JSON in {path}: {exc}")
    return {}


def collect_manifest_versions(root: Path) -> dict[str, object]:
    """Return {label: version} for pyproject, app.__version__ and all npm manifests."""
    found: dict[str, object] = {}
    errors: list[str] = []

    pyproject_path = root / "pyproject.toml"
    if pyproject_path.is_file():
        try:
            data = tomllib.loads(pyproject_path.read_text(encoding="utf-8"))
            found["pyproject.toml"] = data.get("project", {}).get("version")
        except Exception as exc:
            found["pyproject.toml"] = f"<unreadable: {exc}>"
    else:
        found["pyproject.toml"] = None

    init_path = root / "app" / "__init__.py"
    if init_path.is_file():
        m = re.search(r'__version__\s*=\s*["\']([^"\']+)["\']', init_path.read_text(encoding="utf-8"))
        found["app/__init__.py __version__"] = m.group(1) if m else None
    else:
        found["app/__init__.py __version__"] = None

    root_pkg_path = root / "package.json"
    if root_pkg_path.is_file():
        found["package.json"] = _load_json(root_pkg_path, errors).get("version")
    else:
        found["package.json"] = None

    for folder in ("apps", "packages"):
        base = root / folder
        if not base.is_dir():
            continue
        for manifest in sorted(base.glob("*/package.json")):
            rel = manifest.relative_to(root).as_posix()
            found[rel] = _load_json(manifest, errors).get("version")

    lock_path = root / "package-lock.json"
    if lock_path.is_file():
        lock = _load_json(lock_path, errors)
        found["package-lock.json"] = lock.get("version")
        root_entry = (lock.get("packages") or {}).get("")
        if isinstance(root_entry, dict):
            found["package-lock.json packages[\"\"].version"] = root_entry.get("version")

    for err in errors:
        found[f"<json-error:{len(found)}>"] = err
    return found


def check_changelog(text: str, expected_version: str) -> list[str]:
    errors: list[str] = []
    lines = text.splitlines()

    # Locate first link reference definition line (if any); after it only link refs / blanks allowed.
    first_link_idx = None
    for i, line in enumerate(lines):
        if line.strip().startswith("```"):
            continue
        if LINK_REF_RE.match(line.strip()):
            first_link_idx = i
            break

    content_lines = lines if first_link_idx is None else lines[:first_link_idx]
    tail_lines = [] if first_link_idx is None else lines[first_link_idx:]

    for off, line in enumerate(tail_lines):
        s = line.strip()
        if s and not LINK_REF_RE.match(s):
            errors.append(
                f"CHANGELOG content after link reference block at line {first_link_idx + 1 + off}: {s[:60]}"
            )

    # Parse sections from content_lines
    sections: list[tuple[str, str | None, list[str]]] = []
    preamble: list[str] = []
    for line in content_lines:
        m = HEADING_RE.match(line.strip())
        if m:
            sections.append((m.group(1), m.group(2), []))
        elif sections:
            sections[-1][2].append(line)
        else:
            preamble.append(line)

    if not sections:
        errors.append("CHANGELOG has no `## [...]` sections")
        return errors

    names = [s[0] for s in sections]
    if names[0] != "Unreleased":
        errors.append(f"first CHANGELOG section must be [Unreleased], got [{names[0]}]")

    # Unreleased must be empty (ignoring HTML comments and blank lines).
    unreleased_body = re.sub(r"<!--.*?-->", "", "\n".join(sections[0][2]), flags=re.S).strip()
    if names[0] == "Unreleased" and unreleased_body:
        errors.append("CHANGELOG [Unreleased] section must be empty")

    version_keys = []
    for name, date_str, body in sections[1:]:
        if _semver_key(name) is None:
            errors.append(f"invalid semver section heading [{name}]")
            continue
        if not date_str or not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            errors.append(f"released section [{name}] must have YYYY-MM-DD date")
        version_keys.append((name, _semver_key(name)))
        if name == expected_version:
            # Check required non-empty categories
            subsections: dict[str, str] = {}
            current = None
            for ln in body:
                sm = SUBSECTION_RE.match(ln.strip())
                if sm:
                    current = sm.group(1).strip()
                    subsections.setdefault(current, "")
                elif current is not None:
                    subsections[current] += "\n" + ln
            for cat in REQUIRED_NONEMPTY_CATEGORIES:
                cbody = subsections.get(cat, "")
                bullets = [ln for ln in cbody.splitlines() if re.match(r"^\s*[-*]\s+\S", ln)]
                if bullets:
                    break
            else:
                errors.append(
                    f"CHANGELOG [{name}] needs at least one non-empty bullet under one of {REQUIRED_NONEMPTY_CATEGORIES}"
                )

    for idx in range(len(version_keys) - 1):
        prev_name, prev_key = version_keys[idx]
        next_name, next_key = version_keys[idx + 1]
        if not prev_key > next_key:
            errors.append(f"CHANGELOG version order not strictly descending: [{prev_name}] before [{next_name}]")

    if expected_version not in names[1:]:
        errors.append(f"CHANGELOG missing section for current version [{expected_version}]")

    link_labels = {m.group(1) for ln in tail_lines if (m := LINK_REF_RE.match(ln.strip()))}
    if "Unreleased" not in link_labels:
        errors.append("CHANGELOG missing [Unreleased]: link reference in trailing link block")
    if expected_version not in link_labels:
        errors.append(f"CHANGELOG missing [{expected_version}]: link reference in trailing link block")

    return errors


def check_versions(root: Path, tag: str | None = None) -> list[str]:
    root = Path(root)
    errors: list[str] = []
    found = collect_manifest_versions(root)

    json_errors = [v for k, v in found.items() if k.startswith("<json-error:")]
    real_versions = {k: v for k, v in found.items() if not k.startswith("<json-error:")}
    errors.extend(str(e) for e in json_errors)

    pyproject_ver = real_versions.get("pyproject.toml")
    if not isinstance(pyproject_ver, str) or not SEMVER_RE.match(pyproject_ver):
        errors.append(f"invalid pyproject version: {pyproject_ver!r}")
        expected = pyproject_ver if isinstance(pyproject_ver, str) else ""
    else:
        expected = pyproject_ver

    for label, ver in real_versions.items():
        if ver != expected:
            errors.append(f"version mismatch: {label}={ver!r} != pyproject version {expected!r}")

    lock_path = root / "package-lock.json"
    if lock_path.is_file():
        try:
            lock = json.loads(lock_path.read_text(encoding="utf-8"))
            for key, entry in (lock.get("packages") or {}).items():
                if isinstance(entry, dict) and entry.get("link"):
                    continue
                v = entry.get("version") if isinstance(entry, dict) else None
                # Only workspace package entries carry name/version matching manifests
                if isinstance(entry, dict) and entry.get("name") in ("@teacher-desk/web", "@teacher-desk/parent", "@teacher-desk/shared", "@teacher-desk/ui", "@teacher-desk/i18n"):
                    if v != expected:
                        errors.append(f"package-lock entry {key} version {v!r} != {expected!r}")
        except Exception:
            pass

    changelog_path = root / "CHANGELOG.md"
    if not changelog_path.is_file():
        errors.append("CHANGELOG.md missing")
    elif expected:
        errors.extend(check_changelog(changelog_path.read_text(encoding="utf-8"), expected))

    effective_tag = tag
    if effective_tag is None and os.environ.get("GITHUB_REF_TYPE") == "tag":
        effective_tag = os.environ.get("GITHUB_REF_NAME")
    if effective_tag is not None and expected:
        if effective_tag != f"v{expected}":
            errors.append(f"tag {effective_tag!r} does not match expected tag 'v{expected}'")

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check monorepo versions and CHANGELOG consistency")
    parser.add_argument("--check", action="store_true", help="run checks (default)")
    parser.add_argument("--tag", default=None, help="expected release tag, e.g. v2.0.0")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args(argv)

    errors = check_versions(args.root.resolve(), tag=args.tag)
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        print(f"Version/CHANGELOG check FAILED ({len(errors)} error(s))", file=sys.stderr)
        return 1
    print("Version and CHANGELOG checks OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
