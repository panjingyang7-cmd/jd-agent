"""Local development checks, versioning and verified deployment. Never stores credentials."""
from pathlib import Path
from datetime import datetime, timezone
from io import BytesIO
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
CONFIG = Path('build/workflow.local.json')
PREPARED = Path('build/prepared-extension.json')
BROWSER_CHECKS = (
    ('check-page-reading.mjs', 'page-reading-check.json'),
    ('check-persistence.mjs', 'persistence-check.json'),
    ('check-panel-ui.mjs', 'panel-ui-check.json'),
)


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def private_or_generated(name):
    name = name.lower()
    filename = Path(name).name
    return (name in {'jd-agent/resume.md', 'extension/resume.md', 'dev/sample-resume.pdf', 'dev/sample-resume.docx'}
            or name.startswith(('build/', 'dist/')) or filename == '.env' or filename.startswith('.env.')
            or filename.endswith(('.key', '.pem')))


def extension_source_paths(root):
    source = root / 'extension'
    if source.is_symlink():
        raise ValueError('Extension source directory is a link')
    files = []
    for path in sorted(source.rglob('*')):
        if path.is_symlink() or not path.resolve().is_relative_to(source.resolve()):
            raise ValueError('Extension source contains a link outside its directory')
        name = path.relative_to(root).as_posix()
        if private_or_generated(name):
            raise ValueError('Private/generated path in extension source: ' + name)
        if path.is_file():
            files.append(path)
    return files


def source_files(root):
    source = root / 'extension'
    return {path.relative_to(source).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in extension_source_paths(root)}


def validate(root, tag=None):
    extension_source_paths(root)
    version = read_json(root / 'extension/manifest.json')['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Extension version must be x.y.z')
    if read_json(root / 'package.json')['version'] != version:
        raise ValueError('Workspace and extension versions differ')
    if f'JD 打招呼助手 v{version} ·' not in (root / 'extension/panel.html').read_text(encoding='utf-8'):
        raise ValueError('Panel footer and manifest versions differ')
    if f'## {version}\n' not in (root / 'CHANGELOG.md').read_text(encoding='utf-8'):
        raise ValueError('Add a CHANGELOG entry before releasing')
    if tag and tag != 'v' + version:
        raise ValueError('Git tag and extension version differ')
    package = read_json(root / 'jd-agent/package.json')
    for name in ['matching.js', 'engineering.js', 'identity.js', 'jd.js']:
        if name not in package['files'] or (root / 'extension/src/core' / name).read_bytes() != (root / 'jd-agent' / name).read_bytes():
            raise ValueError('Shared module or DSH package list differs: ' + name)
    tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode('utf-8').split('\0')
    for name in tracked:
        if private_or_generated(name):
            raise ValueError('Private/generated file is tracked: ' + name)
    return version


def target_directory(root):
    if not (root / CONFIG).is_file():
        raise ValueError('Run: python scripts/workflow.py configure "existing extension directory"')
    target = Path(read_json(root / CONFIG)['installedExtensionDir']).expanduser().resolve()
    source = (root / 'extension').resolve()
    if not target.is_dir() or target.is_relative_to(root.resolve()) or root.resolve().is_relative_to(target):
        raise ValueError('Installed directory must already exist outside the source checkout')
    if read_json(target / 'manifest.json')['name'] != read_json(source / 'manifest.json')['name']:
        raise ValueError('Target is not the same extension; no files changed')
    return target


def differences(root, target):
    changed = []
    for name, digest in source_files(root).items():
        path = target / name
        if not path.resolve().is_relative_to(target.resolve()):
            raise ValueError('Destination link escapes installed extension directory')
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            changed.append(name)
    return changed


def sync_extension(root):
    version = validate(root)
    target = target_directory(root)
    files = source_files(root)
    if not (root / PREPARED).is_file() or read_json(root / PREPARED).get('files') != files:
        raise ValueError('No matching check receipt. Run npm run verify before syncing changed source')
    changed = differences(root, target)
    if not changed:
        return {'version': version, 'target': str(target), 'changedFiles': 0, 'browserLoadedVersion': 'not verified; reload extension and refresh the page'}
    backup = root / 'build/extension-backups' / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    existing = []
    # Verify every destination before backing up or writing anything.
    for name in files:
        path = target / name
        if path.exists() and not path.is_file():
            raise ValueError('A destination file is occupied by a directory: ' + name)
        if path.is_file():
            stored = backup / name
            stored.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, stored)
            existing.append(name)
    write_json(backup / 'backup-receipt.json', {'target': str(target), 'previousVersion': read_json(target / 'manifest.json')['version'], 'existingFiles': existing, 'newFiles': [name for name in files if name not in existing]})
    written = []
    try:
        for name in files:
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            written.append(name)
            shutil.copy2(root / 'extension' / name, path)
        if differences(root, target):
            raise ValueError('Installed files failed verification')
    except Exception:
        for name in written:
            path = target / name
            if not path.resolve().is_relative_to(target):
                raise ValueError('Cannot roll back a changed destination link; inspect backup manually')
            if name in existing:
                shutil.copy2(backup / name, path)
            elif path.is_file():
                path.unlink()
        raise
    receipt = {'version': version, 'target': str(target), 'changedFiles': len(changed), 'backup': str(backup), 'filesVerified': len(files), 'browserLoadedVersion': 'not verified; reload extension and refresh the page'}
    write_json(root / 'build/installed-extension.json', receipt)
    return receipt


