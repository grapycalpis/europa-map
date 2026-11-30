# 歐陸時序 · Chronicles of Europa — 專案計畫

> 狀態：2026-11-30 經審核通過。本文件是階段 0 的產出，也是之後各階段的依據；變更時直接修改本檔並在 commit 訊息說明。

## 背景

要做的是江山時序（DeanChensj/jiangshan-map，GPL-3.0）的歐洲版：一個以時間軸驅動的歐洲加地中海歷史互動地圖。介面以台灣繁體中文為主、英文為輔。原專案沒有的「補課」系統是這次的核心：內文裡每個人名、戰役、條約、政權、地名、概念都能點開延伸學習。

**目前狀態**：
- repo 是空的（`main` 還沒有任何 commit，remote 是 `grapycalpis/europa-map`）。
- 工具：有 `brew`、`uv`、`python3` 3.9、`git`；**沒有 node 和 gh**。

**已完成的研究**：
- 三個 Explore agent 平行讀完原專案：前端、資料與建置及 CI、skill/API/內容模型。
- 一個 Plan agent 審查過計畫草稿；它指出的問題都已修正進本版。
- 資料來源授權已逐一查證。
- Wikidata 與 Open Library 的 API 已實測可用。

---

## 1. 原專案分析摘要（之後展開成 `docs/reference-analysis.md`）

| 元件 | 原專案做法 | 處理 | 理由 |
|---|---|---|---|
| 地圖引擎 | 手寫 SVG，固定 `<g>` 圖層，viewBox 相機；輸入批次化、移動停下後才排標籤，實測約 60 FPS | **借用並改寫** | 不依賴任何引擎，效能已驗證 |
| 投影 | 固定範圍的 Mercator | **重設計** | 在 35–70°N，Mercator 把北歐放大約 2 倍 |
| 地形 | 單張 webp，加上 Web-Mercator XYZ 圖磚 | **重設計**；暈渲腳本借用 | 換了投影，圖磚就對不齊 |
| 疆域切換 | phase → snapshot；新邊界直接換上，舊邊界 2.8 秒淡出 | **借用** | 簡單、可靠 |
| 幾何編碼 | 量化、delta + VLQ、環去重、延遲解碼、分塊載入 | **借用** | 零依賴，傳輸量小 |
| 拓撲稽核與修補 | 點取樣找重疊與縫隙，加 ratchet 基準 | **借用** | 改在投影後的公尺座標上做，容差自然變成公尺 |
| 程式組織 | IIFE 全域變數，12k 行的單一 class | **改寫** | 改用原生 ES modules；`core/` 不碰 DOM，Node 可以直接匯入 |
| 內容資料 | 大型 JS 字面量，簡體為主 | **重設計** | 每個實體一個 JSON 檔，加 schema 和建置步驟 |
| 繁中 | 執行期 OpenCC 轉換，加約 777 條人工片語 | **不採用** | 直接用台灣繁中撰寫；把原專案踩過的坑轉成 lint 規則 |
| 內文連結 | 沒有標記；人物靠 `tokens` 子字串比對 | **全新設計** | 歐洲人名高度同名（Charles、Louis），子字串比對不可行 |
| 出處 | `works.json` 加 `{w, loc, url, note}`、baseline ratchet | **借用並擴充** | 加上證據先行、獨立查核檔、不可偽造的查核者身分 |
| URL 協議 | `year/place/person/event/stop/polity/lang`，只用 `replaceState` | **借用** | 補上 `entity`、pushState 與 popstate、BASE 相對路徑 |
| 行跡與戰役路線 | 二次弧或 Catmull-Rom、`camps`、`prongs` | **借用** | 陣營從兩方推廣為 N 方 |
| Skill / MCP / API | 「先考據再組 URL」流程、stdio MCP、`window.atlasAPI` 加 WebMCP | **借用流程，改寫實作** | 原 CLI 要把整包前端 JS 塞進 `vm` 沙箱，太脆弱；改成直接匯入純模組 |
| perf_budget / sync_version | 首屏 gzip ratchet；`?v=` 雜湊 | **借用並改寫** | ES modules 改用建置時產生的 import map（帶雜湊）加 `modulepreload` |
| 靜態專題頁 | 建置時產生 HTML 與 sitemap | **改寫** | BASE_URL 改由設定檔提供 |
| 測驗 | 依距離計分的找地點遊戲 | **借用** | 不需要後端 |
| 語音導覽 | Web Speech 朗讀 | **延後** | 不在 MVP 範圍 |
| 意見回饋與統計 Worker | Cloudflare Worker 加 D1 | **不採用** | MVP 用 GitHub Issue 表單 |

**授權**：會借用原專案程式碼，所以本專案採 **GPL-3.0**。
- README 註明「改作自江山時序」，網站頁尾放上可見的上游連結，並聲明本站是非官方的衍生專案。
- 借用的每個檔案保留原版權宣告，另加「modified for europa-map, 2026-12」（GPL §5）。
- 借用來源釘在上游的特定 commit，並記錄在 SOURCES.md。

---

## 2. 關鍵決策

