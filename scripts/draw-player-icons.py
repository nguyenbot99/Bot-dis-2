"""Tạo bộ icon nhạc riêng cho nút Discord (cần Pillow khi phát triển, KHÔNG cần trên Botkeep).
Chạy: python3 scripts/draw-player-icons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[1] / 'assets' / 'player-icons'
OUT.mkdir(parents=True, exist_ok=True)
SIZE = 128
S = 4
PALETTE = {
    'prev': ((125, 205, 255), (95, 94, 255)),
    'pause': ((158, 124, 255), (249, 106, 216)),
    'resume': ((93, 235, 181), (52, 185, 216)),
    'skip': ((125, 205, 255), (95, 94, 255)),
    'stop': ((255, 144, 163), (237, 76, 117)),
    'add': ((104, 242, 177), (68, 209, 208)),
    'volume': ((252, 196, 106), (255, 138, 177)),
    'queue': ((193, 151, 255), (131, 191, 255)),
    'refresh': ((117, 226, 245), (98, 157, 255)),
    'web': ((114, 219, 249), (165, 131, 255)),
    'leave': ((255, 156, 156), (244, 123, 190)),
}


def coords(box):
    return tuple(round(v * S) for v in box)


def line(draw, pts, color, width=9, joint='curve'):
    draw.line([(round(x * S), round(y * S)) for x, y in pts], fill=color,
              width=round(width * S), joint=joint)
    r = round(width * S / 2)
    for x, y in (pts[0], pts[-1]):
        draw.ellipse((round(x*S)-r, round(y*S)-r, round(x*S)+r, round(y*S)+r), fill=color)


def polygon(draw, pts, color):
    draw.polygon([(round(x*S), round(y*S)) for x, y in pts], fill=color)


def create_icon(name):
    primary, secondary = PALETTE[name]
    img = Image.new('RGBA', (SIZE*S, SIZE*S), (0, 0, 0, 0))
    glow = Image.new('RGBA', img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse(coords((19, 18, 109, 108)), fill=(*primary, 105))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(12*S)))

    # Bong bóng thủy tinh tím/xanh nhỏ thay cho ô emoji mặc định của hệ điều hành.
    plate = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(plate)
    for y in range(15*S, 113*S):
        t = (y / S - 15) / 98
        color = tuple(round(primary[i] * (1-t) + secondary[i] * t) for i in range(3))
        d.line((15*S, y, 113*S, y), fill=(*color, 235), width=1)
    mask = Image.new('L', img.size)
    ImageDraw.Draw(mask).rounded_rectangle(coords((15, 15, 113, 113)), radius=27*S, fill=255)
    plate.putalpha(Image.composite(plate.getchannel('A'), Image.new('L', img.size), mask))
    img.alpha_composite(plate)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(coords((17, 17, 111, 111)), radius=26*S,
                        outline=(255, 255, 255, 100), width=2*S)
    d.arc(coords((29, 26, 105, 67)), 205, 320, fill=(255, 255, 255, 68), width=3*S)

    white = (255, 255, 255, 250)
    if name in ('prev', 'skip'):
        if name == 'prev':
            d.rounded_rectangle(coords((37, 40, 44, 88)), radius=3*S, fill=white)
            polygon(d, ((85, 40), (48, 64), (85, 88)), white)
        else:
            d.rounded_rectangle(coords((84, 40, 91, 88)), radius=3*S, fill=white)
            polygon(d, ((43, 40), (80, 64), (43, 88)), white)
    elif name == 'pause':
        for x in (41, 68):
            d.rounded_rectangle(coords((x, 38, x+18, 90)), radius=7*S, fill=white)
    elif name == 'resume':
        polygon(d, ((48, 36), (48, 92), (93, 64)), white)
    elif name == 'stop':
        d.rounded_rectangle(coords((42, 42, 86, 86)), radius=9*S, fill=white)
    elif name == 'add':
        line(d, ((64, 40), (64, 88)), white, 11)
        line(d, ((40, 64), (88, 64)), white, 11)
    elif name == 'volume':
        polygon(d, ((36, 56), (48, 56), (63, 43), (63, 85), (48, 72), (36, 72)), white)
        d.arc(coords((50, 43, 86, 85)), 302, 58, fill=white, width=7*S)
        d.arc(coords((50, 30, 101, 98)), 302, 58, fill=white, width=7*S)
    elif name == 'queue':
        for y in (44, 64, 84):
            d.ellipse(coords((36, y-4, 44, y+4)), fill=white)
            line(d, ((55, y), (91, y)), white, 7)
    elif name == 'refresh':
        d.arc(coords((38, 38, 90, 90)), 208, 535, fill=white, width=9*S)
        polygon(d, ((94, 37), (93, 61), (72, 49)), white)
    elif name == 'web':
        d.ellipse(coords((37, 37, 91, 91)), outline=white, width=7*S)
        d.ellipse(coords((53, 37, 75, 91)), outline=white, width=5*S)
        line(d, ((39, 64), (89, 64)), white, 5)
    elif name == 'leave':
        d.rounded_rectangle(coords((37, 39, 71, 90)), radius=5*S, outline=white, width=6*S)
        line(d, ((61, 64), (91, 64)), white, 8)
        polygon(d, ((78, 48), (95, 64), (78, 80)), white)

    img.resize((SIZE, SIZE), Image.Resampling.LANCZOS).save(OUT / f'{name}.png', optimize=True)


for icon_name in PALETTE:
    create_icon(icon_name)
print(f'Đã vẽ {len(PALETTE)} icon 128x128 trong {OUT}')
