# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""歐陸時序 · 地形暈渲：Natural Earth SR_HR（等距圓柱）→ Albers 地圖座標的羊皮紙色調圖片。

用法：
    node scripts/geo/fetch.mjs --extract ne-sr-hr   # 下載、驗證 sha256、解壓到 .cache/extract/ne-sr-hr/
    node scripts/geo/basemap.mjs                    # 先產生 data/basemap/{land,lakes}.geojson（海陸遮罩）
    uv run scripts/geo/terrain.py                   # 產生全部輸出
    uv run scripts/geo/terrain.py --fixture-only    # 只輸出投影一致性 fixture

輸出（皆 commit）：
    site/assets/terrain/overview.webp           寬 2048，涵蓋整個 FRAME（預算 ≤ 250 KB）
    site/assets/terrain/overview-mobile.webp    寬 1024（預算 ≤ 80 KB）
    site/assets/terrain/t/<z>/<x>/<y>.webp      細節圖磚，512 px，只輸出與陸地相交者
    site/assets/terrain/index.json              資料契約（frame、overview、mobile、tileSize、levels）
    data/basemap/projection-fixture.json        JS／Python 投影一致性測試點

做法：
  - Albers 等積圓錐（球體）公式與 site/js/core/projection.js 逐式相同；
    tests/unit/geo-projection-parity.test.mjs 以 fixture 比對，誤差 < 1e-6 km。
  - 每個輸出像素中心先反算經緯度，再到 SR_HR 雙線性取樣（SR_HR 平地／海面值為 206）。
  - 海陸遮罩：把 data/basemap/land.geojson 柵格化（減去 lakes.geojson），超取樣後縮小得到抗鋸齒邊緣，
    因此暈渲的海岸線與前端畫的向量海岸線完全一致。
  - 色調：陸地羊皮紙底 #efe6d2，陰影往暖褐、受光面往米白；海洋淡灰藍 #c8d5d6，近岸略深。
    整體刻意壓淡，因為上面還會疊半透明的政權填色與標籤。