1. **起點維持西元前 509 年**，理由有四：
   - 羅馬共和建立和克里斯提尼改革（前 508/507 年）同時發生，是歐洲政治傳統兩大源頭的共同起點。
   - 波希戰爭可以完整收錄。
   - 上游底圖剛好有 -500 年的快照。
   - 更早的時期，底圖大多是考古文化區而不是政權，史料也稀少。
   - 古風希臘與腓尼基殖民日後可以做成「序章」專題頁。
2. **時間表示**：
   - `time.start` / `time.end` 是所有 type 唯一的年份來源。人物的生卒年、政權的存續期間都用這兩個欄位，`detail` 裡不再重複。
   - 年份是歷史紀年：西元前用負數，**沒有 0 年**。
   - 精確日期存成 `{y, m, d, calendar: julian|gregorian}`，其中 `y` 也用歷史紀年，**不用 ISO 字串**（ISO 用的是天文紀年，坎尼會寫成 -0215）。
   - 跨曆法的事件同時顯示兩種日期，例如十月革命。
3. **投影**：Albers 等積圓錐投影（ESRI:102013 Europe Albers：中央經線 10°E，標準緯線 43°N/62°N，原點緯度 30°N）。
   - 涵蓋範圍是 25°W–50°E、20°N–72°N。
   - **在建置時就把幾何投影好**，存成整數座標。瀏覽器不必在執行期投影約十萬個頂點。
   - 瀏覽器只需要「螢幕位置 ↔ 經緯度」的換算，用於指標與座標輸入。
   - 拓撲容差直接用公尺計。
4. **前端**：
   - 沿用原專案的 SVG 圖層與相機。
   - 改用原生 ES modules，不用打包工具；建置時產生帶雜湊的 import map 和 `modulepreload`，解決快取不一致與請求瀑布。
   - **執行期零依賴**，只用系統字型。
5. **工具鏈**：
   - Node 26（2026 年 10 月起為 Active LTS），用 `brew install node` 安裝；不是 keg-only，裝完就在 PATH 上。CI 也用 26。
   - Python 腳本用 PEP 723 寫 `requires-python >= 3.11`，讓 `uv run` 自動抓新版直譯器，不用系統的 3.9。
   - 只有三個 devDependency：

   | 套件 | 授權 | 用途 | 為何用函式庫 |
   |---|---|---|---|
   | `mapshaper` | MPL-2.0 | 裁切、陸地遮罩、簡化、溶解 | 自己寫容易出錯；原專案靠手工編修，所以不需要 |
   | `@playwright/test` | Apache-2.0 | QA | 原專案只用 `--dump-dom`，不能測互動 |
   | `opencc-js` | MIT + Apache-2.0 | 建置時取得簡繁字表，給 lint 用 | 不打包進網站 |

6. **資料流**（實作時調整：`site/` 是前端原始碼、直接上線；建置產物整包輸出到 `dist/`）：
   - 原始碼放 `data/` 與 `site/`。
   - `npm run build` 把 `site/` 複製到 `dist/`，產生 `dist/data/*`，並注入 import map。`dist/` 被 gitignore。
   - 下載快取放 `.cache/downloads/`，被 gitignore；下載網址和 sha256 鎖在 `data/sources/downloads.lock.json`。
   - 處理過的幾何和地形圖會 commit，所以 **CI 不需要連網**。
   - lint 和 `--check` 一律不寫檔。
   - subagent 只跑唯讀的 `npm run check`。需要預覽時，建置到自己的私有目錄：`node scripts/build/build.mjs --out .cache/build-<agent>`。只有主 session 會寫入 `dist/`。
7. **部署路徑**：GitHub Pages 的網址是 `/europa-map/`。
   - 所有站內連結都是相對於 BASE 的相對路徑。
   - `npm run serve` 在本機也用 `/europa-map/` 前綴，讓開發環境和正式環境的路徑一樣。

---

## 3. 目錄結構（多人同時寫入的資料，一律「一筆一檔」）

```
europa-map/
├─ CLAUDE.md  README.md（繁中）  README.en.md  LICENSE  package.json  site.config.json（BASE_URL 等）
├─ .claude/settings.json            # hooks：路徑守衛 + 寫入帳本（見 §9）
├─ .claude/hooks/guard-paths.mjs  ledger.mjs
├─ .claude/skills/<6 個>/SKILL.md
├─ .claude/agents/<12 個>.md
├─ skills/europa-atlas/             # 階段 5，給終端 LLM 用
├─ docs/ reference-analysis.md  PLAN.md  TASKS.md  url-protocol.md  audit/
├─ data/
│  ├─ SOURCES.md
│  ├─ entities/<type>/<id>.json     # 單一真實來源；status: stub|draft|ready
│  ├─ checks/<entity-id>.json       # 查核結果，只有查核 agent 能寫
│  ├─ inbox/<agent>/<id>.json       # 跨時代的實體請求，一個請求一個檔
│  ├─ snapshots/meta/<snap>.json    # 年份、from/to、說明（index 由建置產生）
│  ├─ snapshots/maps/<snap>.json    # 上游 NAME → 政權對應，由該時代的 historian 擁有
│  ├─ snapshots/geo/<snap>.geojson  # 已投影、已清理的幾何
│  ├─ basemap/  sources/works/<id>.json  sources/downloads.lock.json
│  ├─ glossary/zh-tw.json  mainland-terms.json   # 只有 zh-tw-editor 能寫
│  ├─ ledger/writes.jsonl           # hook 自動附加的寫入紀錄
│  └─ cache/wikidata.json           # 只有 resolver 能寫
├─ scripts/ build/  geo/  lint/  audit/  report/  wikidata/  perf-budget.mjs  sync-version.mjs  serve.mjs  mcp-server.mjs
├─ tests/ unit/*.test.mjs  e2e/*.spec.mjs
├─ site/ index.html  css/  js/core/（不碰 DOM）  js/ui/  assets/  data/（建置產物）
└─ .github/ workflows/ci.yml  deploy-pages.yml  ISSUE_TEMPLATE/data-error.yml
```

