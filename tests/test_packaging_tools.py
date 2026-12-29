"""Unit tests for pure helpers in tools/build_release.py and tools/verify_package.py.

Uses unittest.TestCase so it can also be executed without pytest conftest side effects.
"""
from __future__ import annotations

import json
from pathlib import Path
import shutil
import tempfile
import unittest

from tools import build_release as br
from tools import verify_package as vp

ROOT = Path(__file__).resolve().parents[1]


class StagingPackageJsonTests(unittest.TestCase):
    def test_web_and_parent_manifests_have_no_workspace_or_dependencies(self):
        cases = {
            "web": ("@teacher-desk/web", "teacher-desk-web"),
            "parent": ("@teacher-desk/parent", "teacher-desk-parent"),
        }
        for key, (pkg_name, bin_name) in cases.items():
            with self.subTest(package=key):
                pkg = br.build_staging_package_json(key, "2.0.0")
                self.assertEqual(pkg["name"], pkg_name)
                self.assertEqual(pkg["version"], "2.0.0")
                self.assertEqual(pkg["type"], "module")
                self.assertEqual(pkg["bin"], {bin_name: "bin/serve.mjs"})
                self.assertEqual(pkg["files"], ["dist", "bin"])
                self.assertEqual(pkg["engines"]["node"], ">=20.19")
                for forbidden in ("dependencies", "devDependencies", "workspaces", "private"):
                    self.assertNotIn(forbidden, pkg)
                self.assertNotIn("workspace:", json.dumps(pkg))

    def test_unknown_package_key_rejected(self):
        with self.assertRaises(ValueError):
            br.build_staging_package_json("shared", "2.0.0")

    def test_real_app_bin_and_dist_contract_files_exist_in_source(self):
        for app in ("web", "parent"):
            self.assertTrue((ROOT / "apps" / app / "bin" / "serve.mjs").is_file())


class Sha256AndManifestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="pkg-unit-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def test_build_sha256sums_excludes_itself_and_roundtrips(self):
        entries = {
            "packages/a.whl": b"wheel-bytes",
            "README.md": b"readme",
            br.SHA256_FILENAME: b"SHOULD-NOT-BE-INCLUDED",
        }
        text = br.build_sha256sums_text(entries)
        lines = text.splitlines()
        self.assertEqual(len(lines), 2)
        for line in lines:
            self.assertRegex(line, r"^[0-9a-f]{64}  \S+$")
            self.assertNotIn(br.SHA256_FILENAME, line)
        parsed = vp.parse_sha256sums(text)
        self.assertEqual(set(parsed), {"packages/a.whl", "README.md"})

        (self.tmp / "packages").mkdir()
        (self.tmp / "packages" / "a.whl").write_bytes(b"wheel-bytes")
        (self.tmp / "README.md").write_bytes(b"readme")
        (self.tmp / br.SHA256_FILENAME).write_text(text, encoding="utf-8")
        self.assertEqual(vp.verify_sha256sums(self.tmp), 2)

    def test_verify_sha256sums_detects_tampered_bytes_and_self_reference(self):
        (self.tmp / "a.bin").write_bytes(b"original")
        digest = vp.sha256_file(self.tmp / "a.bin")
        (self.tmp / br.SHA256_FILENAME).write_text(f"{digest}  a.bin\n", encoding="utf-8")
        vp.verify_sha256sums(self.tmp)

        (self.tmp / "a.bin").write_bytes(b"tampered")
        with self.assertRaises(vp.VerificationError):
            vp.verify_sha256sums(self.tmp)

        (self.tmp / br.SHA256_FILENAME).write_text(
            f"{'0' * 64}  {br.SHA256_FILENAME}\n", encoding="utf-8"
        )
        with self.assertRaises(vp.VerificationError):
            vp.verify_sha256sums(self.tmp)

    def test_manifest_and_sums_coexist_consistently(self):
        entries = {
            "packages/a.whl": b"wheel",
            "packages/a-web.tgz": b"web",
            "packages/a-parent.tgz": b"parent",
            "verify.py": b"print('ok')",
        }
        manifest = br.build_manifest_dict("2.0.0", "abc123", "2026-12-29T00:00:00Z", entries)
        self.assertEqual(manifest["version"], "2.0.0")
        self.assertEqual(len(manifest["files"]), 4)
        for item in manifest["files"]:
            self.assertEqual(item["size"], len(entries[item["path"]]))

        for name, data in entries.items():
            p = self.tmp / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        manifest_bytes = (json.dumps(manifest) + "\n").encode("utf-8")
        (self.tmp / br.MANIFEST_FILENAME).write_bytes(manifest_bytes)
        (self.tmp / br.SHA256_FILENAME).write_text(
            br.build_sha256sums_text({**entries, br.MANIFEST_FILENAME: manifest_bytes}),
            encoding="utf-8",
        )
        vp.verify_sha256sums(self.tmp)
        vp.verify_manifest(self.tmp, expected_version="2.0.0")
        with self.assertRaises(vp.VerificationError):
            vp.verify_manifest(self.tmp, expected_version="9.9.9")