def change_version(root, value, note, dsh=False):
    note = ' '.join(note.split())
    if not note:
        raise ValueError('Provide a concrete change note')
    if not re.fullmatch(r'\d+\.\d+\.\d+', value):
        raise ValueError('Use x.y.z')
    previous = read_json(root / 'extension/manifest.json')['version']
    if tuple(map(int, value.split('.'))) <= tuple(map(int, previous.split('.'))):
        raise ValueError('Choose a new, higher version; do not rewrite an existing release')
    for name in ['extension/manifest.json', 'package.json'] + (['jd-agent/package.json'] if dsh else []):
        data = read_json(root / name)
        data['version'] = value
        write_json(root / name, data)
    for name in ['extension/panel.html', 'README.md']:
        path = root / name
        path.write_text(path.read_text(encoding='utf-8').replace('v' + previous + ' ·', 'v' + value + ' ·').replace('extension-' + previous + '.zip', 'extension-' + value + '.zip'), encoding='utf-8')
    path = root / 'CHANGELOG.md'
    text = path.read_text(encoding='utf-8')
    path.write_text(text.replace('\n\n', f'\n\n## {value}\n\n- {note.strip()}\n\n', 1), encoding='utf-8')


def check_browser_package(root, version):
    archive = (root / 'dist' / f'jd-agent-extension-{version}.zip').read_bytes()
    build = root / 'build'
    build.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='browser-package-', dir=build) as unpacked:
        with ZipFile(BytesIO(archive)) as packaged:
            packaged.extractall(unpacked)
        env = {**os.environ, 'JD_DEMO_EXTENSION_ROOT': unpacked, 'JD_TEST_MATCH_MODEL': '0'}
        for name, _ in BROWSER_CHECKS:
            subprocess.run(['node', f'scripts/{name}'], cwd=root, env=env, check=True)
    return hashlib.sha256(archive).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('status')
    config = commands.add_parser('configure')
    config.add_argument('directory')
    check = commands.add_parser('validate')
    check.add_argument('--tag')
    prepare = commands.add_parser('prepare')
    prepare.add_argument('--browser', action='store_true')
    commands.add_parser('sync')
    bump = commands.add_parser('version')
    bump.add_argument('value')
    bump.add_argument('--note', required=True)
    bump.add_argument('--dsh', action='store_true')
    notes = commands.add_parser('notes')
    notes.add_argument('--output', default='build/release-notes.md')
    args = parser.parse_args()
    if args.command == 'configure':
        candidate = Path(args.directory).expanduser().resolve()
        source = (ROOT / 'extension').resolve()
        if not candidate.is_dir() or candidate.is_relative_to(ROOT) or ROOT.is_relative_to(candidate):
            raise ValueError('Choose the existing installed directory outside this checkout')
        if read_json(candidate / 'manifest.json')['name'] != read_json(source / 'manifest.json')['name']:
            raise ValueError('The directory is not this extension')
        write_json(ROOT / CONFIG, {'installedExtensionDir': str(candidate)})
    elif args.command == 'status':
        target = target_directory(ROOT)
        print(json.dumps({'sourceDirectory': str(ROOT), 'sourceVersion': read_json(ROOT / 'extension/manifest.json')['version'], 'installedDirectory': str(target), 'installedFileVersion': read_json(target / 'manifest.json')['version'], 'differentFiles': differences(ROOT, target), 'browserLoadedVersion': 'not verified; check extension management UI and panel footer'}, ensure_ascii=False, indent=2))
    elif args.command == 'version':
        change_version(ROOT, args.value, args.note, args.dsh)
    elif args.command == 'sync':
        print(json.dumps(sync_extension(ROOT), ensure_ascii=False, indent=2))
    elif args.command == 'notes':
        version = validate(ROOT)
        text = (ROOT / 'CHANGELOG.md').read_text(encoding='utf-8')
        section = text.split(f'## {version}\n', 1)[1].split('\n## ', 1)[0].strip()
        output = ROOT / args.output
        if not output.resolve().is_relative_to((ROOT / 'build').resolve()):
            raise ValueError('Release notes output must stay under build/')
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(f'# JD Agent v{version}\n\n{section}\n\n自动化检查与扩展打包已通过。真实模型质量与实站兼容性以版本说明和公开评测为准。\n\n下载 ZIP，覆盖浏览器实际加载的扩展目录，再重新加载扩展并刷新 BOSS 页面。\n', encoding='utf-8')
    else:
        if args.command == 'prepare':
            (ROOT / PREPARED).unlink(missing_ok=True)
            if args.browser:
                for _, report in BROWSER_CHECKS:
                    (ROOT / 'build' / report).unlink(missing_ok=True)
        version = validate(ROOT, getattr(args, 'tag', None))
        if args.command == 'prepare':
            for command in [ ['node', '--test', *[str(path) for path in sorted((ROOT / 'tests').glob('*.test.mjs'))]], [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_workflow.py'], ['node', 'scripts/check.mjs'], ['git', 'diff', '--check'], [sys.executable, 'scripts/pack-extension.py', '--sync-local'] ]:
                subprocess.run(command, cwd=ROOT, check=True)
            receipt = {'version': version, 'files': source_files(ROOT), 'browserMockChecked': args.browser}
            if args.browser:
                receipt['browserZipSha256'] = check_browser_package(ROOT, version)
            receipt['checkedAt'] = datetime.now(timezone.utc).isoformat()
            write_json(ROOT / PREPARED, receipt)
        print('Validated extension v' + version)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    try:
        main()
    except (ValueError, OSError, KeyError, BadZipFile, subprocess.CalledProcessError) as error:
        print('Workflow stopped: ' + str(error), file=sys.stderr)
        sys.exit(1)
