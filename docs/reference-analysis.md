# 原專案分析：江山時序（DeanChensj/jiangshan-map）

- 分析對象：<https://github.com/DeanChensj/jiangshan-map>，commit `f2dbc59a`（2026-11-30），GPL-3.0。
- 分析方式：三個唯讀的 Explore subagent 平行閱讀，分工如下：
  1. 前端執行期
  2. 資料、建置、CI
  3. Skill、API、內容模型與繁中化

  閱讀方式是透過 raw.githubusercontent.com 讀取原始檔，沒有 clone。
- 本文件的用途：決定哪些地方「直接借用」、哪些「改寫」、哪些「重新設計」或「不採用」。
- 檔名與行號以上述 commit 為準。

---

## 1. 前端執行期

### 1.1 地圖引擎

**整張地圖是手寫的單一 SVG，沒有用 Leaflet、MapLibre、D3、Canvas 或 WebGL。**

- `index.html` 宣告 `<svg id="atlas-svg">`，內部用固定順序的 `<g>` 圖層。由下而上：
  1. `#camera-rig > #grp-terrain`：暈渲圖片、細節圖磚、古海岸。
  2. `#grp-neighbors`、`#grp-provinces`。
  3. `#grp-polities`、`#grp-prefectures`。
  4. `#grp-rivers`、`#grp-ghost-diff`、`#grp-corridors`。
  5. 各標籤群組、`#grp-settlements`、`#grp-milestones`。
  6. `#grp-journey`、`#grp-genealogy`。
- **平移與縮放只改寫 SVG 的 `viewBox`**，相關函式是 `_commitStageTransform`、`_applyCamera`（`js/app.js:8091-8197`）。鏡頭飛行是 `_animateCameraTo`，650 ms，cubic ease-out。
- **效能手法**（`docs/camera-performance.md`）：
  - 地圖標籤用本機字型。
  - wheel、pan、pinch 輸入合併到同一個 animation frame 處理。
  - 移動停止 120 ms 後才排版標籤並做碰撞避讓；移動中拿掉標籤外框。
  - 快取 viewport 矩形。
  - 在縮放掃描測試中，FPS 中位數從 4.9 提升到 59.7。
- **投影**：`class MercatorProjector`（`js/app.js:74`），固定範圍 66–142°E、14–55°N，映射到 1000×700 的 SVG 單位。
  - `smoothRingToSvgPath` 用二次貝茲曲線把多邊形轉角磨圓。
  - 點擊判定在地理座標下做，並快取 bbox。
- **疆域切換**：
  - `_renderPolitiesAndPrefectures` 每次都清空並重建所有 path，沒有內插。
  - 新邊界直接出現；舊快照中有變動的外框畫進 `#grp-ghost-diff`，用 CSS `ghostFadeOut` 在 2.8 秒內淡出，再移除。
- **地形**：
  - 底圖是單張 `assets/terrain_relief.webp`（546 KB；手機版 99 KB）。
  - 放大超過 0.8 倍後，改載 Web-Mercator XYZ 圖磚（`assets/terrain/index.json` 只列出實際存在的圖磚）。
  - 圖磚載入方式：由中心往外載；載不到就退回較粗的層級；切換層級有遲滯；閒置時預取；Data Saver 或 2G/3G 時跳過。
  - 圖磚由 `scripts/build_terrain_tiles.py` 產生，資料來源是 Terrarium DEM，染成羊皮紙色調。
  - **圖磚能對齊，是因為地圖本身也是 Mercator。**
- **海岸與河流**：
  - 沒有獨立的海岸線圖層；政權外框就是海岸線，底下襯一層 `#ocean-bg`。
  - 河、湖、古海岸放在 `window.HYDRO_DATA`，每筆有 `appear`、`vanish`、`eraNames`，名稱和河道都可以隨時代改變。

### 1.2 程式組織與載入

