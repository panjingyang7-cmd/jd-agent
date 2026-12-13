"""Deployment regressions use disposable directories, never the real installed extension."""
from pathlib import Path
import importlib.util
import hashlib
import json
import shutil
import tempfile
import os
import subprocess
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

SPEC = importlib.util.spec_from_file_location('workflow', Path(__file__).resolve().parents[1] / 'scripts/workflow.py')
workflow = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(workflow)


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        test_parent = Path(__file__).resolve().parents[1] / 'build/workflow-tests'
        test_parent.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=test_parent)
        if not Path(self.temp.name).resolve().is_relative_to(test_parent.resolve()):
            raise ValueError('Temporary test directory escaped build/workflow-tests')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name).resolve()
        self.root = self.base / 'source'
        self.target = self.base / 'installed'
        self.root.mkdir()
        self.target.mkdir()
        workflow.write_json(self.root / 'extension/manifest.json', {'name': 'JD Agent test', 'version': '1.3.2'})
        workflow.write_json(self.root / 'package.json', {'version': '1.3.2'})
        (self.root / 'extension/panel.html').write_text('JD 打招呼助手 v1.3.2 · test', encoding='utf-8')
        (self.root / 'README.md').write_text('extension-1.3.2.zip', encoding='utf-8')
        (self.root / 'CHANGELOG.md').write_text('# 更新\n\n## 1.3.2\n\n- test\n', encoding='utf-8')
        workflow.write_json(self.root / 'jd-agent/package.json', {'version': '1.3.2', 'files': ['matching.js', 'engineering.js', 'identity.js', 'jd.js']})
        (self.root / 'extension/src/core').mkdir(parents=True)
        for name in ['matching.js', 'engineering.js', 'identity.js', 'jd.js']:
            for folder in ['extension/src/core', 'jd-agent']:
                (self.root / folder / name).write_text('// fixture', encoding='utf-8')
        workflow.write_json(self.target / 'manifest.json', {'name': 'JD Agent test', 'version': '1.0.0'})
        (self.target / 'panel.html').write_text('old panel', encoding='utf-8')
        (self.target / 'private-note.txt').write_text('preserve local unrelated file', encoding='utf-8')
        workflow.write_json(self.root / workflow.CONFIG, {'installedExtensionDir': str(self.target)})
        self.git = patch.object(workflow.subprocess, 'check_output', return_value=b'')
        self.git.start()
        self.addCleanup(self.git.stop)

    def prepare_receipt(self):
        workflow.write_json(self.root / workflow.PREPARED, {'files': workflow.source_files(self.root)})

    def test_validation_rejects_footer_tag_and_shared_module_drift(self):
        self.assertEqual(workflow.validate(self.root, 'v1.3.2'), '1.3.2')
        with self.assertRaisesRegex(ValueError, 'tag'):
            workflow.validate(self.root, 'v1.3.3')
        (self.root / 'extension/panel.html').write_text('v1.0.0', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'footer'):
            workflow.validate(self.root)

    def test_private_files_cannot_be_tracked_for_release(self):
        with patch.object(workflow.subprocess, 'check_output', return_value=b'jd-agent/resume.md\0'):
            with self.assertRaisesRegex(ValueError, 'Private'):
                workflow.validate(self.root)

    def test_version_updates_manifest_footer_changelog_and_optional_dsh(self):
        workflow.change_version(self.root, '1.3.3', 'Fix fixture identity', dsh=True)
        self.assertEqual(workflow.validate(self.root, 'v1.3.3'), '1.3.3')
        self.assertEqual(workflow.read_json(self.root / 'jd-agent/package.json')['version'], '1.3.3')
        self.assertIn('extension-1.3.3.zip', (self.root / 'README.md').read_text(encoding='utf-8'))
        with self.assertRaisesRegex(ValueError, 'higher version'):
            workflow.change_version(self.root, '1.3.2', 'cannot reuse')

    def test_sync_requires_current_checks_before_writing(self):
        with self.assertRaisesRegex(ValueError, 'verify'):
            workflow.sync_extension(self.root)
        self.prepare_receipt()
        (self.root / 'extension/panel.html').write_text('JD 打招呼助手 v1.3.2 · changed after test', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'verify'):
            workflow.sync_extension(self.root)
        self.assertEqual((self.target / 'panel.html').read_text(), 'old panel')

    def test_sync_backs_up_verifies_and_preserves_unrelated_local_files(self):
        self.prepare_receipt()
        receipt = workflow.sync_extension(self.root)
        self.assertEqual(workflow.differences(self.root, self.target), [])
        self.assertEqual((Path(receipt['backup']) / 'panel.html').read_text(), 'old panel')
        self.assertEqual((self.target / 'private-note.txt').read_text(), 'preserve local unrelated file')
        self.assertIn('not verified', receipt['browserLoadedVersion'])
        self.assertEqual(workflow.sync_extension(self.root)['changedFiles'], 0)

    def test_wrong_extension_and_source_directory_are_not_deployment_targets(self):
        workflow.write_json(self.target / 'manifest.json', {'name': 'another app', 'version': '1.0.0'})
        with self.assertRaisesRegex(ValueError, 'same extension'):
            workflow.target_directory(self.root)
        workflow.write_json(self.root / workflow.CONFIG, {'installedExtensionDir': str(self.root / 'extension')})
        with self.assertRaisesRegex(ValueError, 'outside'):
            workflow.target_directory(self.root)

    def test_destination_link_cannot_write_outside_installed_directory(self):
        outside = self.base / 'outside'
        outside.mkdir()
        try:
            (self.target / 'src').symlink_to(outside, target_is_directory=True)
        except OSError:
            self.skipTest('Directory symlinks are unavailable for this Windows account')
        self.prepare_receipt()
        with self.assertRaisesRegex(ValueError, 'escapes'):
            workflow.sync_extension(self.root)
        self.assertEqual(list(outside.iterdir()), [])

    def test_partial_copy_failure_restores_previous_files(self):
        self.prepare_receipt()
        original = shutil.copy2
        writes = 0
        def fail_second(source, destination, *args, **kwargs):
            nonlocal writes
            if Path(source).is_relative_to(self.root / 'extension'):
                writes += 1
                if writes == 2:
                    raise OSError('injected copy failure')
            return original(source, destination, *args, **kwargs)
        with patch.object(workflow.shutil, 'copy2', side_effect=fail_second):
            with self.assertRaisesRegex(OSError, 'injected'):
                workflow.sync_extension(self.root)
        self.assertEqual(workflow.read_json(self.target / 'manifest.json')['version'], '1.0.0')
        self.assertEqual((self.target / 'panel.html').read_text(), 'old panel')
        self.assertFalse((self.root / 'build/installed-extension.json').exists())

    def prepare_packaging_script(self):
        (self.root / 'scripts').mkdir()
        scripts = Path(__file__).resolve().parents[1] / 'scripts'
        for name in ['pack-extension.py', 'workflow.py']:
            shutil.copy2(scripts / name, self.root / 'scripts' / name)
        (self.root / 'LICENSE').write_text('fixture license', encoding='utf-8')
        return self.root / 'scripts/pack-extension.py'

    def test_zip_is_reproducible_when_only_file_timestamps_change(self):
        script = self.prepare_packaging_script()
        subprocess.run([sys.executable, str(script)], check=True, capture_output=True)
        archive = self.root / 'dist/jd-agent-extension-1.3.2.zip'
        first = archive.read_bytes()
        os.utime(self.root / 'extension/panel.html', (1700000000, 1700000000))
        subprocess.run([sys.executable, str(script)], check=True, capture_output=True)
        self.assertEqual(archive.read_bytes(), first)

    def test_untracked_private_extension_file_blocks_packaging_before_any_output(self):
        script = self.prepare_packaging_script()
        for name in ['.env.local', '.key', '.pem', 'RESUME.MD', 'src/fixture.PEM']:
            with self.subTest(name=name):
                self.prepare_receipt()
                private_file = self.root / 'extension' / name
                private_file.write_text('FICTIONAL_VALUE=placeholder', encoding='utf-8')
                result = subprocess.run([sys.executable, str(script), '--sync-local'], capture_output=True, text=True, encoding='utf-8')
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('private', result.stderr.lower())
                self.assertFalse((self.root / 'dist').exists())
                with (patch.object(workflow, 'ROOT', self.root),
                      patch.object(sys, 'argv', ['workflow.py', 'prepare']),
                      patch.object(workflow.subprocess, 'run') as run):
                    with self.assertRaisesRegex(ValueError, 'Private/generated path'):
                        workflow.main()
                run.assert_not_called()
                self.assertFalse((self.root / workflow.PREPARED).exists())
                private_file.unlink()

    def prepare_bge_staging(self):
        self.prepare_packaging_script()
        stage = self.root / 'scripts/stage-bge-extension.mjs'
        shutil.copy2(Path(__file__).resolve().parents[1] / 'scripts' / stage.name, stage)
        (stage.parent / 'bge-assets.mjs').write_text('''
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
export const modelFiles = { 'model.onnx': 'fixture' }
export const runtimeFiles = {}
export const checkBgeAssets = model => writeFile(join(model, 'checked'), 'fixture')
''', encoding='utf-8')
        model = self.root / 'model'
        model.mkdir()
        (model / 'model.onnx').write_text('fictional model asset', encoding='utf-8')
        modules = self.root / 'modules'
        (modules / '@huggingface/tokenizers').mkdir(parents=True)
        (modules / '@huggingface/tokenizers/LICENSE').write_text('fixture license', encoding='utf-8')
        args = ['node', str(stage), str(model), str(modules)]
        return args, model

    def test_bge_staging_uses_the_standard_source_preflight(self):
        args, model = self.prepare_bge_staging()
        private_file = self.root / 'extension/.env.local'
        private_file.write_text('FICTIONAL_VALUE=placeholder', encoding='utf-8')

        blocked = subprocess.run(args, capture_output=True, text=True, encoding='utf-8')

        self.assertNotEqual(blocked.returncode, 0)
        self.assertIn('Private/generated path', blocked.stderr)
        self.assertFalse((model / 'checked').exists())
        self.assertEqual(list((self.root / 'build').glob('bge-extension-*')), [])
        private_file.unlink()
        (self.root / 'extension/src/new.js').write_text('// untracked fixture', encoding='utf-8')

        result = subprocess.run(args, check=True, capture_output=True, text=True, encoding='utf-8')

        unpacked = Path(result.stdout.strip())
        self.assertEqual((unpacked / 'src/new.js').read_text(encoding='utf-8'), '// untracked fixture')
        self.assertEqual((unpacked / 'technical-model/model.onnx').read_text(encoding='utf-8'), 'fictional model asset')
        self.assertFalse((unpacked / 'technical-model/model.onnx').samefile(model / 'model.onnx'))

    def test_bge_panel_check_reuses_local_assets_and_cleans_its_temporary_directory(self):
        args, model = self.prepare_bge_staging()
        (self.root / 'scripts/check-panel-ui.mjs').write_text('''
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
assert.equal(process.env.JD_TEST_MATCH_MODEL, '1')
const stagedModel = join(process.env.JD_DEMO_EXTENSION_ROOT, 'technical-model/model.onnx')
assert.deepEqual(await readFile(stagedModel), await readFile(process.env.FIXTURE_MODEL))
if (process.env.FIXTURE_LINKS !== 'unknown') {
  const source = await stat(process.env.FIXTURE_MODEL)
  const staged = await stat(stagedModel)
  assert.equal(staged.dev === source.dev && staged.ino === source.ino, process.env.FIXTURE_LINKS === '1')
}
console.log('fixture panel ran')
process.exitCode = Number(process.env.FIXTURE_EXIT_CODE)
''', encoding='utf-8')
        build = self.root / 'build'
        build.mkdir(exist_ok=True)
        link_probe = build / 'fixture-link-probe'
        try:
            os.link(model / 'model.onnx', link_probe)
        except OSError:
            fixture_links = 'unknown'
        else:
            fixture_links = '1'
            link_probe.unlink()
        report = build / 'panel-ui-hybrid-check.json'
        cross_device = self.root / 'scripts/fixture-cross-device.mjs'
        cross_device.write_text('''
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
fs.link = async () => { throw Object.assign(new Error('fictional cross-device link'), { code: 'EXDEV' }) }
syncBuiltinESMExports()
''', encoding='utf-8')
        for expected, launch_prefix, expected_links in ((0, [], fixture_links), (7, [], fixture_links),
                                                       (0, ['--import', cross_device.as_uri()], '0')):
            with self.subTest(expected=expected, links=expected_links):
                workflow.write_json(report, {'run': 'previous'})
                result = subprocess.run([args[0], *launch_prefix, *args[1:], '--check-panel'], cwd=self.root,
                                        capture_output=True, text=True,
                                        env={**os.environ, 'FIXTURE_MODEL': str(model / 'model.onnx'), 'FIXTURE_LINKS': expected_links,
                                             'FIXTURE_EXIT_CODE': str(expected)})
                self.assertIn('fixture panel ran', result.stdout)
                self.assertEqual(result.returncode, expected, result.stderr)
                self.assertFalse(report.exists())
                self.assertEqual(list(build.glob('bge-*')), [])
                self.assertEqual((model / 'model.onnx').read_text(encoding='utf-8'), 'fictional model asset')

    def test_prepare_browser_reads_the_fresh_archive_instead_of_a_demo_override(self):
        dist = self.root / 'dist'
        dist.mkdir()
        archive = dist / 'jd-agent-extension-1.3.2.zip'
        browser_scripts = []
        fixture_panel = 'JD 打招呼助手 v1.3.2 · archive fixture'

        def run(command, cwd, check, **options):
            if command[1] == 'scripts/pack-extension.py':
                with ZipFile(archive, 'w') as packaged:
                    packaged.writestr('panel.html', fixture_panel)
            elif command[0] == 'node' and command[1].startswith('scripts/check-'):
                browser_scripts.append(command[1])
                staged = Path(options.get('env', os.environ)['JD_DEMO_EXTENSION_ROOT'])
                self.assertEqual((staged / 'panel.html').read_text(encoding='utf-8'), fixture_panel)
                self.assertTrue(staged.is_relative_to(self.root / 'build'))
                self.assertEqual(options['env']['JD_TEST_MATCH_MODEL'], '0')

        with (patch.object(workflow, 'ROOT', self.root),
              patch.object(sys, 'argv', ['workflow.py', 'prepare', '--browser']),
              patch.object(workflow.subprocess, 'run', side_effect=run),
              patch.dict(os.environ, {'JD_DEMO_EXTENSION_ROOT': str(self.root / 'extension'), 'JD_TEST_MATCH_MODEL': '1'})):
            workflow.main()

        self.assertEqual(browser_scripts, ['scripts/check-page-reading.mjs', 'scripts/check-persistence.mjs', 'scripts/check-panel-ui.mjs'])
        receipt = workflow.read_json(self.root / workflow.PREPARED)
        self.assertTrue(receipt['browserMockChecked'])
        self.assertEqual(receipt['browserZipSha256'], hashlib.sha256(archive.read_bytes()).hexdigest())
        self.assertEqual(list((self.root / 'build').glob('browser-package-*')), [])

    def test_failed_packaged_browser_check_clears_receipt_and_temporary_files(self):
        self.prepare_receipt()
        build = self.root / 'build'
        page_report = build / 'page-reading-check.json'
        persistence_report = build / 'persistence-check.json'
        panel_report = build / 'panel-ui-check.json'
        hybrid_report = build / 'panel-ui-hybrid-check.json'
        for report in (page_report, persistence_report, panel_report, hybrid_report):
            workflow.write_json(report, {'run': 'previous'})
        dist = self.root / 'dist'
        dist.mkdir()
        with ZipFile(dist / 'jd-agent-extension-1.3.2.zip', 'w') as archive:
            archive.writestr('panel.html', 'packaged fixture')
        browser_scripts = []

        def run(command, cwd, check, **options):
            if command[0] == 'node' and command[1].startswith('scripts/check-'):
                browser_scripts.append(command[1])
                self.assertTrue((Path(options['env']['JD_DEMO_EXTENSION_ROOT']) / 'panel.html').is_file())
                if command[1] == 'scripts/check-page-reading.mjs':
                    self.assertFalse(any(report.exists() for report in (page_report, persistence_report, panel_report)))
                    workflow.write_json(page_report, {'run': 'current'})
                if command[1] == 'scripts/check-persistence.mjs':
                    raise subprocess.CalledProcessError(1, command)

        with (patch.object(workflow, 'ROOT', self.root),
              patch.object(sys, 'argv', ['workflow.py', 'prepare', '--browser']),
              patch.object(workflow.subprocess, 'run', side_effect=run)):
            with self.assertRaises(subprocess.CalledProcessError):
                workflow.main()

        self.assertEqual(browser_scripts, ['scripts/check-page-reading.mjs', 'scripts/check-persistence.mjs'])
        self.assertFalse((self.root / workflow.PREPARED).exists())
        self.assertEqual(workflow.read_json(page_report), {'run': 'current'})
        self.assertFalse(persistence_report.exists())
        self.assertFalse(panel_report.exists())
        self.assertEqual(workflow.read_json(hybrid_report), {'run': 'previous'})
        self.assertEqual(list((self.root / 'build').glob('browser-package-*')), [])


if __name__ == '__main__':
    unittest.main()