class ReportRedactionTests(unittest.TestCase):
    def test_report_never_contains_token_or_password(self):
        tmp = Path(tempfile.mkdtemp(prefix="report-unit-"))
        self.addCleanup(shutil.rmtree, tmp, True)
        args = type(
            "Args",
            (),
            {
                "report": str(tmp / "report.json"),
                "work_dir": str(tmp / "work"),
                "keep_work_dir": False,
            },
        )()
        v = vp.Verifier(args)
        token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake-payload.signature12345"
        password = "admin123"
        secret_key = "supersecretjwtkey0123456789abcdef0123456789abcdef"
        v.secrets.extend([token, password, secret_key])
        v.manifest = {"version": "2.0.0", "git_sha": "deadbeef"}
        v.checks.append({
            "name": "demo",
            "status": "failed",
            "duration_ms": 1.0,
            "detail": f"failed with token={token} password={password} Authorization: Bearer {token} key={secret_key}",
        })
        v.write_report(False)
        raw = (tmp / "report.json").read_text(encoding="utf-8")
        for secret in (token, password, secret_key):
            self.assertNotIn(secret, raw)
        data = json.loads(raw)
        self.assertFalse(data["success"])
        self.assertEqual(data["summary"]["failed"], 1)
        self.assertIn("***", data["checks"][0]["detail"])


class RelativePathResolutionTests(unittest.TestCase):
    def test_relative_zip_and_bundle_resolve_against_original_cwd_after_chdir(self):
        import os
        import zipfile

        tmp = Path(tempfile.mkdtemp(prefix="relpath-unit-")).resolve()
        self.addCleanup(shutil.rmtree, tmp, True)
        zip_path = tmp / "teacher-desk-2.0.0-acceptance.zip"
        with zipfile.ZipFile(zip_path, "w") as zf:
            zf.writestr("manifest.json", "{}")

        orig_cwd = Path.cwd()
        try:
            os.chdir(tmp)
            args = type(
                "Args",
                (),
                {
                    "report": "report.json",
                    "work_dir": str(tmp / "work"),
                    "keep_work_dir": False,
                    "zip": "teacher-desk-2.0.0-acceptance.zip",
                    "bundle_dir": None,
                },
            )()
            (tmp / "work").mkdir(parents=True, exist_ok=True)
            v = vp.Verifier(args)
            os.chdir(tmp / "work")
            resolved = v.resolve_source()
            self.assertTrue((resolved / "manifest.json").is_file())

            os.chdir(tmp)
            args.zip = None
            args.bundle_dir = "."
            v2 = vp.Verifier(args)
            os.chdir(tmp / "work")
            self.assertEqual(v2.resolve_source(), tmp)
        finally:
            os.chdir(orig_cwd)