---

## 4. 資料 schema

### 4.1 實體（`data/entities/<type>/<id>.json`；type 為 person、battle、event、treaty、polity、place、concept）

```jsonc
{
  "id": "battle-of-waterloo", "type": "battle", "status": "ready",
  "name": { "zh": "滑鐵盧戰役", "en": "Battle of Waterloo", "orig": [{ "lang": "fr", "text": "Bataille de Waterloo" }] },
  "aliases": { "zh": ["滑鐵盧之役"], "en": ["Battle of Mont-Saint-Jean"] },
  "wikidata": "Q48314",              // 由 entity-linker 查詢填入；historian 不手打 QID
  "time": { "start": 1815, "end": 1815, "date": { "y": 1815, "m": 6, "d": 18, "calendar": "gregorian" }, "approx": false },
  "geo": { "coord": [4.41, 50.68], "place": "waterloo" },
  "summary": { "zh": "…", "en": "選填" },
  "related": ["napoleon", "duke-of-wellington"],
  "detail": { /* 依 type 而定 */ },
  "sources": [{ "id": "s1", "work": "chandler-1966", "loc": "ch. 106, pp. 1064–1093", "claim": "日期、交戰方",
                "evidence": { "url": "https://…", "quote": "≤25 字原文摘錄" } }],
  "provenance": { "authored_by": "historian-modern" }
}
```

**各 type 的 `detail`**：
- **person**：
  - `roles[{title, polity, from, to}]`
  - 選填 `journey{title, color, stops[{time, coord, place, title, desc, via?, sources[]}]}`
- **place**：
  - `genealogy[{from, to, name_orig, lang, name_zh, polity, status, note, sources[]}]`
  - `modern{country, name_local}`
- **event / battle / treaty**（**MVP 的 60 個事件全部要有 `lesson`**）：
  - `level: major|minor`
  - `lesson{prereq[{id, why}]（≥1）, background, course?, consequences, key_people[]（≥1）}`
  - 字數下限：major 至少 150 字，minor 至少 60 字。
  - battle 另有：`sides[{key, label, polities, commanders, color}]`、`routes[{side, kind, path, prongs?, label}]`、`outcome`。
  - treaty 另有：`parties`、`terms`。
- **polity**：`capitals`、`predecessors`、`successors`、`parent`、`tint`。
- **concept**：`category`、`body`、`see_also`。

**富文本欄位清單**：schema 裡標記 `x-prose: true` 的欄位，lint 與報告會自動全部掃到。
- `summary.*`
- `lesson.background`、`lesson.course`、`lesson.consequences`、`lesson.prereq[].why`
- `journey.stops[].desc`、`genealogy[].note`
- `concept.body`、`treaty.terms`
- 快照的 `caption` 和 `note`
- `topics/*` 裡的文字

**富文本規則**：
- 只允許 `[[id]]` 和 `[[id|顯示文字]]` 兩種標記；段落用 `\n\n` 分隔。
- 執行期把標記解析成 DOM 節點，不用 innerHTML。
- 連結都是相對於 BASE 的 `href`。
- 每個行跡站點、每筆城市沿革至少要有一個 `[[ ]]`。

**`status` 生命週期**：

| 狀態 | 意義 |
|---|---|
| `stub` | 只有 id、type、名稱、owner |
| `draft` | 撰寫中 |
| `ready` | 完成 |

- 開發中的 lint 允許連結指向 stub 或 inbox 裡的 id。
- **階段結束時的嚴格模式**（也就是 CI）不允許 stub，也不允許指向不存在的 id。
- 另外會檢查有沒有兩個實體用了同一個 QID。

**摘要長度**：
- 計算方式是把 `[[id]]` 展開成對方的名稱後，再算字數，上限 120 字。
- 這要等所有連結都解析完才能算，所以在建置後由嚴格 lint 檢查。改了某個實體的名稱，其他實體的摘要可能因此超長，CI 也會抓到。

### 4.2 出處與查核（證據先行，查核結果獨立存放）

**`works/<id>.json`** 欄位：

```
{id, kind: primary|secondary|reference|dataset, author, title, year, edition, publisher, isbn?, url?, access: open|preview|closed}
```

**作者寫出處時**：必須附上自己實際開過的 `evidence.url`，加上不超過 25 字的原文摘錄。付費或不開放的著作可以不附，但這樣在查核時最多只能得到 `catalog`。

**`checks/<entity-id>.json`** 欄位：

```
{entity, results[{source: "s1", status: verified|unverified|failed, method: fulltext|preview|catalog, by, at, note, evidence}]}
```