- **沒有框架、沒有 ES modules、沒有打包工具。**
  - 每個檔案是一個 IIFE，把結果寫到全域變數。
  - 主體是 `app.js` 裡約 12k 行的 `HistoricalAtlasController`；其他功能檔以 mixin 方式掛上去（`_extendPrototype` 或 `window.__ATLAS_MIXINS`）。
- **腳本**全部 `defer`，依序是：`china_geo_data` → `atlas_boot` → `map_data` → `lore_core` → `app` → `atlas_search` → `atlas_api` → `atlas_track`。
- **快取失效**：`scripts/sync_version.js` 在網址加上 8 碼 SHA-256 雜湊（`?v=`）。延遲載入的 bundle 版本號放在 `data-v-*` 屬性。
- **延遲載入**：
  - 各朝代的快照分塊（`js/snapshots/<dynasty>.js`）需要時才載。
  - 完整快照 2.5 MB，在系譜或搜尋需要時才載。
  - 用 `requestIdleCallback` 預熱，網路受限時不預熱。
- **首屏**：
  - `<head>` 裡的 inline script 依深連結的種類，預先載入對應的模組。
  - 深連結啟動時先不載入暈渲圖，讓疆域先畫出來。
  - 沒有 service worker，只有 manifest。

### 1.3 時間軸

- 使用自製的 `div#scrubber-track role="slider"`，不是 `<input type=range>`。
- **刻度**：每個朝代占一段，長度依存續年數成比例，但至少 60 年；段內線性換算。時間軸本身也可以裁切與縮放。
- **年份對應快照**：`_resolvePhase` 依 `phases[{until, snap}]` 找出第一個 `year < until` 的快照。
- **沒有 0 年**：`jumpToYear` 遇到 0 時，依移動方向改成 ±1；顯示寫成「n BCE」。
- **鍵盤操作**：
  - ←/→：跳到上一個或下一個節點；加 Shift 一次移動 10 年。
  - Space：播放或暫停。
  - Home/End：跳到頭尾。
  - `/` 或 ⌘K：聚焦搜尋框。
  - Esc：關閉面板。
- **播放是事件驅動的**：在里程碑和快照邊界停留，不是逐年播放。

### 1.4 深連結 URL 協議

`_restoreFromQuery`（`js/atlas_api.js:1715`）支援的參數：

| 參數 | 意義 |
|---|---|
| `year` | 年份 |
| `place` | 地點；`,` 分隔路線上的各站，`;` 分隔多條路線 |
| `lng` / `lat` / `zoom` | 座標與縮放 |
| `center` | 鏡頭中心 |
| `person` | 人物；可用逗號分隔多人 |
| `event` / `journey` | 事件或行跡 |
| `stop` | 行跡站點 |
| `trace` | 系譜 |
| `polity` | 政權 |
| `hover` | 懸停高亮 |
| `q` | 搜尋字串 |
| `quiz=locate` | 測驗 |
| `terrain=0` | 關閉地形 |
| `layers` | 圖層開關 |
| `lang` | `en`、`zh-tw`、`zh` |
| `embed=1` | 嵌入模式；可搭配 `from`、`to`、`lock`、`autoplay` |

- **寫回網址**：`_urlStateParams` 一律寫 `year`，並依當下狀態寫 `event`+`stop`、`person`+`stop`，或 `polity`/`trace`。
- **只用 `replaceState`**，延遲 400 ms 才寫，播放或拖動時暫停寫入。
- **沒有 `popstate` 處理**，所以上一頁不會還原面板。
- 頁面內帶有上述參數的 `<a>` 連結，點擊時會被攔截，在頁內處理，不重新載入。

### 1.5 面板與互動

