# Draws Brique's app icon: an orange toy brick with two studs. Run: python build/make_icon.py
from pathlib import Path
from PIL import Image, ImageDraw

SIZE = 1024
here = Path(__file__).parent


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

# Vertical orange gradient body with rounded corners.
top, bottom = (255, 150, 80), (226, 78, 8)
body = Image.new("RGBA", (SIZE, SIZE))
draw = ImageDraw.Draw(body)
for y in range(SIZE):
    draw.line([(0, y), (SIZE, y)], fill=lerp(top, bottom, y / SIZE) + (255,))
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([64, 64, SIZE - 64, SIZE - 64], radius=210, fill=255)
img.paste(body, (0, 0), mask)

d = ImageDraw.Draw(img)
# Darker bottom lip, like the side of a brick.
lip = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(lip).rounded_rectangle([64, 64, SIZE - 64, SIZE - 64], radius=210, fill=255)
cut = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(cut).rectangle([0, SIZE - 230, SIZE, SIZE], fill=255)
lip_mask = Image.composite(lip, Image.new("L", (SIZE, SIZE), 0), cut)
img.paste(Image.new("RGBA", (SIZE, SIZE), (170, 52, 0, 255)), (0, 0), lip_mask)

# Two studs.
for cx in (360, 664):
    cy = 430
    r = 128
    d.ellipse([cx - r, cy - r + 26, cx + r, cy + r + 26], fill=(190, 60, 0, 255))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 246, 236, 255))
    d.ellipse([cx - r + 34, cy - r + 30, cx - r + 110, cy - r + 90], fill=(255, 255, 255, 255))

img.save(here / "icon.png")
img.resize((256, 256), Image.LANCZOS).save(
    here / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
)
print("icon written")
