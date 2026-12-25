"""生成 LearnBase 桌面图标（蓝青渐变圆角底 + 白色翻开书本 + 金色灵感星）。

输出：
  assets/icon/learnbase-icon.png  1024px 主图
  assets/icon/learnbase.ico       多尺寸 Windows 图标（16–256）
  src/app/icon.png                站点 favicon（256px）

仅依赖 Pillow 与 numpy，可重复运行。
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "icon"
BASE = 1024
SCALE = 3
S = BASE * SCALE


def sc(value: float) -> float:
    return value * SCALE


def cubic(p0, p1, p2, p3, steps=64):
    points = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        points.append((sc(x), sc(y)))
    return points


def mirror(points, axis=512):
    return [(sc(axis * 2) - x, y) for x, y in points]


def rounded_mask(box, radius):
    mask = Image.new("L", (S, S), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(
        [sc(box[0]), sc(box[1]), sc(box[2]), sc(box[3])],
        radius=sc(radius),
        fill=255,
    )
    return mask


def make_tile_gradient() -> Image.Image:
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    x = xx / S
    y = yy / S
    t = np.clip((x * 0.42 + y * 0.58 - 0.08) / 0.92, 0.0, 1.0)

    c_top = np.array([59, 130, 246], dtype=np.float32)  # #3B82F6
    c_mid = np.array([37, 99, 235], dtype=np.float32)  # #2563EB
    c_bottom = np.array([7, 89, 133], dtype=np.float32)  # #075985

    low = t[..., None] < 0.52
    k1 = np.clip(t / 0.52, 0.0, 1.0)[..., None]
    k2 = np.clip((t - 0.52) / 0.48, 0.0, 1.0)[..., None]
    rgb = np.where(low, c_top * (1 - k1) + c_mid * k1, c_mid * (1 - k2) + c_bottom * k2)

    # 左上柔光
    glow = np.exp(-(((x - 0.26) ** 2) / 0.075 + ((y - 0.18) ** 2) / 0.06))
    rgb = rgb + (np.array([186, 230, 253], dtype=np.float32) - rgb) * (glow[..., None] * 0.34)

    # 右下深蓝压角，增加体量
    shade = np.clip((x + y - 1.25) / 0.75, 0.0, 1.0)
    rgb = rgb + (np.array([6, 46, 96], dtype=np.float32) - rgb) * (shade[..., None] * 0.42)

    rgba = np.zeros((S, S, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    rgba[..., 3] = 255
    return Image.fromarray(rgba, "RGBA")


def spark_points(cx, cy, radius, waist=0.17, steps=40):
    tips = [
        (cx, cy - radius),
        (cx + radius, cy),
        (cx, cy + radius),
        (cx - radius, cy),
    ]
    ctrl = [
        (cx + radius * waist, cy - radius * waist),
        (cx + radius * waist, cy + radius * waist),
        (cx - radius * waist, cy + radius * waist),
        (cx - radius * waist, cy - radius * waist),
    ]
    points = []
    for index in range(4):
        p0 = tips[index]
        p1 = ctrl[index]
        p2 = ctrl[index]
        p3 = tips[(index + 1) % 4]
        for step in range(steps):
            t = step / steps
            mt = 1 - t
            x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
            y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
            points.append((sc(x), sc(y)))
    return points


def build_master() -> Image.Image:
    margin = 52
    radius = 224
    box = (margin, margin, BASE - margin, BASE - margin)

    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    # 底部投影
    shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle(
        [sc(margin + 6), sc(margin + 34), sc(BASE - margin - 6), sc(BASE - margin + 34)],
        radius=sc(radius),
        fill=(6, 32, 84, 150),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(sc(30)))
    canvas.alpha_composite(shadow)

    # 渐变底 + 圆角遮罩
    mask = rounded_mask(box, radius)
    tile = make_tile_gradient()
    tile.putalpha(mask)
    canvas.alpha_composite(tile)

    # 内描边高光
    border = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border)
    border_draw.rounded_rectangle(
        [sc(margin + 5), sc(margin + 5), sc(BASE - margin - 5), sc(BASE - margin - 5)],
        radius=sc(radius - 5),
        outline=(255, 255, 255, 60),
        width=sc(5),
    )
    # 顶部反光
    gloss = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gloss_draw = ImageDraw.Draw(gloss)
    gloss_draw.ellipse(
        [sc(margin + 40), sc(margin - 150), sc(BASE - margin - 40), sc(margin + 260)],
        fill=(255, 255, 255, 38),
    )
    gloss = gloss.filter(ImageFilter.GaussianBlur(sc(34)))
    gloss.putalpha(Image.composite(gloss.getchannel("A"), Image.new("L", (S, S), 0), mask))
    canvas.alpha_composite(gloss)
    border.putalpha(Image.composite(border.getchannel("A"), Image.new("L", (S, S), 0), mask))
    canvas.alpha_composite(border)

    # 书本：左右两页，中间留出书脊缝隙
    spine_left = 504
    spine_right = 520
    left_page = []
    left_page += cubic((spine_left, 430), (430, 410), (312, 392), (214, 392))
    left_page += cubic((214, 392), (202, 392), (196, 402), (196, 416))
    left_page += [(sc(196), sc(660))]
    left_page += cubic((196, 682), (204, 692), (224, 694), (256, 696))
    left_page += cubic((340, 702), (430, 706), (spine_left, 708), (spine_left, 708))
    left_page += [(sc(spine_left), sc(430))]

    right_page = []
    right_page += cubic((spine_right, 430), (594, 410), (712, 392), (810, 392))
    right_page += cubic((810, 392), (822, 392), (828, 402), (828, 416))
    right_page += [(sc(828), sc(660))]
    right_page += cubic((828, 682), (820, 692), (800, 694), (768, 696))
    right_page += cubic((684, 702), (594, 706), (spine_right, 708), (spine_right, 708))
    right_page += [(sc(spine_right), sc(430))]

    # 书本投影
    book_shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bs_draw = ImageDraw.Draw(book_shadow)
    bs_draw.polygon(left_page, fill=(5, 38, 96, 125))
    bs_draw.polygon(right_page, fill=(5, 38, 96, 125))
    book_shadow = book_shadow.filter(ImageFilter.GaussianBlur(sc(16)))
    book_shadow = ImageChops_offset(book_shadow, (0, sc(20)))
    canvas.alpha_composite(book_shadow)

    # 页面填色：左页近白，右页冷白
    pages = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    p_draw = ImageDraw.Draw(pages)
    p_draw.polygon(left_page, fill=(255, 255, 255, 255))
    p_draw.polygon(right_page, fill=(228, 242, 255, 255))
    # 页面细微明暗：底部略带蓝
    shade_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sh_draw = ImageDraw.Draw(shade_layer)
    sh_draw.polygon(left_page, fill=(219, 234, 254, 40))
    sh_draw.polygon(right_page, fill=(147, 197, 253, 52))
    pages.alpha_composite(shade_layer)
    canvas.alpha_composite(pages)

    # 书脊中缝阴影
    gutter = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(gutter)
    g_draw.rectangle(
        [sc(spine_left - 10), sc(430), sc(spine_left), sc(708)],
        fill=(37, 99, 235, 35),
    )
    g_draw.rectangle(
        [sc(spine_right), sc(430), sc(spine_right + 10), sc(708)],
        fill=(37, 99, 235, 35),
    )
    gutter = gutter.filter(ImageFilter.GaussianBlur(sc(4)))
    canvas.alpha_composite(gutter)

    # 页面文字线
    lines = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    l_draw = ImageDraw.Draw(lines)
    line_specs_left = [
        (262, 478, 430, 17, 62),
        (262, 528, 392, 17, 44),
        (262, 578, 420, 17, 32),
    ]
    for x0, y0, x1, height, alpha in line_specs_left:
        l_draw.rounded_rectangle(
            [sc(x0), sc(y0), sc(x1), sc(y0 + height)],
            radius=sc(height / 2),
            fill=(37, 99, 235, alpha),
        )
        l_draw.rounded_rectangle(
            [sc(BASE - x1), sc(y0), sc(BASE - x0), sc(y0 + height)],
            radius=sc(height / 2),
            fill=(3, 105, 161, alpha),
        )
    canvas.alpha_composite(lines)

    # 灵感星：主星 + 小星
    spark_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    s_draw = ImageDraw.Draw(spark_layer)
    s_draw.polygon(spark_points(830, 356, 34), fill=(254, 240, 138, 245))

    # 星形发光
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gl_draw = ImageDraw.Draw(glow)
    gl_draw.ellipse(
        [sc(738 - 120), sc(290 - 120), sc(738 + 120), sc(290 + 120)],
        fill=(250, 204, 21, 90),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(sc(44)))
    canvas.alpha_composite(glow)

    # 星形纵向渐变
    star_grad = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sg_draw = ImageDraw.Draw(star_grad)
    sg_draw.polygon(spark_points(738, 290, 92), fill=(255, 251, 235, 255))
    gradient = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    grad_draw = ImageDraw.Draw(gradient)
    for row in range(sc(190), sc(390)):
        k = (row - sc(190)) / sc(200)
        color = (
            int(254 + (245 - 254) * k),
            int(240 + (158 - 240) * k),
            int(138 + (11 - 138) * k),
            255,
        )
        grad_draw.line([(0, row), (S, row)], fill=color)
    star_grad.putalpha(
        ImageChops_mask(gradient.getchannel("A"), star_grad.getchannel("A"))
    )
    canvas.alpha_composite(star_grad)
    canvas.alpha_composite(spark_layer)

    return canvas.resize((BASE, BASE), Image.LANCZOS)


def ImageChops_offset(image: Image.Image, offset):
    shifted = Image.new("RGBA", image.size, (0, 0, 0, 0))
    shifted.paste(image, offset)
    return shifted


def ImageChops_mask(mask_a: Image.Image, mask_b: Image.Image) -> Image.Image:
    from PIL import ImageChops

    return ImageChops.multiply(mask_a, mask_b)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = build_master()
    master.save(OUT_DIR / "learnbase-icon.png")
    master.resize((256, 256), Image.LANCZOS).save(OUT_DIR / "learnbase-256.png")

    ico_path = OUT_DIR / "learnbase.ico"
    master.save(
        ico_path,
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)],
    )

    favicon = ROOT / "src" / "app" / "icon.png"
    master.resize((256, 256), Image.LANCZOS).save(favicon)

    print("icon written:", ico_path, favicon)


if __name__ == "__main__":
    main()