下載的 SR_HR 視為不受信任的資料：本腳本只用 Pillow 讀取像素與 .tfw 的 6 個數字，不執行其中任何東西；
並且一律以 python -I（隔離模式）執行——若不是隔離模式啟動，會先以 -I 重新執行自己。
"""

import os
import sys

if not sys.flags.isolated:  # 規範：Python 一律以 -I 執行（uv run 不會自動加）
    os.execv(sys.executable, [sys.executable, "-I", *sys.argv])

import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SR_DIR = ROOT / ".cache/extract/ne-sr-hr"
OUT = ROOT / "site/assets/terrain"
FIXTURE = ROOT / "data/basemap/projection-fixture.json"

# ── 投影（與 site/js/core/projection.js 相同）──
R = 6371.0088
LON0 = 10.0
LAT0 = 30.0
LAT1 = 43.0
LAT2 = 62.0
D2R = math.pi / 180
N = (math.sin(LAT1 * D2R) + math.sin(LAT2 * D2R)) / 2
C = math.cos(LAT1 * D2R) ** 2 + 2 * N * math.sin(LAT1 * D2R)
RHO0 = (R * math.sqrt(C - 2 * N * math.sin(LAT0 * D2R))) / N

FRAME = {"x": -2800, "y": -4800, "width": 6200, "height": 5200}
TILE = 512


def project(lon: float, lat: float) -> tuple[float, float]:
    """經緯度 → 地圖座標 (X, Y)，km，Y 向南。"""
    theta = N * (lon - LON0) * D2R
    rho = (R * math.sqrt(C - 2 * N * math.sin(lat * D2R))) / N
    x = rho * math.sin(theta)
    y = RHO0 - rho * math.cos(theta)
    return x, -y


def unproject(X: float, Y: float) -> tuple[float, float]:
    x = X
    y = -Y
    dy = RHO0 - y
    rho = math.hypot(x, dy)
    theta = math.atan2(x, dy)
    s = (C - ((rho * N) / R) ** 2) / (2 * N)
    lat = math.asin(max(-1.0, min(1.0, s))) / D2R
    lon = LON0 + theta / N / D2R
    return lon, lat


def unproject_np(X: np.ndarray, Y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    dy = RHO0 + Y  # y = -Y；dy = RHO0 - y
    rho = np.hypot(X, dy)
    theta = np.arctan2(X, dy)
    s = (C - ((rho * N) / R) ** 2) / (2 * N)
    lat = np.arcsin(np.clip(s, -1.0, 1.0)) / D2R
    lon = LON0 + theta / N / D2R
    return lon, lat


# ── 投影一致性 fixture ──
FIXTURE_POINTS = [
    ("Lisbon", -9.14, 38.72), ("Reykjavik", -21.9, 64.15), ("North Cape", 25.8, 71.17),
    ("Moscow", 37.6, 55.75), ("Baghdad", 44.4, 33.3), ("Cairo", 31.2, 30.0),
    ("Marrakesh", -8.0, 31.6), ("Jerusalem", 35.2, 31.8), ("Rome", 12.48, 41.9),
    ("Constantinople", 28.98, 41.01), ("Paris", 2.35, 48.86), ("London", -0.13, 51.51),
    ("Athens", 23.73, 37.98), ("Carthage", 10.32, 36.85), ("Vienna", 16.37, 48.21),
    ("Origin", 10.0, 30.0), ("BBOX SW", -25.0, 20.0), ("BBOX NE", 50.0, 72.0),
    ("BBOX NW", -25.0, 72.0), ("BBOX SE", 50.0, 20.0), ("Greenland tip", -43.5, 59.8),
]
FIXTURE_INVERSE = [
    (FRAME["x"], FRAME["y"]), (FRAME["x"] + FRAME["width"], FRAME["y"]),
    (FRAME["x"], FRAME["y"] + FRAME["height"]), (FRAME["x"] + FRAME["width"], FRAME["y"] + FRAME["height"]),
    (0.0, 0.0), (300.0, -2200.0), (-1234.5, -987.6),
]


def write_fixture() -> None:
    pts = []
    for name, lon, lat in FIXTURE_POINTS:
        x, y = project(lon, lat)
        pts.append({"name": name, "lon": lon, "lat": lat, "x": x, "y": y})
    inv = []
    for X, Y in FIXTURE_INVERSE:
        lon, lat = unproject(X, Y)
        inv.append({"x": X, "y": Y, "lon": lon, "lat": lat})
    doc = {
        "about": "scripts/geo/terrain.py 以 Python 重算的 Albers 投影；tests/unit/geo-projection-parity.test.mjs 用 projection.js 比對",
        "crs": "europa-albers-km",
        "params": {"R": R, "lon0": LON0, "lat0": LAT0, "lat1": LAT1, "lat2": LAT2},
        "project": pts,
        "unproject": inv,
    }
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[terrain] {FIXTURE.relative_to(ROOT)}（{len(pts)} 點正算、{len(inv)} 點反算）")


# ── 來源：SR_HR ──
def load_sr():
    tif = SR_DIR / "SR_HR.tif"
    tfw = SR_DIR / "SR_HR.tfw"
    if not tif.exists():
        sys.exit("[terrain] 找不到 SR_HR.tif；請先執行 node scripts/geo/fetch.mjs --extract ne-sr-hr")
    A, _, _, E, C0, F0 = (float(v) for v in tfw.read_text().split())  # 像素寬、旋轉、旋轉、像素高、左上像素中心 lon、lat
    Image.MAX_IMAGE_PIXELS = None  # 21600×10800，超過 Pillow 預設的炸彈門檻；來源檔已由 sha256 鎖定
    im = Image.open(tif)
    if im.mode != "L" or im.size != (21600, 10800):
        sys.exit(f"[terrain] SR_HR 格式不符：{im.mode} {im.size}")
    # 只保留需要的經緯度範圍（畫框反投影後約 51°W–78°E、19°N–74°N），外擴一些
    lon_min, lon_max, lat_min, lat_max = -60.0, 90.0, 12.0, 80.0
    c0 = int(math.floor((lon_min - C0) / A))
    c1 = int(math.ceil((lon_max - C0) / A)) + 1
    r0 = int(math.floor((lat_max - F0) / E))
    r1 = int(math.ceil((lat_min - F0) / E)) + 1
    arr = np.asarray(im.crop((c0, r0, c1, r1)), dtype=np.float32)
    # 回傳：陣列、以及「經緯度 → 陣列中的浮點像素座標」所需的參數
    return arr, (A, E, C0 + c0 * A, F0 + r0 * E)


def sample_sr(sr, geo, lon, lat):
    """雙線性取樣；lon/lat 為 numpy 陣列。"""
    A, E, C0, F0 = geo
    cx = (lon - C0) / A
    cy = (lat - F0) / E
    h, w = sr.shape
    cx = np.clip(cx, 0, w - 1.001)
    cy = np.clip(cy, 0, h - 1.001)
    x0 = np.floor(cx).astype(np.int32)
    y0 = np.floor(cy).astype(np.int32)
    fx = (cx - x0).astype(np.float32)
    fy = (cy - y0).astype(np.float32)
    a = sr[y0, x0]
    b = sr[y0, x0 + 1]
    c = sr[y0 + 1, x0]
    d = sr[y0 + 1, x0 + 1]
    top = a + (b - a) * fx
    bot = c + (d - c) * fx
    return top + (bot - top) * fy


# ── 海陸遮罩 ──
def load_polys(name):
    g = json.loads((ROOT / "data/basemap" / f"{name}.geojson").read_text(encoding="utf-8"))
    if g.get("crs") != "europa-albers-km":
        sys.exit(f"[terrain] data/basemap/{name}.geojson 的 crs 不符")
    out = []
    for f in g["features"]:
        geom = f["geometry"]
        if geom["type"] == "Polygon":
            out.append(geom["coordinates"])
        elif geom["type"] == "MultiPolygon":
            out.extend(geom["coordinates"])
    return out


def land_mask(land, lakes, x0, y0, kpp, w, h, ss=3):
    """回傳 float32 [h, w]，陸地 = 1、水 = 0；超取樣 ss 倍後以 BOX 縮小（抗鋸齒）。"""
    W, H = w * ss, h * ss
    k = kpp / ss
    img = Image.new("L", (W, H), 0)
    dr = ImageDraw.Draw(img)

    def pts(ring):
        return [((X - x0) / k, (Y - y0) / k) for X, Y in ring]

    # land.geojson 已依面積由大到小排序：先畫的大陸若有洞，洞裡的小島之後再補畫
    for poly in land:
        dr.polygon(pts(poly[0]), fill=255)
        for hole in poly[1:]:
            dr.polygon(pts(hole), fill=0)
    for poly in lakes:
        dr.polygon(pts(poly[0]), fill=0)
        for isl in poly[1:]:
            dr.polygon(pts(isl), fill=255)
    if ss > 1:
        img = img.resize((w, h), Image.Resampling.BOX)
    return np.asarray(img, dtype=np.float32) / 255.0


# ── 色調 ──
def hexrgb(s):
    s = s.lstrip("#")
    return np.array([int(s[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


PARCHMENT = hexrgb("#efe6d2")  # 陸地底色
UMBER = hexrgb("#9c8664")  # 陰影色（暖褐）
HIGHLIGHT = hexrgb("#faf6ea")  # 受光面
SEA = hexrgb("#c8d5d6")  # 海洋
SEA_COAST = hexrgb("#b9c9cb")  # 近岸略深
FLAT = 206.0  # SR_HR 平地／海面值
SHADOW_GAIN = 0.62  # 陰影強度（0–1）
LIGHT_GAIN = 0.55  # 受光強度
COAST_KM = 14.0  # 近岸色帶寬度（高斯半徑，km）


def colorize(shade, mask, kpp):
    """shade：SR_HR 取樣值；mask：陸地比例。回傳 uint8 RGB。"""
    s = (shade - FLAT) / FLAT  # 陰影 < 0、受光 > 0
    dark = np.clip(-s, 0, 1) ** 0.9 * SHADOW_GAIN
    light = np.clip(s * (FLAT / (255 - FLAT)), 0, 1) * LIGHT_GAIN
    land = PARCHMENT + (UMBER - PARCHMENT) * dark[..., None]
    land = land + (HIGHLIGHT - land) * light[..., None]

    # 近岸色帶：陸地遮罩模糊後，只作用在水面
    m_img = Image.fromarray((mask * 255).astype(np.uint8))
    blur = np.asarray(m_img.filter(ImageFilter.GaussianBlur(COAST_KM / kpp)), dtype=np.float32) / 255.0
    coast = np.clip(blur * 1.6, 0, 1) ** 0.8
    water = SEA + (SEA_COAST - SEA) * coast[..., None]

    rgb = water + (land - water) * mask[..., None]
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def render(sr, geo, land, lakes, x0, y0, kpp, w, h):
    """在地圖座標 (x0, y0) 起、每像素 kpp km 的 w×h 範圍內產生 RGB 與陸地遮罩。"""
    shade = np.empty((h, w), dtype=np.float32)
    xs = x0 + (np.arange(w, dtype=np.float64) + 0.5) * kpp
    band = 256
    for j0 in range(0, h, band):
        j1 = min(h, j0 + band)
        ys = y0 + (np.arange(j0, j1, dtype=np.float64) + 0.5) * kpp
        X, Y = np.meshgrid(xs, ys)
        lon, lat = unproject_np(X, Y)
        shade[j0:j1] = sample_sr(sr, geo, lon, lat)
    mask = land_mask(land, lakes, x0, y0, kpp, w, h)
    return colorize(shade, mask, kpp), mask


def save_webp(img, path, budget=None, q=86, qmin=40):
    """以 WebP 儲存；有預算時逐步降低品質直到符合。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    while True:
        img.save(path, "WEBP", quality=q, method=6)
        size = path.stat().st_size
        if budget is None or size <= budget or q <= qmin:
            return size, q
        q -= 4