- **城市系譜**：`openGenealogyAt(lng,lat)` 會逐一走過每個朝代，對該朝代的政權與行政區做點包含判斷，再找出 175 km 內最近的聚落，最後補上相關事件。
- **人物行跡**：在 `js/atlas_person.js`。
  - 兩點之間畫二次弧，彎曲量為 `clamp(9, chord*0.165, 34)`。
  - 有 `via` 時用 Catmull-Rom 轉成三次曲線。
  - 有四種虛線樣式；「動畫」其實是鏡頭依序飛往各站。
- **戰役與事件劇情**：
  - 陣營寫在 `camps[{key, zh, en, color}]`。
  - 每一站有 `camp`、`fromCoord`、`via`、`prongs[]`（多路進攻）、`actors[]`。
  - 路段依所屬陣營著色。
- **懸停提示**：全站共用一個 `#hover-tip`。**內文裡沒有任何可點擊的術語連結。**

### 1.6 國際化

- 有三種語系：`zh`、`zh-tw`、`en`。**內容以簡體中文撰寫。**
- **英文**：`js/i18n_dict.js`（413 KB）的 `EN_LOCALE` 用中文字串當 key。長篇內容另有 `descEn` 之類的平行欄位。
- **繁中**：`js/zh_hant.js` 在執行期做簡轉繁，內容是 OpenCC 字表加約 777 條片語覆寫。`_applyZhHantDom` 走訪 DOM 逐一轉換，並保留原本的簡體文字，以便切換回去。

### 1.7 效能預算

- **`scripts/perf_budget.js`**：
  - 把首屏所有非 async script 加總，計算 gzip-9 的大小，上限約 357 KB。
  - 以 ratchet 方式運作，保留 10 KB 餘裕。
  - 延遲載入的 bundle 只記錄、不強制。
- **沒有時間型（ms）的預算。**
- **手機斷點**：900、640、520 px，並搭配 `hover: none` 和 `prefers-reduced-motion`。

### 1.8 搜尋

- **沒有預先建好的索引**：第一次使用時，才在記憶體中建立一個陣列，然後線性掃描並計分。
- 結果依類型分組：政權、人物／年代、地理、事件。
- 輸入的繁體會先轉成簡體再比對。
- 事件的拼音是預先算好的（`event_pinyin.js`，由 pinyin-pro 產生）。

---

## 2. 資料、建置與 CI

### 2.1 疆域快照

**檔案位置**：`data/atlas/<group>/<snapshotKey>.geojson`。內容是一個 FeatureCollection，另外附帶三個欄位：
- `license`
- `snapshot`：含 `caption`、`note`、`polities`、`regions`、`prefectures`
- `features`

**每個 feature 的欄位**：
- `id`：中文名，例如「宋」。
- `properties.title`、`tint`。
- `role`：`main`、`rival`、`protectorate`、`neighbor` 之一。
- `anchor`：標籤位置。

**跨快照共用 feature**：寫成 `"s_beisong_a0/辽"` 這種形式，引用另一個快照的 feature。

**年份區間不在 GeoJSON 裡**，而是寫在 `js/map_data.js` 的 `DYNASTY_DATA[].phases[{until, snap}]`。

**`scripts/build_atlas.js`**（零依賴）的處理步驟：
1. 正規化幾何。
2. 小數超過兩位就報錯；建置時不做簡化。
3. 量化，`SCALE=100`。
4. delta 編碼加 zigzag VLQ，用 64 字元的字母表。
5. 只對完全相同的環和完全相同的 feature 去重。
6. 輸出開機用 bundle、各朝代分塊，以及完整 bundle。
7. 執行期用 getter 延遲解碼。
8. 加 `--check` 時，只比對輸出是否最新。

**資料來源**：
- 政權外框以 historical-basemaps（GPL-3.0）為起點，再依史籍手工重繪。
- 郡、州、府來自 CHGIS 與 Hartwell，**不適用 GPL**：僅限非商業使用，且不得再分發。
- 原專案沒有記錄每個 feature 的來源。

### 2.2 出處系統

