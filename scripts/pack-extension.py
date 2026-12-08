"""Package only the extension and its license; never include local resumes."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import argparse
import shutil
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--sync-local', action='store_true', help='Also update the existing unpacked dist/ folder without moving its path')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
extension = root / "extension"
version = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))["version"]
output = root / "dist" / f"jd-agent-extension-{version}.zip"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    for file in sorted(extension.rglob("*")):
        if file.is_file():
            archive.write(file, file.relative_to(extension).as_posix())
            if args.sync_local:
                target = root / 'dist' / file.relative_to(extension)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(file, target)
    archive.write(root / "LICENSE", "LICENSE")
print(output)
