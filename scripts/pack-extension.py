"""Package only the extension and its license; never include local resumes."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json
import argparse
import shutil
from workflow import extension_source_paths
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--sync-local', action='store_true', help='Also update the existing unpacked dist/ folder without moving its path')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
extension = root / "extension"
try:
    files = extension_source_paths(root)
except ValueError as error:
    parser.error(str(error))
version = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))["version"]
output = root / "dist" / f"jd-agent-extension-{version}.zip"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    def add_file(file, name):
        # Stable metadata makes a CI rerun of identical source produce the same asset digest.
        entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
        entry.compress_type = ZIP_DEFLATED
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, file.read_bytes())
    for file in files:
        add_file(file, file.relative_to(extension).as_posix())
        if args.sync_local:
            target = root / 'dist' / file.relative_to(extension)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, target)
    add_file(root / "LICENSE", "LICENSE")
print(output)