- **`data/sources/works.json`**：`id → {zh, en?, kind: primary|secondary|dataset|web, url?}`。目前有 53 部著作。
- **紀錄檔**：key 的形式是 `milestone:<dyn>:<year>`、`event:<id>`、`journey:<key>:<year>`、`person:<key>`，value 是 `{w, loc, url?, note?}` 的陣列。
- **`baseline.json`**：記錄 1068 筆還沒有出處的紀錄。這是只能減少的 ratchet。
- **`audit_sources.js`** 檢查：
  - id 格式。
  - 引用的著作是否存在。
  - 只允許 `w`、`loc`、`note`、`url` 四個欄位。
  - key 是否對得到紀錄。
  - 不在 baseline 的紀錄必須有出處。
  - 檔案是否為標準格式。
  - 產生的 `js/milestone_sources.js` 是否為最新。

  `--check` 遇到錯誤就以 exit 1 結束。
- **`check_sources.js`**（要連網，只在本機跑）：抓取 URL，核對卷數、章名、年號日期。這些規則都綁定中國史料。
- **沒有「未查證」狀態**，只有書面規定「AI 產生的引用必須由人逐一核對」。
- **UI 呈現**：只在中文語系、只在選中的里程碑下方顯示「據《資治通鑑》卷218…」；最多列兩筆，其餘放進 tooltip。

### 2.3 拓撲稽核與修補

- **`audit_topology.js`**：
  - 對 bbox 相鄰的主要政權兩兩比對：取每個頂點和每條邊的中點做取樣。
  - 落在對方內部的點算「重疊」；落在對方外、但距離邊界 0.04° 內的點算「縫隙」。
  - 以 ratchet 基準控管：快照變差不行，變好但沒有更新基準也不行。
- **`repair_topology.js`**：
  - 依主次順序，把較次要政權的頂點吸附到較主要政權的邊界上，並去除尖刺。
  - 有以下情況時，就凍結該 feature 不修：會讓其他快照變差、面積變動超過 3%、修改帶寬度超過約 6 km。
- **`topology_raster.js`**：掃描線柵格化，加上可分離的膨脹與侵蝕運算。

### 2.4 測試、CI 與部署

- **測試**：
  - `scripts/validate_atlas.js` 把前端 bundle 載入 Node 的 `vm` 沙箱，用假的 `window` 直接測 controller。
  - 測試套件很大（100–230 KB），而且寫死了中國史實。
  - 沒有用 Playwright。版面檢查只有 `audit_layout.js`，用 Chrome `--dump-dom` 在三種尺寸下檢查。
- **CI**（`ci.yml`，Node 20）依序執行：
  1. 搜尋測試
  2. `build_atlas --check`
  3. 拓撲檢查
  4. 府級檢查
  5. 出處檢查
  6. 專題頁檢查
  7. 專題頁稽核
  8. Worker 測試
  9. 效能預算
  10. 版面檢查
  11. 完整驗證
- **沒有根目錄的 `package.json`。**
- **部署**（`deploy-pages.yml`）：產生專題頁，然後 rsync 到 `_site`；建置好的 JS bundle 是 commit 在 repo 裡的。
- **靜態專題頁**：在建置時產生 `topics/*.html`（朝代、劇情、行跡、人物、地點），同時更新 `sitemap.xml` 和 `llms.txt`。`BASE_URL` 和 `LASTMOD` 是寫死的。

---

## 3. Skill、API 與內容模型

### 3.1 jiangshan-atlas skill

**SKILL.md 的流程**：
1. **先考據**：把問題轉成整數年份和地點。要處理的情況包括：同名異地、去掉動作字、年份超出範圍時夾到邊界。
2. **組 URL**：組好後用 `--inspect` 驗證。
3. **截圖（選擇性）**：只在需要時才截。

**`jiangshan.py`**：
- 有本機 checkout 時，用 `node -e` 把網站的 JS 載入 `vm` 沙箱，呼叫 `ctrl.inspect()`。
- 沒有 checkout 時，用 headless Chrome `--dump-dom` 取得頁面中的 `<script id="atlas-inspect-json">`。