- 查核者要自己重新抓 `evidence.url`，比對摘錄和 `loc`。
- **只確認書確實存在（`catalog`）不算數**，結果一律記為 `unverified`。
- `unverified` 是建置時從查核檔推算出來的，不存在實體檔裡。
- CI 的規則：

  | 情況 | 結果 |
  |---|---|
  | `failed` | 失敗 |
  | 缺查核檔 | 失敗 |
  | `by` 等於作者 | 失敗 |
  | `unverified` | 允許，UI 低調標示，統計數字寫進報告 |

**必須附出處的對象**：event、battle、treaty、person、每個行跡站點、每筆城市沿革、concept（至少一筆）。

**禁止**：
- 只用維基百科或 AI 的輸出當出處。
- 捏造書名、頁碼或摘錄。

### 4.3 疆域快照

**`meta/<snap>.json`** 欄位：

```
{id, year, from, to, source: "hb:world_1815@<commit>", caption, note}
```

- `from` / `to` 由 historian 逐一決定，**不預設**為「本快照年份到下一個快照年份」。
- 時間軸會顯示「目前顯示 1815 年疆域」，並標出和目前年份差幾年。

**Feature properties**：

```
{polity, level: 0|1, parent, relation: sovereign|member|vassal|tributary|personal-union|colony|occupied|contested, kind: state|culture|unclaimed, precision, src, label_rank: 1–4}
```

**生命週期 lint**：如果某個政權在快照適用期間內已經滅亡，例如 1400 年快照用到 1460 年時，拜占庭已在 1453 年滅亡：
- CI 發警告。
- 執行期把這塊疆域畫暗，並註明「已於 1453 年滅亡；本區域在新快照前暫無資料」。

**`maps/<snap>.json`**：上游的 NAME 對應到 `{polity, level, parent, relation, kind, fix_note}`。上游的時代錯置在這裡修正並寫下理由，例如 1650 年的「Austrian Empire」改成 `habsburg-monarchy`。

### 4.4 其他資料

- **`zh-tw.json`** 欄位：`{en, zh_tw, variants_ok[], zh_cn[], basis: naer|textbook|common, ref, entity?, note}`
- **`mainland-terms.json`** 欄位：`{term, prefer, severity, except_regex?, fields: prose|all}`
  - 例：`奧斯曼` 的 except_regex 是 `奧斯曼(?=一世)`，因為鄂圖曼開國君主的台灣譯名就是奧斯曼一世，不能誤擋。
  - 別名欄位**可以**放中國大陸寫法，供搜尋使用；內文欄位不行。

---

## 5. 補課系統與前端行為

**滑過或聚焦連結時顯示小卡**：
- 內容：類型、繁中名、英文名或原文名、年份、120 字摘要、unverified 標記、維基外部連結圖示。
- 延遲 250 ms 才出現；按 Esc 關閉；支援鍵盤。
- 觸控裝置上，第一次點擊顯示小卡，小卡上有「前往」按鈕。
- 沒有 QID 的實體不顯示外部連結圖示，並列入報告。

**URL 協議**：階段 1 先寫 `docs/url-protocol.md`，再開始寫前端。

| 參數 | 用途 |
|---|---|
| `year` | 時間軸年份 |
| `place` | 地點（開沿革面板） |
| `person` | 人物 |
| `event` | 事件、戰役、條約 |
| `entity` | 任何實體 |
| `lang` | `zh-TW`（預設）或 `en` |
| `stop` | 行跡站點 |
| `layers` | 圖層開關 |
| `center`、`zoom` | 鏡頭 |
| `quiz` | 測驗 |

規則：
- **標準參數**：事件類用 `event`，人物用 `person`，地點用 `year` 加 `place`，政權和概念用 `entity`。
- `?entity=` 可以接受任何 type，收到後會 `replaceState` 成該 type 的標準參數。
- **優先順序**：面板由 `event` > `person` > `place` > `entity` 決定；`year` 只管時間軸。如果同時給了 `event` 和 `year`，以明確給的 `year` 為準，沒給就用事件年份。
- **歷史紀錄**：開關面板用 `pushState`，拖動時間軸和移動鏡頭用 `replaceState`，`popstate` 時還原面板。

**點擊後的跳轉行為**：

| 類型 | 行為 |
|---|---|
| 事件類 | 跳到該年份，鏡頭飛到該地，開啟事件面板（補課區塊加攻守路線） |
| 人物 | 開人物面板，有行跡就畫出 |
| 地點 | 開沿革面板 |
| 政權 | 跳到最近一個含有該政權的快照並高亮，面板列出它出現在哪些快照 |
| 概念 | 開詞彙表面板 |

所有類型都有通用的實體面板當作後備，所以在階段 3 就能點，不必等到各類型的專屬面板做完。

**維基百科連結**：
- 由 Wikidata sitelinks 解析：有 zhwiki 條目就用 `https://zh.wikipedia.org/zh-tw/<title>`，沒有就用 enwiki。
- 已實測：zhwiki 的條目標題可能是簡體，例如「拿破仑一世」，但 `/zh-tw/` 路徑會自動轉換。
- **lint 禁止在 `data/` 裡手寫 `wikipedia.org` 網址。**