class MainCleanupOrderTests(unittest.TestCase):
    def test_cwd_restored_before_cleanup_and_report_written(self):
        import os
        from unittest import mock

        tmp = Path(tempfile.mkdtemp(prefix="cwd-order-unit-")).resolve()
        self.addCleanup(shutil.rmtree, tmp, True)
        work_dir = tmp / "wd"
        report = tmp / "out" / "report.json"

        orig_cwd = Path.cwd()
        cwd_at_cleanup: list[Path] = []
        cwd_at_report: list[Path] = []
        orig_cleanup = vp.Verifier.cleanup
        orig_write_report = vp.Verifier.write_report

        def wrapped_cleanup(self, success):
            cwd_at_cleanup.append(Path.cwd())
            return orig_cleanup(self, success)

        def wrapped_report(self, success):
            cwd_at_report.append(Path.cwd())
            return orig_write_report(self, success)

        with (
            mock.patch.object(vp.Verifier, "run_check", return_value=False),
            mock.patch.object(vp.Verifier, "cleanup", wrapped_cleanup),
            mock.patch.object(vp.Verifier, "write_report", wrapped_report),
        ):
            try:
                code = vp.main(["--work-dir", str(work_dir), "--report", str(report)])
            finally:
                os.chdir(orig_cwd)

        self.assertEqual(code, 1)
        self.assertEqual(cwd_at_cleanup, [orig_cwd])
        self.assertEqual(cwd_at_report, [orig_cwd])
        self.assertTrue(report.is_file())
        data = json.loads(report.read_text(encoding="utf-8"))
        self.assertFalse(data["success"])


class ResolveSourceAutoLocateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="autolocate-unit-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def _make_verifier(self, cwd: Path) -> vp.Verifier:
        import os
        args = type(
            "Args",
            (),
            {
                "report": str(self.tmp / "out" / "report.json"),
                "work_dir": str(self.tmp / "work"),
                "keep_work_dir": False,
                "zip": None,
                "bundle_dir": None,
            },
        )()
        orig_cwd = Path.cwd()
        try:
            os.chdir(cwd)
            v = vp.Verifier(args)
        finally:
            os.chdir(orig_cwd)
        # Isolate auto-locate candidates from the real repository's script_dir / script_dir.parent.
        v.script_dir = self.tmp / "tools"
        return v

    @staticmethod
    def _write_flat_release_dist(rd: Path) -> None:
        (rd / "packages").mkdir(parents=True, exist_ok=True)
        (rd / "SHA256SUMS.txt").write_text(f"{'0' * 64}  manifest.json\n", encoding="utf-8")
        (rd / "manifest.json").write_text(
            json.dumps({"version": "2.0.0", "files": [{"path": "README-ACCEPTANCE.md", "sha256": "0" * 64, "size": 1}]}),
            encoding="utf-8",
        )
        (rd / "packages" / "teacher-desk-web-2.0.0.tgz").write_bytes(b"web")
        (rd / "packages" / "teacher-desk-parent-2.0.0.tgz").write_bytes(b"parent")

    @staticmethod
    def _write_bundle_dir(bundle: Path) -> None:
        (bundle / "packages").mkdir(parents=True, exist_ok=True)
        (bundle / "verify.py").write_text("print('ok')\n", encoding="utf-8")
        (bundle / "packages" / "teacher_desk-2.0.0-py3-none-any.whl").write_bytes(b"wheel")
        (bundle / "packages" / "teacher-desk-web-2.0.0.tgz").write_bytes(b"web")
        (bundle / "packages" / "teacher-desk-parent-2.0.0.tgz").write_bytes(b"parent")

    def test_flat_release_dist_ignored_and_unique_zip_selected(self):
        import zipfile

        rd = self.tmp / "release-dist"
        self._write_flat_release_dist(rd)
        self._write_bundle_dir(rd / "acceptance")
        zip_path = rd / "teacher-desk-2.0.0-acceptance.zip"
        with zipfile.ZipFile(zip_path, "w") as zf:
            zf.writestr("manifest.json", '{"version": "2.0.0", "marker": "from-zip"}')

        v = self._make_verifier(self.tmp)
        resolved = v.resolve_source()
        self.assertNotEqual(resolved, rd)
        data = json.loads((resolved / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(data.get("marker"), "from-zip")

    def test_zero_zips_falls_back_to_real_bundle_dir_only(self):
        rd = self.tmp / "release-dist"
        self._write_flat_release_dist(rd)
        bundle = rd / "acceptance"
        self._write_bundle_dir(bundle)

        v = self._make_verifier(self.tmp)
        self.assertEqual(v.resolve_source(), bundle)

    def test_multiple_zips_raise_ambiguity_error(self):
        import zipfile

        rd = self.tmp / "release-dist"
        rd.mkdir(parents=True)
        for zp in (
            rd / "teacher-desk-2.0.0-acceptance.zip",
            self.tmp / "teacher-desk-9.9.9-acceptance.zip",
        ):
            with zipfile.ZipFile(zp, "w") as zf:
                zf.writestr("manifest.json", "{}")

        v = self._make_verifier(self.tmp)
        with self.assertRaises(vp.VerificationError) as ctx:
            v.resolve_source()
        self.assertIn("--zip", str(ctx.exception))

    def test_only_flat_release_dist_without_zip_raises(self):
        rd = self.tmp / "release-dist"
        self._write_flat_release_dist(rd)

        v = self._make_verifier(self.tmp)
        with self.assertRaises(vp.VerificationError):
            v.resolve_source()


class ReadmeGenerationTests(unittest.TestCase):
    def test_acceptance_readme_uses_version_param_and_consistent_npm_paths(self):
        text = br.build_acceptance_readme("3.2.1")
        self.assertIn("Teacher Desk 3.2.1 Acceptance Bundle", text)
        self.assertIn("teacher-desk-3.2.1-acceptance.zip", text)
        self.assertIn("teacher_desk-3.2.1-py3-none-any.whl", text)
        self.assertIn("packages/teacher-desk-web-3.2.1.tgz", text)
        self.assertNotIn("2.0.0", text)
        lines = text.splitlines()
        gi = next(i for i, ln in enumerate(lines) if ln.startswith("npm install -g "))
        li = next(i for i, ln in enumerate(lines) if ln.startswith("npm install packages/"))
        global_cmds = [ln for ln in lines[gi:li] if ln.strip() and not ln.strip().startswith("#")]
        self.assertEqual(len(global_cmds), 2)
        self.assertTrue(all("node_modules/" not in ln for ln in global_cmds))

    def test_staging_readme_has_no_alias_install_and_matching_node_modules_path(self):
        for key, pkg_name in (("web", "@teacher-desk/web"), ("parent", "@teacher-desk/parent")):
            text = br.build_staging_readme(key, "3.2.1")
            self.assertNotIn("@file:", text)
            self.assertIn(f"npm install ./teacher-desk-{key}-3.2.1.tgz", text)
            self.assertIn(f"node_modules/{pkg_name}/bin/serve.mjs", text)


class ReportRedactionTestsExtra(unittest.TestCase):
    def test_failure_logs_copy_is_redacted(self):
        tmp = Path(tempfile.mkdtemp(prefix="log-redact-unit-")).resolve()
        self.addCleanup(shutil.rmtree, tmp, True)
        work_dir = tmp / "wd"
        logs_dir = work_dir / "logs"
        logs_dir.mkdir(parents=True)
        token = "eyJhbGciOiJIUzI1NiJ9.fake.signature_987654321"
        secret_key = "jwtsecretkey0123456789abcdef0123456789abcdef"
        (logs_dir / "backend-server.log").write_text(
            f"boot failed: Bearer {token} password=admin123 SECRET_KEY={secret_key}\n",
            encoding="utf-8",
        )
        args = type(
            "Args",
            (),
            {
                "report": str(tmp / "out" / "report.json"),
                "work_dir": str(work_dir),
                "keep_work_dir": False,
            },
        )()
        v = vp.Verifier(args)
        v.secrets.extend([token, secret_key])
        v.cleanup(False)
        copied = tmp / "out" / "acceptance-failure-logs" / "backend-server.log"
        self.assertTrue(copied.is_file())
        content = copied.read_text(encoding="utf-8")
        self.assertNotIn(token, content)
        self.assertNotIn("admin123", content)
        self.assertNotIn(secret_key, content)
        self.assertIn("***", content)


if __name__ == "__main__":
    unittest.main()