### 3.2 MCP 與瀏覽器 API

- **`scripts/mcp_server.js`**：零依賴，透過 stdio 走 JSON-RPC 2.0。提供三個工具：`inspect_place`、`inspect_person`、`search_atlas`。
- **`window.atlasAPI`**：`locate`、`resolvePlace`、`inspect`、`openPerson`、`search`。
- **WebMCP**：用 `navigator.modelContext.registerTool` 註冊三個工具。
- **`llms.txt`**：雙語簡介、針對 AI 搜尋的問答、URL 協議，以及上述三種整合方式。
- **`geojson/jiangshan-locate.js`**：一個 UMD 函式庫，對匯出的 GeoJSON 做點包含判斷。

### 3.3 內容模型

所有內容都是 JS 全域變數，以簡體中文為主，英文放平行欄位。

| 內容 | 位置與欄位 |
|---|---|
| 里程碑 | `{year, headline, site, coord, persons[]}` |
| 地標事件 | `{id:"xihan:-100", year, coord, site, zh, en, persons[]}`（共 877 筆，id 永久不變） |
| 行跡 | `{key, color, stops[{year, coord, via, ancientZh, modernZh, titleZh, descZh, quoteZh}]}` |
| 劇情 | `{camps[], stops[{camp, actors[], fromCoord, prongs[]}]}` |
| 人物 | `PERSON_PROFILES{key, zh, en, span, spanUnknown, aliases}` |

**交叉引用**只有兩種：
1. 紀錄上的 id 陣列，例如 `persons[]`、`actors[].key`。
2. `tokens` 子字串比對，再用 regex 排除只出現在背景敘述中的提及。

**內文沒有任何標記語法**，也沒有概念詞彙表、先修閱讀或內文小卡。

### 3.4 繁中化的經驗

原專案的繁中化經驗記錄在 `docs/zh-hant-worklog.md` 和 `docs/zh-hant-changes.md`。

**稽核做法**：抽出 12,181 條字串，和 OpenCC `s2tw` 的結果比對，找出 366 處差異；再人工逐一檢查 178 個「一簡對多繁」的字。

**踩過的坑**：
- **短詞誤吃長句**：例如「重大历史」中的「大历」被轉成「大曆」。修法是加入更長的片語覆寫，讓長片語優先比對。
- **並、併、并的選擇**：一般用「並」；表示兼併時用「併」；地名「并州」保留「并」。
- **專有名詞**：于謙不可轉成「於謙」；年號要保留原字。

**策略與限制**：
- 只用台灣用語（互動式、搜尋、連結、西元）。
- 只做等長替換，避免搜尋結果的高亮位置錯位。
- 沒有持續執行的譯名 lint；稽核是一次性的。

### 3.5 其他功能

- **語音導覽**：Web Speech API，不需要後端。
- **測驗**：最多 20 回合；依距離計分，80 km 內得 20 分；不需要後端。
- **意見回饋**：Cloudflare Worker 加 D1，所有留言先經人工審核。
- **統計**：Workers Analytics Engine，遵守 DNT 和 GPC。

---

## 4. 借用、改寫、重新設計對照表

### 4.1 直接借用（保留原版權宣告，並註明修改）