**Wikidata 防幻覺檢查**（分級制）：
- 單項不符只發警告；**兩項以上同時不符，或類別根本對不上**（例如人物的 P31 不是 Q5）時，CI 失敗。
- 各項檢查：
  - **標籤**：比對時去掉變音符號，用 token 包含關係，同時參考 enwiki 標題和別名。
  - **人物**：P569/P570 ±2 年。
  - **事件**：P585，或 P580/P582 的區間。
  - **地點與戰役**：P625 誤差 50 km 內。
  - **時間精度**：精度只到世紀時，容差放寬。
  - **政權**：只發警告。
- 例外放行用 `wikidata_override: "理由"`，總數有 ratchet 上限。
- 解析器順便記下 Wikidata 的 zh-tw 標籤，產生「譯名差異報告」給 zh-tw-editor 參考。

**補課區塊**的順序：
1. 「先讀這個」：每項附一行理由；建置會檢查先修圖沒有循環。
2. 前因。
3. 經過。
4. 後果。
5. 關鍵人物。
6. 出處。

**概念詞彙表**：站內面板加上靜態頁 `/glossary/`，依注音排序。

**未加連結提及報告**：
- 用全部實體的名稱和別名做最長比對，掃描所有 `x-prose` 欄位中還沒加連結的部分。
- 被多個實體共用的別名、單字別名，另列「歧義」清單。
- 輸出 `reports/unlinked-mentions.md`；在 CI 只印出統計，不擋建置。

---

## 6. 資料來源與授權（已查證，寫進 `data/SOURCES.md`）

| 來源 | 授權（查證結果） | 用途 | 決定 |
|---|---|---|---|
| aourednik/historical-basemaps | GPL-3.0。上游自述原始出處不完整 | 政權疆域起點 | **採用**，釘 commit `4b5039e5`，揭露出處風險 |
| Natural Earth | 公眾領域 | 陸地、海岸、河流、湖泊、現代國界、暈渲 | **採用** |
| Wikidata | CC0 | QID、sitelinks、交叉檢查 | **採用** |
| Pleiades | CC BY 3.0 | 古代地名座標 | **採用**，標示來源 |
| jiangshan-map | GPL-3.0 | 借用程式碼，釘 commit `f2dbc59a` | **採用**，依 GPL §5 標示修改 |
| OpenCC 字表（經由 opencc-js） | Apache-2.0 | 建置時給 lint 用 | **採用**，附 NOTICE |
| 國家教育研究院「樂詞網」 | 政府資料開放授權 | 譯名查證依據 | **只引用，不批次複製** |
| DARE | 程式碼 Apache-2.0；資料授權不明 | — | **暫不使用** |
| CShapes 2.0 | CC BY-NC-SA 4.0 | — | **不用**（非商業條款與 GPL 不相容） |
| Eurostat GISCO | 限非商業使用 | — | **不用** |
| 維基百科正文 | CC BY-SA | — | **不複製**，只放外部連結 |
| Euratlas 等商業圖資 | 商業授權 | — | **不用** |

Natural Earth 的細節：
- **暈渲**：1:10m 的 `SR_HR`（44 MB，約 1.85 km/像素）。概覽圖和細節圖磚都從這張切出來，所以 MVP 不需要額外的 DEM。
- **現今國界**：Natural Earth 的預設 admin-0，也就是事實控制線版本。爭議地區依 §7 人工加註。

---

## 7. 疆域碎片化的簡化策略

**預設只顯示 level 0（主權政權）**：
- 神聖羅馬帝國、日耳曼邦聯這類複合體以整體外框呈現。上游把成員拆開時，在建置時依 `parent` 溶解出外框。

**「顯示帝國成員」圖層開關**（`&layers=members`）：
- 只標 `label_rank ≤ 2` 的成員（選帝侯、奧地利、布蘭登堡-普魯士、巴伐利亞、薩克森等），放大後再顯示其餘標籤。
- 上游資料沒有細分成員時，面板註明「本快照未細分成員邊界」，改用實體連結列出成員，**不捏造幾何**。

**義大利諸邦與其他小主權國**：
- `label_rank` 設為 4；縮小時只顯示群組標籤「義大利諸邦」，放大後才出現個別標籤。點擊都會開政權卡。

**其他情況**：

| 情況 | 呈現方式 |
|---|---|
| 附庸、朝貢、共主邦聯 | 宗主國的色相；面板寫「宗主：○○」 |
| 考古文化區 | 淡色、斜體標籤，不當作國家 |
| NAME 為 `?` 的區塊 | 捨棄，直接顯示為陸地 |
| 當代爭議地區 | 依國際普遍承認的邊界，附中性註記 |

**效能**：斜線紋 `<pattern>` 在 Safari 和手機上可能很耗資源。階段 1–2 就用 CPU 降速實測；太慢就改用透明度或描邊。

---

## 8. Skills（`.claude/skills/`，階段 1 建立）

