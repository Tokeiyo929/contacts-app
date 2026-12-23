"""Render the family album icon with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageCms

image = Image.new("RGB", (2048, 2048))
draw = ImageDraw.Draw(image)
for y in range(image.height):
    t = y / image.height
    draw.line((0, y, image.width, y), fill=(int(123 - 65*t), int(121 - 66*t), int(245 - 60*t)))

draw.rounded_rectangle((434, 380, 1750, 1740), 240, fill="#302d95")
draw.rounded_rectangle((390, 320, 1700, 1680), 240, fill="#d5d7ff")
draw.rounded_rectangle((390, 320, 1700, 1610), 240, fill="white")
for y in (634, 966, 1298):
    draw.rounded_rectangle((264, y-56, 578, y+56), 56, fill="#3935a5")
for x, y, radius, color in [(925, 764, 152, "#524cc8"), (1310, 842, 119, "#e77d59")]:
    draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=color)
    w = 2*radius
    draw.rounded_rectangle((x-w, y+radius+52, x+w, 1436), radius+36, fill="white")
    draw.rounded_rectangle((x-w+32, y+radius+84, x+w-32, 1404), radius+4, fill=color)
    draw.rounded_rectangle((x-w+32, 1214, x+w-32, 1404), 64, fill=color)

icon = image.resize((1024, 1024), Image.Resampling.LANCZOS)
profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
folder = Path(__file__).resolve().parents[1] / "FamilyContacts/Assets.xcassets/AppIcon.appiconset"
icon.save(folder / "AppIcon-512@2x.png", icc_profile=profile)
