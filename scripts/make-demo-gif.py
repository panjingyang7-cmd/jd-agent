"""Assemble captured UI steps into a GIF. Optional authoring dependency: Pillow."""
from pathlib import Path
from PIL import Image
assets = Path(__file__).resolve().parent.parent / "docs" / "assets" / "testing"
names = ["demo-01-resume.png", "setup-model.png", "demo-02-jd.png", "demo-03-results.png", "demo-04-fill.png"]
frames = []
for name in names:
    with Image.open(assets / name) as frame:
        frames.append(frame.convert("RGB").quantize(colors=192))
frames[0].save(assets / "demo.gif", save_all=True, append_images=frames[1:], duration=[5000, 5000, 5000, 9000, 6000], loop=0, optimize=True, disposal=2)
print(assets / "demo.gif")