| skill | 內容 |
|---|---|
| `add-territory-snapshot` | 選年份 → 下載（釘 commit）→ 裁切與陸地遮罩 → 投影與簡化 → 列出 NAME 清單 → 填 maps → 拓撲稽核 → 寫 meta（from/to、說明）→ 生命週期 lint |
| `content-pipeline` | 各 type 的撰寫流程與 schema 範例、`status` 生命週期、inbox 跨時代請求、交給查核的流程 |
| `zh-tw-terminology` | 台灣譯名原則（教育部或國教院 > 通行用法）、glossary 用法、新增詞條要附依據、全形標點與「」引號、lint 例外規則 |
| `entity-linking` | id 命名、`[[ ]]` 語法、每段第一次提及就加連結、先修連結、QID 由 entity-linker 查詢、歧義別名處理 |
| `citation-standards` | 出處分級（見下）、證據先行、`loc` 格式、`catalog` 只算 unverified、禁止捏造、查核獨立 |
| `geodata-pipeline` | 下載與 sha256、授權閘門、mapshaper 指令、投影、公尺容差、地形重投影、尺寸預算 |
| `skills/europa-atlas`（階段 5） | 比照 jiangshan-atlas：先考據時間與地點（同城異名、曆法、沒有 0 年）→ 組 URL → `--inspect` → 視需要截圖 |

`citation-standards` 的出處分級：

| 等級 | 範圍 | 例子 |
|---|---|---|
| A | 開放全文的一手史料或公版參考書 | Perseus、LacusCurtius、Gutenberg、Wikisource、Avalon Project |
| B | 現代學術著作 | — |
| C | 可公開查閱的參考條目 | Britannica 條目加章節 |

---

## 9. Subagents（`.claude/agents/`，frontmatter 指定 `model`、`effort`、`skills`、`tools`）

| 名稱 | 職責 | model | effort | 可寫入的路徑（由 hook 強制） |
|---|---|---|---|---|
| `reference-analyst` | 唯讀分析原專案，日後同步上游時用 | sonnet | medium | 無（不給 Edit/Write） |
| `geodata-engineer` | 下載、投影、簡化、拓撲、底圖、地形 | opus | high | `data/snapshots/geo`、`data/basemap`、`scripts/geo`、`site/assets` |
| `historian-classical` | 前 509 年 – 476 年 | opus | high | 自己擁有的實體、`snapshots/maps\|meta`（所屬時代）、`inbox/<self>`、`sources/works` |
| `historian-medieval` | 476 – 1492 年 | opus | high | 同上 |
| `historian-early-modern` | 1492 – 1789 年 | opus | high | 同上 |
| `historian-modern` | 1789 年 – 今 | opus | high | 同上 |
| `fact-checker` | 獨立查核，**從不撰寫內容** | opus | **xhigh** | **只有** `data/checks/**` |
| `final-auditor` | 階段 6 盲查：先自己查，查完才看先前的查核結果 | opus | **xhigh** | **只有** `docs/audit/**` |

| `zh-tw-editor` | 繁中潤稿、譯名表 | sonnet | high | `data/glossary`、實體的 zh 文字欄位 |
| `entity-linker` | QID 查詢、連結補標、合併 inbox | sonnet | medium | `data/entities`（只限 QID 和連結欄位）、`data/cache`、`data/inbox` |
| `frontend-engineer` | 地圖引擎與 UI | opus | high | `site/js`、`site/css`、`site/index.html`、`tests/unit` |
| `qa-tester` | Playwright 測互動、版面、效能 | sonnet | medium | `tests/e2e`、`reports` |

**查核和撰寫用同一個模型（審核時決定）**，所以要另外降低兩邊犯同樣錯的風險：
- 查核者只拿到出處和要驗證的主張，看不到作者的推理過程。
- 每一筆都必須自己重新抓證據，不能只讀作者附的摘錄就判定通過。
- final-auditor 盲查完成後才可以看先前的查核結果。

**實作備註（階段 1）**：
- 這個 session 啟動時，`.claude/` 還不存在，所以新建立的自訂 agent 沒有被載入，Agent 工具找不到這些類型。
- 備援做法如下：
  - 由 `general-purpose` agent 承擔角色。它開始工作前先讀 `.claude/agents/<role>.md` 和其中預載的 skills；model 與 effort 依角色定義，在派工時傳入。
  - 主 session 派工後，立刻用 `node scripts/register-agent.mjs <agentId> <role>` 登錄角色，寫入 `.cache/agent-roles.json`。
  - hooks 依登錄的角色套用寫入政策，並記錄帳本。尚未登錄的通用 agent 一律不能寫入。
  - 角色定義裡的工具限制（例如查核者不能用 Bash）也改由 hook 強制。
- 下次重新啟動 session 後，自訂 agent 會原生載入，hooks 會直接改用 `agent_type`，不需要另外處理。

**獨立性是結構上的保證，不靠自律**：
- **PreToolUse hook**（`guard-paths.mjs`）：hook 的輸入帶有 `agent_type`（已查證文件），用它比對寫入路徑。任何 agent 寫自己不該寫的路徑都會被拒，例如查核者改實體檔、作者寫查核檔。
- **PostToolUse hook**（`ledger.mjs`）：把每次寫入的 `{agent_type, file, at}` 附加到 `data/ledger/writes.jsonl`。
- **出處稽核**：比對實體檔的 `provenance.authored_by` 和寫入帳本中寫過這個檔案的 agent。只要查核者曾經寫過這個實體，CI 就失敗。