| 項目 | 借用方式 |
|---|---|
| SVG 圖層與 viewBox 相機、輸入合併到同一個 animation frame、移動停止後才排標籤 | 概念與部分程式碼，改寫成 ES module |
| 快照切換與 ghost diff 淡出 | 概念 |
| 幾何編碼：量化、delta 加 VLQ、延遲解碼、分塊 | 演算法；量化改在投影後的公尺座標上做 |
| `audit_topology`、`repair_topology`、`topology_raster` | 演算法，容差改用公尺 |
| `perf_budget` 的 ratchet 機制 | 機制；計算範圍改成 ES module 圖 |
| 出處系統的骨架：works 登錄、key 對應、ratchet、CI 擋缺漏 | 機制；擴充查核狀態 |
| URL 協議的文法、只在使用者互動後才寫回網址 | 文法；補上 `entity` 參數和 `popstate` 處理 |
| 行跡的弧線與 Catmull-Rom、陣營與多路進攻（`camps`/`prongs`）的 schema | schema 與繪製演算法 |
| SKILL.md 的「先考據、再組 URL、再 inspect」流程；stdio MCP；`window.*API` 加 WebMCP | 流程與介面形狀 |
| 依距離計分的測驗 | 機制 |
| 手機斷點、底部抽屜 | 版面策略 |

### 4.2 改寫

| 項目 | 改寫方向 |
|---|---|
| 程式組織 | IIFE 全域變數 → 原生 ES modules；`core/` 不碰 DOM，讓 Node 測試、CLI、MCP 可以直接匯入 |
| 快取失效 | `?v=` → 建置時產生帶雜湊的 import map 加 `modulepreload` |
| 測試 | `vm` 沙箱 → 純模組的 `node --test`，加 Playwright 端對端測試 |
| 靜態專題頁 | BASE_URL 改由設定檔提供；只在建置時產生，不 commit 進 repo |
| 搜尋 | 拼音與年號解析 → 去除變音符號，加上多語外語名比對（Wien / Vienna / 維也納） |
| 時間軸刻度 | 依朝代分段 → 依時代分段（歐洲同時存在多個政權，無法用單一朝代切分） |

### 4.3 重新設計

| 項目 | 原因 |
|---|---|
| 投影：Mercator → Albers 等積圓錐 | 在歐洲的緯度，Mercator 嚴重放大北方 |
| 地形：XYZ 圖磚 → 投影座標下的圖片與圖磚 | 換了投影，原本的圖磚就對不齊 |
| 內容資料：JS 字面量 → 每個實體一個 JSON 檔，加 schema | 方便多人平行撰寫、驗證，以及拆分延遲載入 |
| 內文連結：無 → `[[id\|文字]]`、小卡、補課區塊、詞彙表、先修 | 這是本專案的核心需求；歐洲人名同名太多，子字串比對不可行 |
| 出處查核：書面規定 → 證據先行、查核檔獨立存放、hook 強制寫入路徑、寫入帳本比對 | 由 LLM agent 撰寫時，必須在結構上保證查核者 ≠ 作者 |
| 國際化：以中文字串為 key → 語言中立的 key | 內容以繁中為主，英文為輔 |

### 4.4 不採用

| 項目 | 原因 |
|---|---|
| 執行期 OpenCC 簡轉繁 | 直接用台灣繁中撰寫；把原專案的經驗轉成持續執行的 lint |
| 拼音搜尋（pinyin-pro） | 不適用於歐洲人名、地名 |
| CHGIS 府級圖層 | 授權不相容，而且與歐洲無關 |
| 意見回饋與統計 Worker | MVP 不需要後端；糾錯改用 GitHub Issue 表單 |
| 語音導覽 | 延後，不在 MVP 範圍 |

---

## 5. 授權與署名

- 原專案程式碼採 **GPL-3.0**。只要借用任何程式碼，本專案也必須採 GPL-3.0，所以本專案整體採用 GPL-3.0。
- **原專案 README 的請求**：
  1. 用 GitHub 的 Fork 建立 repo。
  2. 保留指向上游的可見連結。
  3. 聲明本站是第三方或衍生專案。
- **本專案的做法**：
  - 第 1 點：經審核決定維持獨立 repo，因為內容是歐洲史，和上游完全不同。
  - 第 2、3 點：照辦。README 和網站頁尾都放上游連結和「非官方衍生專案」字樣。
- 借用的檔案依 GPL §5 標示修改，例如：`Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.`
