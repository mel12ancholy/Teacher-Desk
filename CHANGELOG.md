# Changelog

All notable changes to Teacher Desk are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.1] - 2026-12-30

### Added

- Added a self-contained Windows x64 green portable zip built by `tools/build_portable.py`: bundles an isolated Python 3.11 runtime, runtime dependencies, embedded teacher/parent SPAs and Alembic migrations under `TeacherDesk/`, starts via a pure-ASCII `Start Teacher Desk.bat` one-click launcher (compatible with both Chinese and non-Chinese Windows code pages), and stores SQLite `data/ddclass.db` plus generated `data/.env` inside the package folder on first launch.
- Added `tools/verify_portable.py` black-box verifier for the portable zip: runs in a stripped PATH without Python/Node.js, boots the real `.bat`, checks dual SPA HTML and hashed assets, login/RBAC, SQLite data files and restart persistence with redacted JSON reporting.

### Changed

- Refocused public GitHub Release assets on ordinary Windows users: `release.yml` keeps the Linux `build` job (tests, wheel/tgz packaging and black-box acceptance) as an internal gate, adds a `windows-latest` `portable` job that builds and verifies the portable zip only after `build` passes, and publishes only `teacher-desk-<version>-win-x64-portable.zip`, public `SHA256SUMS.txt` and `acceptance-report.json`.
- Release publishing now uses curated Chinese quick-start notes on initial release creation (`--notes-file`), deletes stale non-allowlisted assets (such as previously published `.whl`/`.tgz`/internal acceptance zip/`manifest.json`) so reruns converge to the public allowlist, and keeps `publish` limited to `contents: write` only for itself.
- Added README download badges and a first-choice portable zip quick-start section for non-technical users.

### Security

- Excluded stdlib `ensurepip` bundled wheels and `venv` nested launcher executables from the portable runtime so no `.whl` archives ship inside the portable zip; kept `.env` and SQLite databases generated only at runtime under `TeacherDesk/data/` and excluded all local secrets from release artifacts.

## [2.0.0] - 2026-12-29

### Added

- Rebuilt both frontends with React 19, TypeScript, Vite 6, Tailwind CSS v4 and workspace packages `@teacher-desk/shared`, `@teacher-desk/ui`, and `@teacher-desk/i18n`.
- Added internationalization with Simplified Chinese (`zh-CN`), English (`en-US`), and `en-XA` pseudolocale QA support, URL `?lang=` selection, ICU message formatting, and AST-based hardcoded-Chinese checks.
- Added single-command teacher web + parent portal + API development via `npm run dev` (`scripts/dev.py`) with clean process-tree teardown.
- Added zero-config wheel startup (`teacher-desk`) that generates `.env` and a strong random `SECRET_KEY`, runs embedded Alembic migrations, seeds defaults idempotently, and serves both SPAs plus `/api` from one port (default `8001`), with the parent portal at `/parent/`.
- Added standalone frontend static packages (`teacher-desk-web` and `teacher-desk-parent`) with a built-in zero-dependency Node static server, SPA fallback, and `/api` + `/health` reverse proxy via `API_TARGET`.
- Added release tooling (`tools/build_release.py`, `tools/verify_package.py`), version/doc link gates (`scripts/sync_or_check_version.py`, `scripts/check_doc_links.py`), GitHub Actions CI and tag/manual Release workflows, and black-box acceptance bundles with SHA-256 manifests.

### Changed

- Converted the repository to an npm/Python monorepo layout: frontends now live in `apps/web` and `apps/parent` and shared libraries in `packages/*`; backend domains live in `app/modules/<domain>` with shared infrastructure in `app/core`.
- Replaced all Vue / Element Plus views with React + Tailwind implementations and moved ECharts rendering to a shared managed `EChart` component.
- **Deployer action required:** replace legacy `cd frontend` / `cd parent-portal` npm commands with root npm workspace commands (`npm ci`, `npm run dev`, `npm run build`); production static build directories are now `apps/web/dist` and `apps/parent/dist` (embedded wheel assets live in `app/static/web` and `app/static/parent`).
- **Deployer action required:** in single-port wheel mode the parent portal URL is now `http://<host>:<port>/parent/` (previously served separately on its own dev port).
- **Environment requirements:** Node.js `22` (>=20.19) and Python `3.10+` are required for development and package builds.
- **Upgrade compatibility:** database tables and schema migrations are unchanged from V6, so upgrading does not require schema alterations — still back up your database first; existing `/api/*` paths, HTTP status codes, and response fields are unchanged; privacy files (`.env`, local SQLite `*.db`, `七下期末.xlsx`) are never included in release packages.

### Removed

- Removed legacy Vue 3 / Pinia / Element Plus frontends (`frontend/` and `parent-portal/`), their standalone build scripts, and Vue-specific Vite plugins and dependencies.

### Security

- Enforced settings persistence and role/class scope checks consistently across backend domains and React route guards; non-admin notification create/update operations are constrained to the author's own class on both frontend and backend.
- Hardened password/login and parent rate-limit handling, default-secret startup guard, and `.env` privacy boundaries; release artifacts exclude local secrets, databases, spreadsheets, and internal tunnel binaries.

[Unreleased]: https://github.com/mel12ancholy/Teacher-Desk/compare/v2.0.1...HEAD
[2.0.1]: https://github.com/mel12ancholy/Teacher-Desk/releases/tag/v2.0.1
[2.0.0]: https://github.com/mel12ancholy/Teacher-Desk/releases/tag/v2.0.0