**協作規則**：
- 同一個 checkout，各 agent 只寫自己被分配的路徑。
- 跨時代的引用走 inbox，由 entity-linker 合併。
- 共用的單一檔案只有一個擁有者：glossary 屬 zh-tw-editor，cache 屬 resolver。
- **只有主 session 會 commit。**

---

## 10. MVP 範圍與分工

**疆域快照 36 個**（取自上游），外加一個用 Natural Earth 製作的「現今」：

| 時代 | 年份 | 數量 |
|---|---|---|
| 古典 | -500、-400、-323、-300、-200、-100、-1、100、200、300、400 | 11 |
| 中世紀 | 500、600、700、800、900、1000、1100、1200、1300、1400 | 10 |
| 近世 | 1492、1530、1600、1650、1715、1783 | 6 |
| 近現代 | 1800、1815、1880、1914、1920、1938、1945、1960、1994 | 9 |

historian 可以視需要從上游其餘年份補充，例如 1500、1700、1878。

**城市 40 座**（古典 12、中世紀 10、近世 8、近現代 10），優先挑名稱或主權變動大的城市，例如：
- 拜占庭 → 君士坦丁堡 → 伊斯坦堡
- 但澤 → 格但斯克
- 柯尼斯堡 → 加里寧格勒
- 普雷斯堡 → 布拉提斯拉瓦
- 倫貝格 → 利維夫
- 察里津 → 史達林格勒 → 伏爾加格勒

**事件 60 個**：每個時代 15 個，**全部附補課區塊**。其中約 24 個是 major；約 16 個戰役有攻守路線（只畫戰略層級的行軍路線）。

**人物行跡 10 條**：

| 時代 | 人物 |
|---|---|
| 古典 | 漢尼拔、凱撒 |
| 中世紀 | 查理曼、獅心王理查、聖女貞德 |
| 近世 | 馬丁·路德、查理五世、彼得大帝 |
| 近現代 | 拿破崙、加里波底 |

**實體總數估計約 400–450 個**：人物約 80、政權約 120、地點約 90、概念約 40，加上事件 60。

**英文**：UI 雙語；內容以繁中為主，英文名稱必填，英文摘要選填。

---

## 11. 各階段執行

**每個階段結束時**：
1. `npm run ci` 全綠。
2. 更新 `docs/TASKS.md`。
3. commit。
4. push 到 origin `main`，並確認 GitHub Actions 的結果。
5. 用三到五行回報完成了什麼、做了哪些取捨、下一步是什麼。

**每個階段都會跑**：qa-tester 的冒煙測試和效能 ratchet，不等到階段 6。

**階段 1：骨架、引擎、底圖、時間軸、CI 骨架**
- 主 session 負責：
  - 安裝 Node 26 與三個 devDependency，下載 Playwright 的 Chromium。
  - 建立 LICENSE、README、CLAUDE.md、`site.config.json`。
  - 建立 hooks、6 個 skill、12 個 agent。
  - 寫 `docs/url-protocol.md`。
  - 寫**最小版 lint**：schema、markup、zh-tw、sources、禁止手寫維基網址。
  - 建立 ci.yml 和 deploy-pages.yml。
- 兩條工作平行：
  - **geodata-engineer**：Natural Earth 向量資料，投影成整數座標；用 `uv run` 加 numpy、Pillow，從 SR_HR 重投影並染成羊皮紙色調，產生概覽圖和細節圖磚。
  - **frontend-engineer**：投影器（只用於指標與座標換算）、SVG 圖層、相機、時間軸（沒有 0 年、鍵盤操作）、router（依 url-protocol 實作）、i18n 骨架、手機版面、import map 產生器。
- 設定效能基準。

**階段 2：疆域快照管線與第一批**
1. **先做**：
   - geodata-engineer 寫 `fetch` 和 `prepare-snapshot`，產出 36 個年份的 NAME 清單。
   - entity-linker 完成 Wikidata 解析器與分級檢查。
   - zh-tw-editor 依 NAME 清單建立政權和地名的譯名表種子，以及中國大陸用語清單。
2. **再平行**：
   - 四位 historian 各自寫所屬時代的 `maps` 和 `meta`（含 from/to），建立 polity 實體（不填 QID）。
   - entity-linker 負責查 QID。
   - geodata-engineer 做 VLQ 打包和拓撲稽核與修補。
   - frontend-engineer 做快照切換、成員圖層、標籤避讓、政權卡、通用實體面板。

**階段 3：實體庫、標記、小卡、補課**
- 主 session 與 entity-linker：完整的嚴格 lint（摘要長度、先修圖 DAG、生命週期、重複 QID）、出處稽核加寫入帳本比對、未連結提及報告、實體索引與 detail 拆分。
- 四位 historian 平行：建立各時代的實體名冊（stub 加摘要）和 40 個概念。
- frontend-engineer：富文本、小卡、補課 UI、詞彙表、unverified 標示。
- fact-checker：查核本階段的人物與概念。

**階段 4：城市沿革、事件、行跡、攻守路線**
1. 四位 historian 平行撰寫。
2. 開兩個 fact-checker，分時代平行查核：查核失敗退回原作者修改；仍無法確認的記為 `unverified`。
3. zh-tw-editor 潤稿；entity-linker 依報告補連結。
4. frontend-engineer：沿革面板、行跡動畫、戰役路線。