def main():
    args = sys.argv[1:]
    write_fixture()
    if "--fixture-only" in args:
        return

    sr, geo = load_sr()
    land = load_polys("land")
    lakes = load_polys("lakes")
    print(f"[terrain] SR_HR 裁切 {sr.shape[1]}×{sr.shape[0]}；陸地 {len(land)}、湖泊 {len(lakes)} 個多邊形")
    OUT.mkdir(parents=True, exist_ok=True)

    fx, fy, fw, fh = FRAME["x"], FRAME["y"], FRAME["width"], FRAME["height"]

    # ── 總覽：以 2 倍解析度算（約 1.51 km/px，接近來源原生解析度），再縮小 ──
    OW = 2048
    OH = round(OW * fh / fw)  # 1718
    MW = 1024
    MH = round(MW * fh / fw)  # 859
    k2 = fw / (OW * 2)
    big, _ = render(sr, geo, land, lakes, fx, fy, k2, OW * 2, OH * 2)
    big_img = Image.fromarray(big, "RGB")
    ov = big_img.resize((OW, OH), Image.Resampling.LANCZOS)
    mob = big_img.resize((MW, MH), Image.Resampling.LANCZOS)
    s1, q1 = save_webp(ov, OUT / "overview.webp", 250 * 1024)
    s2, q2 = save_webp(mob, OUT / "overview-mobile.webp", 80 * 1024)
    print(f"[terrain] overview.webp {OW}×{OH} {s1 / 1024:.1f} KB (q{q1})；mobile {MW}×{MH} {s2 / 1024:.1f} KB (q{q2})")
    del big, big_img

    # ── 細節圖磚 ──
    levels = []
    for z, kpp, quality in [(1, 1.5, 84)]:
        span = TILE * kpp
        cols = math.ceil(fw / span)
        rows = math.ceil(fh / span)
        W, H = cols * TILE, rows * TILE
        rgb, mask = render(sr, geo, land, lakes, fx, fy, kpp, W, H)
        # 畫框外的像素設為透明（最後一欄／列會超出畫框；畫框外沒有海陸遮罩資料）
        alpha = np.zeros((H, W), dtype=np.uint8)
        ax = int(math.ceil(fw / kpp))
        ay = int(math.ceil(fh / kpp))
        alpha[:ay, :ax] = 255
        zdir = OUT / "t" / str(z)
        if zdir.exists():
            for p in sorted(zdir.rglob("*.webp")):
                p.unlink()
        tiles = []
        total = 0
        for ty in range(rows):
            for tx in range(cols):
                sl = (slice(ty * TILE, (ty + 1) * TILE), slice(tx * TILE, (tx + 1) * TILE))
                m = mask[sl] * (alpha[sl] > 0)
                if not (m > 0.01).any():
                    continue  # 與陸地不相交
                a = alpha[sl]
                if (a == 255).all():
                    tile = Image.fromarray(rgb[sl], "RGB")
                else:
                    tile = Image.fromarray(np.dstack([rgb[sl], a]), "RGBA")
                size, _ = save_webp(tile, zdir / str(tx) / f"{ty}.webp", q=quality)
                total += size
                tiles.append([tx, ty])
        print(f"[terrain] z{z}：{kpp} km/px，{cols}×{rows}，輸出 {len(tiles)} 塊，共 {total / 1024:.0f} KB")
        levels.append({"z": z, "kmPerPx": kpp, "cols": cols, "rows": rows, "tiles": tiles})
        del rgb, mask, alpha

    index = {
        "frame": FRAME,
        "overview": {"src": "overview.webp", "w": OW, "h": OH},
        "mobile": {"src": "overview-mobile.webp", "w": MW, "h": MH},
        "tileSize": TILE,
        "levels": levels,
        "source": "Natural Earth SR_HR 2.0.0 (public domain)；海陸遮罩：data/basemap/land.geojson − lakes.geojson",
    }
    (OUT / "index.json").write_text(json_dump(index) + "\n", encoding="utf-8")
    print(f"[terrain] ✓ {OUT.relative_to(ROOT)}/index.json")


def json_dump(doc):
    """兩格縮排，但圖磚座標 [x, y] 壓成一行。"""
    s = json.dumps(doc, ensure_ascii=False, indent=2)
    return re.sub(r"\[\s+(-?\d+),\s+(-?\d+)\s+\]", r"[\1, \2]", s)


if __name__ == "__main__":
    main()
