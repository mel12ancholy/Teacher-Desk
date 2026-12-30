"""Structural tests for GitHub Actions workflows (Windows-friendly, no bash needed)."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github" / "workflows"


class GitHubActionsLoader(yaml.SafeLoader):
    """YAML 1.2-ish loader: `on` stays a key string, true/false become real booleans."""


GitHubActionsLoader.yaml_implicit_resolvers = {
    ch: [(tag, rx) for tag, rx in resolvers if tag != "tag:yaml.org,2002:bool"]
    for ch, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
}
GitHubActionsLoader.add_implicit_resolver(
    "tag:yaml.org,2002:bool",
    re.compile(r"^(?:true|True|TRUE|false|False|FALSE)$"),
    list("tTfF"),
)


def load_workflow(name: str) -> tuple[str, dict]:
    text = (WORKFLOWS / name).read_text(encoding="utf-8")
    return text, yaml.load(text, Loader=GitHubActionsLoader)


class WorkflowTests(unittest.TestCase):
    def test_ci_triggers_permissions_jobs_and_artifacts(self):
        text, wf = load_workflow("ci.yml")
        self.assertEqual(wf["name"], "CI")
        self.assertIn("push", wf["on"])
        self.assertEqual(wf["on"]["push"]["branches"], ["main"])
        self.assertIn("pull_request", wf["on"])
        self.assertIn("workflow_dispatch", wf["on"])
        self.assertEqual(wf["permissions"], {"contents": "read"})
        self.assertIn("concurrency", wf)
        # GitHub Actions schema requires a real boolean here; quoted 'true' fails workflow validation.
        self.assertIs(wf["concurrency"]["cancel-in-progress"], True)
        self.assertEqual(wf["env"]["PYTHONUTF8"], "1")

        jobs = wf["jobs"]
        self.assertEqual(set(jobs), {"backend", "frontend", "package"})
        self.assertEqual(jobs["package"]["needs"], ["backend", "frontend"])

        for job_name, job in jobs.items():
            for step in job["steps"]:
                uses = step.get("uses", "")
                self.assertFalse(uses.startswith("actions/upload-artifact") and "if" not in step, f"{job_name} upload must declare if")
                self.assertNotIn("secrets.", json_without_none(step), "CI should not rely on secrets")

        ci_uploads = [
            s for j in jobs.values() for s in j["steps"]
            if s.get("uses", "").startswith("actions/upload-artifact")
        ]
        self.assertTrue(all("always()" in s.get("if", "") or j_success_guard(s) for s in ci_uploads))

        all_run = "\n".join(s.get("run", "") for j in jobs.values() for s in j["steps"])
        for expected in (
            "pytest tests",
            "npm run check:versions",
            "npm run check:docs",
            "npm run i18n:check",
            "npm run typecheck",
            "npm run test:coverage",
            "npm run build",
            "python tools/build_release.py",
            "tools/verify_package.py",
        ):
            self.assertIn(expected, all_run)
        self.assertIn("tools/verify_package.py --report release-dist/acceptance-report.json", all_run)
        self.assertNotIn("teacher-desk-2.0.0-acceptance.zip", text)
        self.assertIn("junit-frontend.xml", text)
        self.assertIn("coverage-backend.xml", text)

    def test_release_triggers_minimal_permissions_and_idempotent_publish(self):
        text, wf = load_workflow("release.yml")
        self.assertIn("tags", wf["on"]["push"])
        self.assertEqual(wf["on"]["push"]["tags"], ["v*"])
        self.assertIs(wf["on"]["workflow_dispatch"]["inputs"]["tag"]["required"], True)
        self.assertEqual(wf["permissions"], {"contents": "read"})

        jobs = wf["jobs"]
        self.assertEqual(set(jobs), {"build", "portable", "publish"})
        self.assertEqual(jobs["build"]["runs-on"], "ubuntu-latest")
        self.assertEqual(jobs["build"]["permissions"], {"contents": "read"})
        self.assertEqual(jobs["portable"]["runs-on"], "windows-latest")
        self.assertEqual(jobs["portable"]["needs"], "build")
        self.assertEqual(jobs["portable"]["permissions"], {"contents": "read"})
        self.assertEqual(jobs["publish"]["needs"], ["build", "portable"])
        self.assertEqual(jobs["publish"]["permissions"], {"contents": "write"})

        # contents: write must appear ONLY in publish job, not at top-level or build job.
        write_blocks = [k for k, j in jobs.items() if (j.get("permissions") or {}).get("contents") == "write"]
        self.assertEqual(write_blocks, ["publish"])

        build_run = "\n".join(s.get("run", "") for s in jobs["build"]["steps"])
        self.assertIn("sync_or_check_version.py --check --tag", build_run)
        self.assertIn("tools/build_release.py", build_run)
        self.assertIn("tools/verify_package.py", build_run)
        self.assertIn("release-dist/upload", build_run)
        # Linux build job keeps internal wheel/tgz acceptance untouched (CI artifact handoff only).
        self.assertIn("python tools/build_release.py", build_run)

        portable_steps = jobs["portable"]["steps"]
        portable_run = "\n".join(s.get("run", "") for s in portable_steps)
        self.assertTrue(
            any(s.get("with", {}).get("python-version") == "3.11" for s in portable_steps),
            "portable runtime build must pin Python 3.11",
        )
        self.assertIn("tools/build_portable.py", portable_run)
        self.assertIn("tools/verify_portable.py", portable_run)
        self.assertIn("release-portable", json_without_none(portable_steps))

        pub_steps = jobs["publish"]["steps"]
        pub_run = "\n".join(s.get("run", "") for s in pub_steps)
        downloads = [
            (s.get("with", {}).get("name"), s.get("with", {}).get("path"))
            for s in pub_steps if s.get("uses", "").startswith("actions/download-artifact")
        ]
        self.assertIn(("release-assets", "internal-assets"), downloads)
        self.assertIn(("release-portable", "upload"), downloads)

        self.assertIn("sha256sum -c SHA256SUMS.txt", pub_run)
        self.assertIn("build_sha256sums_text", pub_run)
        self.assertIn("internal-assets/acceptance-report.json", pub_run)
        self.assertNotIn("internal-assets/*", pub_run)
        self.assertIn("gh release view", pub_run)
        self.assertIn("gh release create", pub_run)
        self.assertIn("--notes-file", pub_run)
        self.assertNotIn("--generate-notes", pub_run)
        self.assertIn("gh release delete-asset", pub_run)
        self.assertIn("--clobber", pub_run)
        # Public GitHub Release must never receive wheel/tgz/internal acceptance zip uploads.
        self.assertNotIn("*.whl", pub_run)
        self.assertNotIn("*.tgz", pub_run)
        for s in pub_steps:
            if "gh release" in s.get("run", ""):
                self.assertIn("GH_TOKEN", s.get("env", {}))

        # No PyPI / npm registry secrets referenced anywhere
        self.assertNotIn("secrets.", text)

    def test_release_publish_inline_python_scripts_execute(self):
        """Execute publish's embedded Python heredocs verbatim in a temp workspace."""
        _, wf = load_workflow("release.yml")
        pub_steps = wf["jobs"]["publish"]["steps"]
        snippets: list[tuple[str, str, dict]] = []
        for step in pub_steps:
            run = step.get("run", "")
            if "python - <<'PY'" not in run:
                continue
            match = re.search(r"python - <<'PY'\n(.*?)\nPY(?:\n|$)", run, re.S)
            self.assertIsNotNone(match, f"Unclosed heredoc in step {step.get('name')}")
            code = match.group(1)
            compile(code, f"<{step['name']}>", "exec")
            snippets.append((step["name"], code, step.get("env", {})))

        self.assertEqual(len(snippets), 2, [name for name, _, _ in snippets])
        stage_step = next(s for s in pub_steps if s.get("name", "").startswith("Stage public release assets"))
        cp_cmd = "cp internal-assets/acceptance-report.json upload/acceptance-report.json"
        self.assertIn(cp_cmd, stage_step["run"])
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp = Path(tmp_str)
            internal = tmp / "internal-assets"
            upload = tmp / "upload"
            internal.mkdir()
            upload.mkdir()
            report_bytes = b'{"success": true, "version": "2.0.1"}'
            (internal / "acceptance-report.json").write_bytes(report_bytes)
            # Simulate leftover internal files in handoff that must NOT leak to public upload/.
            (internal / "teacher-desk-2.0.1-py3-none-any.whl").write_bytes(b"internal wheel")
            zip_name = "teacher-desk-2.0.1-win-x64-portable.zip"
            zip_bytes = b"verified portable zip payload"
            (upload / zip_name).write_bytes(zip_bytes)

            env = dict(os.environ)
            env["PYTHONPATH"] = str(ROOT) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
            env["PYTHONDONTWRITEBYTECODE"] = "1"
            env["RELEASE_TAG"] = "v2.0.1"
            env["REPO_URL"] = "https://github.com/mel12ancholy/Teacher-Desk"

            def run_snippet(idx: int) -> None:
                if idx == 0:
                    # Mirror the step's bash prefix `cp internal-assets/acceptance-report.json upload/acceptance-report.json`.
                    (upload / "acceptance-report.json").write_bytes((internal / "acceptance-report.json").read_bytes())
                name, code, _ = snippets[idx]
                proc = subprocess.run(
                    [sys.executable, "-B", "-c", code],
                    cwd=tmp,
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=60,
                )
                self.assertEqual(proc.returncode, 0, f"{name} failed:\n{proc.stdout}\n{proc.stderr}")

            # Run staging twice to prove idempotency (existing SHA256SUMS.txt excluded from entries).
            run_snippet(0)
            run_snippet(0)
            run_snippet(1)

            expected_files = sorted(["SHA256SUMS.txt", "acceptance-report.json", zip_name])
            self.assertEqual(sorted(p.name for p in upload.iterdir()), expected_files)
            manifest_bytes = (upload / "SHA256SUMS.txt").read_bytes()
            self.assertNotIn(b"\r", manifest_bytes)
            expected_hashes = {
                "acceptance-report.json": hashlib.sha256(report_bytes).hexdigest(),
                zip_name: hashlib.sha256(zip_bytes).hexdigest(),
            }
            expected_text = "".join(f"{expected_hashes[n]}  {n}\n" for n in sorted(expected_hashes))
            self.assertEqual(manifest_bytes.decode("utf-8"), expected_text)

            notes_path = tmp / "release-notes.md"
            self.assertTrue(notes_path.is_file(), "release-notes.md must be written outside upload/")
            notes = notes_path.read_text(encoding="utf-8")
            for token in ("Windows 绿色免安装版", zip_name, "Start Teacher Desk.bat", "blob/v2.0.1/CHANGELOG.md"):
                self.assertIn(token, notes)


def j_success_guard(step: dict) -> bool:
    return "success()" in step.get("if", "")


def json_without_none(obj) -> str:
    import json
    return json.dumps(obj)


if __name__ == "__main__":
    unittest.main()
