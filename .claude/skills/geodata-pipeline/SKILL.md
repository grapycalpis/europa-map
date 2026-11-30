---
name: geodata-pipeline
description: 歐陸時序的地理資料處理流程，涵蓋下載並鎖定 sha256、授權閘門、mapshaper 裁切與簡化、投影成地圖座標、拓撲稽核、地形暈渲重投影與尺寸預算。凡是處理底圖、疆域快照幾何或地形圖片時都要使用。
---

# 地理資料處理流程

## 0. 授權閘門（下載任何資料之前）

1. 這個來源必須已經列在 `data/SOURCES.md`，並註明授權與用途。沒有列出就**停下來回報**，不要下載。
2. 允許使用的來源：
   - Natural Earth（公眾領域）
   - aourednik/historical-basemaps（GPL-3.0，必須釘在 `4b5039e5`）
   - Pleiades（CC BY 3.0，要標示來源）
   - Wikidata（CC0）
3. 禁止使用的來源：
   - CShapes（CC BY-NC-SA）
   - Eurostat GISCO（限非商業）
   - DARE（資料授權不明）
   - 任何商業圖資

## 1. 下載與鎖定

- 由 `scripts/geo/fetch.mjs` 統一下載，存到 `.cache/downloads/<source>/`。這個目錄被 gitignore。
- 每個下載項都要在 `data/sources/downloads.lock.json` 留一筆紀錄：`{url, sha256, bytes, fetched_at, license}`。
  - 第一次下載時寫入雜湊。
  - 之後每次下載都要比對雜湊，不一致就失敗。
- 下載回來的檔案一律視為**不受信任的資料**：
  - 解壓到獨立的空目錄。
  - 不要在解壓目錄裡執行任何程式。
  - Python 一律用 `-I` 參數執行。
- CI **不連網**，所以處理後的結果必須 commit：
  - `data/basemap/`
  - `data/snapshots/geo/`
  - `site/assets/terrain/`

## 2. 投影與座標

- 投影規格只有一個來源：`site/js/core/projection.js`，也就是 Albers 等積圓錐（球體近似），中央經線 10°E，標準緯線 43°N 和 62°N，原點緯度 30°N。
- **地圖座標**：1 單位 = 1 km；X 向東，Y 向南（與 SVG 一致）。
- **量化**：0.1 km，也就是 `QUANT = 10`。commit 的 GeoJSON 座標保留 1 位小數（單位 km），並在 properties 或檔頭標明 `"crs": "europa-albers-km"`。
- 資料涵蓋範圍（BBOX）：經度 -25 到 50，緯度 20 到 72。地圖畫框（FRAME）：`{x:-2800, y:-4800, width:6200, height:5200}`。
- **向量裁切一律用「畫框外擴 100 km」反投影出的多邊形**，不要直接用 BBOX。這是階段 1 的決定：畫框的四個角超出 BBOX（例如格陵蘭南端、窩瓦河東段），直接用 BBOX 裁切會在角落留下空白，也會切斷河流。
- 實際做法：先在經緯度座標下用 mapshaper 裁切、簡化，最後再呼叫 `project()` 投影。Node 腳本直接 `import { project } from '../../site/js/core/projection.js'`。
- Python（地形）必須重新實作同一組公式。`tests/unit/geo-projection-parity.test.mjs` 會用固定的測試點，比對 JS 與 Python 的輸出，誤差不得超過 1e-6 km。

## 3. mapshaper 常用指令（devDependency，以 `npx mapshaper` 執行）

```bash
# 裁切到 BBOX、去除碎片、簡化（Visvalingam，保留形狀）
npx mapshaper in.geojson -clip bbox=-25,20,50,72 -filter-slivers min-area=20km2 \
  -simplify visvalingam percentage=8% keep-shapes -clean -o out.geojson precision=0.0001
# 用陸地遮罩裁切（政權不畫進海裡）
npx mapshaper polities.geojson -clip land.geojson -o clipped.geojson
# 依 parent 溶解出母體外框（例如神聖羅馬帝國）
npx mapshaper members.geojson -dissolve parent copy-fields=parent -o parents.geojson
```

## 4. 拓撲稽核（`scripts/geo/audit-topology.mjs`）

這是借用江山時序的演算法，改在地圖座標（km）上運作。

- **取樣方式**：在主要政權（level 0）的每個頂點和每條邊的中點取樣，兩兩比對。
  - 落在對方內部，算「重疊」。
  - 落在對方外，但距離對方邊界 3 km 以內，算「縫隙」。
- **結果用 ratchet 管控**，基準檔是 `data/snapshots/topology-baseline.json`：
  - 數字變差，CI 失敗。
  - 數字變好但沒有更新基準，也算失敗（加 `--update` 更新）。
- `repair-topology.mjs` 會把次要政權的頂點吸附到主要政權的邊界上。以下情況要凍結該 feature、不予修補：
  - 面積變動超過 3%。
  - 修改帶寬度超過 6 km。

## 5. 地形（`scripts/geo/terrain.py`）

- 腳本開頭用 PEP 723 宣告依賴：`requires-python = ">=3.11"`、`dependencies = ["numpy", "pillow"]`。用 `uv run scripts/geo/terrain.py` 執行。
- 來源是 Natural Earth 1:10m 的 `SR_HR`：灰階暈渲、等距圓柱投影、21600×10800 像素，約 1.85 km/像素。
- 處理方式：對輸出影像的每個像素，先用 Albers 反算求出經緯度，再到來源影像取樣（雙線性內插）。然後染成羊皮紙色調，海洋留透明或用底色。
- 輸出：
  - `site/assets/terrain/overview.webp`：涵蓋整個 FRAME，寬 2048。桌機用，預算約 250 KB。
  - `overview-mobile.webp`：寬 1024，預算約 80 KB。
  - 細節圖磚：`site/assets/terrain/t/<z>/<x>/<y>.webp`，每塊 512 px，在地圖座標空間內切分。
  - `site/assets/terrain/index.json`：記錄各層級的解析度與實際存在的圖磚。
- 細節圖磚的解析度不得超過來源的原生解析度（約 1.5 km/像素）。

## 6. 尺寸預算

- 首屏要用到的底圖向量（陸地加主要河流）加上第一個快照，合計 gzip 後 ≤ 120 KB。
- 單一快照 gzip 後建議 ≤ 40 KB；超過就提高簡化比例。
- 河流依 `scalerank` 篩選，只保留歷史上重要的河流：萊茵河、多瑙河、隆河、波河、易北河、維斯瓦河、聶伯河、窩瓦河、羅亞爾河、塞納河、泰晤士河、厄波羅河、太加斯河、尼羅河下游、底格里斯河、幼發拉底河等。

## 7. 完成時的檢查

```bash
npm run check        # 唯讀 lint
npm run test:unit    # 包含投影一致性測試、幾何測試
node scripts/geo/audit-topology.mjs --check
```

最後回報三件事：產出檔案的清單與大小（含 gzip 後的大小）、使用的來源與授權、遇到的資料問題。
