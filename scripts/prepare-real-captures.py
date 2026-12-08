"""Crop and irreversibly redact approved native captures. Never renders or rewrites UI."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import hashlib
import json

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'build/live-capture-private'
OUTPUT = ROOT / 'docs/assets/live/2026-12-08'
OUTPUT.mkdir(parents=True, exist_ok=True)
PANEL = (853, 180, 1257, 891)
FILL = (43, 55, 67)
# Rectangles are relative to the unscaled crop. Only private identifiers are covered.
SHOTS = {
    'compose': [(44, 183, 302, 208)],
    'review': [],
    'drafts': [(101, 341, 152, 361), (121, 579, 187, 602)],
    'evidence': [],
    'settings': [(39, 395, 299, 431), (39, 542, 353, 575)],
}
entries = []
for name, masks in SHOTS.items():
    source = SOURCE / f'{name}-original.png'
    original = Image.open(source).convert('RGB')
    if original.size != (1280, 1385):
        raise ValueError(f'Unexpected native frame size for {name}; inspect and update coordinates first')
    clean = original.crop(PANEL)
    draw = ImageDraw.Draw(clean)
    for rectangle in masks:
        draw.rectangle(rectangle, fill=FILL)
    target = OUTPUT / f'{name}.png'
    clean.save(target)
    # Prove that every published pixel outside approved opaque masks is the native source pixel.
    native_pixels = original.crop(PANEL).load()
    public_pixels = clean.load()
    for y in range(clean.height):
        for x in range(clean.width):
            masked = any(left <= x <= right and top <= y <= bottom for left, top, right, bottom in masks)
            assert public_pixels[x, y] == (FILL if masked else native_pixels[x, y])
    entries.append({'file': target.name, 'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
                    'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'crop': list(PANEL), 'opaque_masks': masks})

# One contextual frame keeps the actual browser URL and job card, with all private chat areas covered.
original = Image.open(SOURCE / 'compose-original.png').convert('RGB')
context = original.copy()
draw = ImageDraw.Draw(context)
context_masks = [(0, 135, 432, 1384), (432, 135, 852, 202), (432, 248, 852, 1384),
                 (1138, 84, 1279, 134), (897, 363, 1155, 388)]
for rectangle in context_masks:
    draw.rectangle(rectangle, fill=(230, 235, 238))
context.crop((0, 40, 1257, 891)).save(OUTPUT / 'in-browser.png')

# Captions live outside the two unchanged screenshots; this is explicitly a collage of two states.
left, right = Image.open(OUTPUT / 'compose.png'), Image.open(OUTPUT / 'drafts.png')
overview = Image.new('RGB', (880, 811), '#f3f6f8')
draw = ImageDraw.Draw(overview)
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 19)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 12)
draw.text((24, 13), '真实岗位 · 填写资料', font=font, fill='#1b2430')
draw.text((452, 13), '已有真实生成记录 · 查看草稿', font=font, fill='#1b2430')
overview.paste(left, (24, 50)); overview.paste(right, (452, 50))
draw.text((24, 785), 'Edge · v1.5.0 · 2026-12-08 实拍 · 已脱敏 · 两个界面状态拼图，非连续录屏', font=small, fill='#596978')
overview.save(OUTPUT / 'overview.png')

manifest = {'captured_on': '2026-12-08', 'extension_version': '1.5.0', 'environment': 'installed extension in Microsoft Edge on BOSS Zhipin',
            'source': 'native app screenshots of existing real user inputs and generated drafts',
            'consent': 'owner approved publication of real pages and generated results after redaction',
            'new_model_calls_for_capture': 0, 'ui_or_text_rewritten': False,
            'limitations': 'Existing drafts have no per-request provider trace; current configuration cannot establish their model version, latency or token cost.',
            'panels': entries, 'context_crop': [0, 40, 1257, 891], 'context_opaque_masks': context_masks,
            'overview': 'two native cropped panel states with captions outside screenshots; not continuous video'}
(OUTPUT / 'provenance.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('Prepared approved real screenshots; original frames remain in ignored build/; native pixels verified outside masks')
