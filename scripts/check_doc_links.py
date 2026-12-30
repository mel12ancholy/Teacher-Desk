#!/usr/bin/env python3
"""Check documentation Markdown links, feature README sections and doc index coverage.

Usage:
    python scripts/check_doc_links.py [--root PATH] [--check-backticks]

Standard library only. Checks:
  - Relative Markdown links `[text](target)` and `![alt](src)` (URL-decoded, anchors/query stripped),
    ignoring http(s)/mailto/tel/anchors/root-relative site URLs, fenced code blocks and historical
    plan/spec snapshots under docs/architecture/{specs,plans}/.
  - 21 feature README files exist, each with 10 ordered fixed section keywords.
  - docs/README.md exists, has a location matrix section and mentions all 20 backend domains.
  - Optional (--check-backticks): backtick repo-relative path references exist (skips placeholders,
    globs, `.cache/`, `.superpowers/`, generated artifact dirs and non-path tokens).
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from urllib.parse import unquote

BACKEND_DOMAINS = [
    "auth", "users", "classes", "students", "subjects", "teachers", "semesters",
    "scores", "analytics", "dashboard", "attendance", "seating", "conduct",
    "points", "homework", "notifications", "parent", "settings", "logs", "page_access",
]

FEATURE_READMES = [
    "auth", "users", "classes", "students", "subjects", "teachers", "semesters",
    "scores", "analytics", "dashboard", "attendance", "seating", "conduct",
    "points", "homework", "notifications", "parent", "parent_portal",
    "settings", "logs", "page_access",
]

SECTION_KEYWORDS: list[tuple[str, ...]] = [
    ("职责", "边界"),
    ("入口", "角色"),
    ("代码地图",),
    ("API",),
    ("数据模型",),
    ("状态流",),
    ("跨模块",),
    ("测试",),
    ("修改",),
    ("已知边界",),
]

H2_RE = re.compile(r"^## (?!#).+$", re.M)
FENCE_RE = re.compile(r"^(```+|~~~+).*?$", re.M)
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\n]+)\)")

KNOWN_PATH_PREFIXES = (
    "app/", "apps/", "packages/", "scripts/", "tools/", "tests/", "docs/",
)
BACKTICK_SKIP_PREFIXES = (
    ".cache/", ".superpowers/", "node_modules/", "release-dist/", "app/static/",
    "apps/web/dist", "apps/parent/dist", "tools/cpolar/",
)


def strip_fenced_blocks_preserve_lines(text: str) -> str:
    """Blank out fenced code block lines while preserving line count."""
    out_lines: list[str] = []
    in_fence = False
    fence_marker = ""
    for line in text.splitlines(keepends=True):
        stripped = line.lstrip()
        if not in_fence:
            m = re.match(r"^(```+|~~~+)", stripped)
            if m:
                in_fence = True
                fence_marker = m.group(1)[0] * len(m.group(1))
                newline = "\n" if line.endswith("\n") else ""
                out_lines.append(newline)
            else:
                out_lines.append(line)
        else:
            if stripped.startswith(fence_marker):
                in_fence = False
            newline = "\n" if line.endswith("\n") else ""
            out_lines.append(newline)
    return "".join(out_lines)


def _parse_link_target(raw: str) -> str:
    s = raw.strip()
    if not s:
        return ""
    if s.startswith("<") and ">" in s:
        return s[1:s.index(">")]
    return s.split()[0]


def extract_relative_links(markdown_text: str) -> list[tuple[int, str]]:
    clean = strip_fenced_blocks_preserve_lines(markdown_text)
    results: list[tuple[int, str]] = []
    for m in LINK_RE.finditer(clean):
        target = _parse_link_target(m.group(1))
        if not target:
            continue
        low = target.lower()
        if (
            low.startswith(("http://", "https://", "mailto:", "tel:", "data:", "#", "/"))
            or "://" in low
        ):
            continue
        results.append((clean.count("\n", 0, m.start()) + 1, target))
    return results


def _looks_like_repo_path(token: str) -> bool:
    t = token.strip()
    if not t.startswith(KNOWN_PATH_PREFIXES):
        return False
    if t.startswith(BACKTICK_SKIP_PREFIXES):
        return False
    if any(ch in t for ch in (" ", "\t", "*", "{", "}", "<", ">", "$", "\\")):
        return False
    if "..." in t:
        return False
    # Strip optional line-number suffix such as :123 or :12-20
    t2 = re.sub(r":\d+(?:-\d+)?$", "", t)
    # Exclude file paths mentioned with trailing punctuation inside backticks
    t2 = t2.rstrip("，。；、,;")
    # Runtime-generated SQLite databases (.db) and local cpolar tool dir are gitignored
    # artifacts that do not exist on a clean checkout.
    if t2.endswith(".db") or t2 == "tools/cpolar":
        return False
    # Strip pure extension or trailing glob-like tokens
    return bool(t2) and not t2.endswith("/")


def extract_backtick_paths(markdown_text: str) -> list[tuple[int, str]]:
    clean = strip_fenced_blocks_preserve_lines(markdown_text)
    found: list[tuple[int, str]] = []
    for m in re.finditer(r"`([^`\n]+)`", clean):
        token = m.group(1).strip()
        if _looks_like_repo_path(token):
            token = re.sub(r":\d+(?:-\d+)?$", "", token).rstrip("，。；、,;")
            found.append((clean.count("\n", 0, m.start()) + 1, token))
    return found


def collect_checked_markdown_files(root: Path) -> list[Path]:
    files: list[Path] = []
    docs = root / "docs"
    if docs.is_dir():
        for p in sorted(docs.rglob("*.md")):
            rel = p.relative_to(root).as_posix()
            if rel.startswith("docs/architecture/specs/") or rel.startswith("docs/architecture/plans/"):
                continue
            files.append(p)
    readme = root / "README.md"
    if readme.is_file():
        files.append(readme)
    return files


def check_doc_links(
    root: Path | str,
    check_backticks: bool = False,
    require_index: bool = True,
) -> list[str]:
    root = Path(root).resolve()
    errors: list[str] = []

    for md in collect_checked_markdown_files(root):
        rel_md = md.relative_to(root).as_posix()
        text = md.read_text(encoding="utf-8")
        for lineno, target in extract_relative_links(text):
            path_part = unquote(target.split("#", 1)[0].split("?", 1)[0])
            if not path_part:
                continue
            target_path = (md.parent / path_part).resolve()
            if not target_path.exists():
                errors.append(f"{rel_md}:{lineno}: broken relative link -> {target}")

        if check_backticks:
            for lineno, token in extract_backtick_paths(text):
                target_path = (root / token).resolve()
                if not target_path.exists():
                    errors.append(f"{rel_md}:{lineno}: missing backtick repo path -> {token}")

    # Feature READMEs
    for domain in FEATURE_READMES:
        p = root / "docs" / "features" / domain / "README.md"
        if not p.is_file():
            errors.append(f"missing feature README: docs/features/{domain}/README.md")
            continue
        h2s = H2_RE.findall(strip_fenced_blocks_preserve_lines(p.read_text(encoding="utf-8")))
        if len(h2s) != 10:
            errors.append(f"docs/features/{domain}/README.md: expected 10 H2 headings, found {len(h2s)}")
            continue
        for idx, (heading, keywords) in enumerate(zip(h2s, SECTION_KEYWORDS), start=1):
            if not all(k in heading for k in keywords):
                errors.append(
                    f"docs/features/{domain}/README.md: H2 #{idx} `{heading}` missing keyword(s) {keywords}"
                )

    if require_index:
        index_path = root / "docs" / "README.md"
        if not index_path.is_file():
            errors.append("missing docs/README.md")
        else:
            index_text = index_path.read_text(encoding="utf-8")
            if "定位" not in index_text and "矩阵" not in index_text:
                errors.append("docs/README.md missing 定位矩阵 section")
            for d in BACKEND_DOMAINS:
                if not re.search(rf"(?<![A-Za-z0-9_]){re.escape(d)}(?![A-Za-z0-9_])", index_text):
                    errors.append(f"docs/README.md 定位矩阵 missing domain `{d}`")

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check docs Markdown links and feature README structure")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--check-backticks", action="store_true", help="also verify backtick repo paths")
    args = parser.parse_args(argv)

    errors = check_doc_links(args.root.resolve(), check_backticks=args.check_backticks)
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        print(f"Doc check FAILED ({len(errors)} error(s))", file=sys.stderr)
        return 1
    print("Doc link and README structure checks OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