**階段 5：搜尋、深連結、測驗、專題頁、europa-atlas**
- 搜尋：
  - 去除變音符號後比對；繁中、英文、原文名、別名都能搜。
  - 使用者輸入簡體時，延遲載入一張簡繁字表來比對。
- 深連結全功能、`?quiz=locate`。
- 靜態專題頁、`sitemap.xml`、`llms.txt`。
- `window.europaAPI` 加 WebMCP。
- `scripts/mcp-server.mjs`：inspect_place、inspect_event、inspect_person、search、get_sources 五個工具。
- `skills/europa-atlas`。

**階段 6：全面 QA**
- **qa-tester**：
  - 互動流程（跳轉、小卡、補課、深連結往返、上一頁）、三種尺寸的版面、console 零錯誤、站內連結全數可解析。
  - 效能預算：
    - 首屏同步 JS ≤ 60 KB gzip，CSS ≤ 20 KB gzip。
    - 首個快照加底圖向量 ≤ 120 KB gzip。
    - 首屏總傳輸量 ≤ 500 KB。
- **final-auditor**：依時代分層，用固定種子隨機抽 20 個事件盲查，寫成 `docs/audit/2026-12.md`。發現的問題退回原作者修正，再由 fact-checker 複查。
- 最後 CI 必須全綠；有 push 的話，連 GitHub Actions 也要全綠。

---

## 12. 核准清單（本次審核一併核准）

| 項目 | 說明 |
|---|---|
| 安裝 | `brew install node`（Node 26）；npm devDependency（mapshaper、@playwright/test、opencc-js 及其相依套件）；Playwright Chromium 約 150 MB；uv 管理的 Python 3.11 以上 |
| 下載 | historical-basemaps 釘 commit 的 GeoJSON（約 40 個檔案）；Natural Earth 約 60 MB；從 jiangshan-map 釘 commit 取用借用的檔案 |
| 連網 API | Wikidata（批次、有快取）；Open Library（只用於書目存在檢查）；查核者瀏覽開放全文網站 |
| 專案設定 | `.claude/settings.json` 中的路徑守衛與帳本 hooks |
| push 與 Pages | **每個階段 commit 後都 push 到 origin `main`**（審核時決定）。Pages 需要你到 Settings → Pages 把來源設成「GitHub Actions」；在你設定之前，deploy workflow 會失敗，但 CI 不受影響。Actions 的結果：repo 若是公開的，我用 api.github.com 讀取；若是私有的，就請你回報 |
| 上游 Fork | **維持獨立 repo**（審核時決定）；README 與頁尾都放上游連結和「非官方衍生專案」聲明 |

---

## 13. 風險與對策

| 風險 | 對策 |
|---|---|
| 上游疆域粗略、有時代錯置 | historian 審查 maps，修正都留理由；生命週期 lint；畫面固定註明「示意性近似，非測繪邊界」 |
| 付費著作的頁碼無法驗證 | 優先用 A 級開放全文來源；`catalog` 只算 unverified；絕不編造 |
| LLM 捏造 QID 或書目 | historian 不手打 QID；Wikidata 分級檢查；Open Library 查書目是否存在；證據先行加獨立重抓 |
| 多個 agent 同時寫入互相覆蓋 | 一筆一檔、單一擁有者、hook 強制路徑、agent 只跑唯讀 check |
| 台灣譯名有多種寫法 | glossary 指定唯一標準寫法並附依據；其他寫法只放別名；lint 用分欄位規則加例外 regex |
| SVG 效能 | 幾何在建置時就投影、移動停下後才排標籤；階段 1–2 就做 CPU 降速實測 |
| 當代敏感議題 | 中性措辭、國際承認的邊界、爭議區加註記並附出處 |
| 古今海岸線變遷 | MVP 不處理，在 SOURCES.md 說明，schema 預留欄位 |
| 內容量大、token 成本高 | 依時代平行處理；查核用 opus xhigh |
| 查核和撰寫同模型，錯誤可能同向 | 查核者看不到作者推理、必須自己重新抓證據；最後再加一輪盲查 |
| push 後 Actions 失敗 | 本機 CI 與 workflow 的步驟一模一樣；Pages 未設定造成的部署失敗，在回報中說明，不算 CI 紅燈 |

---

## 14. 驗證方式

- `npm run ci` 依序執行：
  1. `build --check`
  2. 嚴格 lint：schema、markup、zh-tw、prereq、summary、lifecycle、wiki-url、重複 QID
  3. `audit:sources`（含帳本比對）
  4. `audit:topology --check`
  5. `wikidata:check`（只讀快取）
  6. `perf:budget`
  7. `test:unit`
  8. `test:e2e`
- `npm run report:unlinked` 和 `npm run report:verification`：分別產生未連結提及報告和查核統計報告。
- `npm run serve`（帶 `/europa-map/` 前綴），再用內建瀏覽器實際操作：
  - 拖動時間軸、點城市、點人物、點戰役、看小卡、點維基連結、測深連結與上一頁。
  - 切換到手機尺寸再走一次。
- 階段 6 的盲查報告。
