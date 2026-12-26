from PIL import Image, ImageDraw, ImageFont

stages = [
    ("p-0035.png", "Росток"),
    ("p-0150.png", "Верхушка тянется"),
    ("p-0300.png", "Первые ветви"),
    ("p-0500.png", "Молодая ёлочка"),
    ("p-0750.png", "Почти взрослая"),
    ("p-1000.png", "Взрослая ель"),
]

tile = 500
gap = 18
margin = 28
label_h = 52
cols = 3
rows = 2
W = margin * 2 + cols * tile + (cols - 1) * gap
H = margin * 2 + rows * (tile + label_h) + (rows - 1) * gap

img = Image.new("RGB", (W, H), "#080d24")
draw = ImageDraw.Draw(img)
font = ImageFont.truetype(r"C:\Windows\Fonts\segoeuib.ttf", 24)
font_small = ImageFont.truetype(r"C:\Windows\Fonts\segoeui.ttf", 15)

for i, (filename, label) in enumerate(stages):
    col = i % cols
    row = i // cols
    x = margin + col * (tile + gap)
    y = margin + row * (tile + label_h + gap)
    src = Image.open(f"shots/growth/{filename}").convert("RGB").resize((tile, tile), Image.Resampling.LANCZOS)
    mask = Image.new("L", (tile, tile), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, tile - 1, tile - 1), 22, fill=255)
    img.paste(src, (x, y), mask)
    draw.text((x + 10, y + tile + 10), label, font=font, fill="#fff3d6")
    draw.text((x + tile - 10, y + tile + 19), f"{i + 1} / 6", font=font_small, fill="#8ea2cc", anchor="ra")

out = "shots/growth-strip.png"
img.save(out, optimize=True)
print(out, img.size)
