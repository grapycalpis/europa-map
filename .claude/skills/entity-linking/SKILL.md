---
name: entity-linking
description: 歐陸時序的實體 id 命名、[[id|顯示文字]] 內文標記、先修連結、Wikidata QID 查詢與防幻覺檢查、歧義別名處理、未加連結提及報告。撰寫任何富文本、建立實體、解析 QID 時都要使用。
---

# 實體標記與連結規範

## 一、實體 id

- id 一律用 kebab-case ASCII，**全域唯一**，而且必須等於檔名：`data/entities/<type>/<id>.json`。
- 各類型的命名慣例：

| 類型 | 慣例 | 例子 |
|---|---|---|
| person | 英文通稱；同名時加上序數、稱號或國別 | `napoleon`、`charles-v-hre`、`louis-xiv`、`richard-i-of-england` |
| place | 現代通行的英文外語名 | `vienna`、`istanbul`、`gdansk` |
| polity | 英文全稱 | `kingdom-of-france`、`holy-roman-empire`、`habsburg-monarchy`、`ottoman-empire` |
| battle | `battle-of-<地點>`；同地點有多次戰役時加年份 | `battle-of-chaeronea-338bc` |
| treaty | `treaty-of-<地點>` 或 `peace-of-<地點>` | `peace-of-westphalia` |
| event | 英文通稱 | `hundred-years-war`、`fall-of-constantinople` |
| concept | 英文概念名 | `feudalism`、`prince-elector`、`papal-states-concept` |

- id 一旦 commit，就**不可更改**，因為深連結和出處都會引用它。真的需要改名時，在舊 id 的檔案加上 `"redirect": "<新 id>"`。

## 二、內文標記

- 只允許兩種寫法：
  - `[[id]]`：顯示該實體的 `name.zh`，英文介面顯示 `name.en`。
  - `[[id|顯示文字]]`：顯示自訂文字，可以使用簡稱或所有格形式。
- **只能用在富文本欄位**，也就是 schema 中標記 `x-prose` 的欄位：
  - `summary.*`
  - `lesson.background`、`lesson.course`、`lesson.consequences`、`lesson.prereq[].why`
  - `detail.journey.stops[].desc`、`detail.genealogy[].note`
  - `detail.body`（概念）、`detail.terms`（條約）
  - 快照 meta 的 `caption`、`note`
  - 專題頁的文字
- 規則：
  - 每個段落第一次提到某個實體，就加連結；同一段後面再提到，就不必重複加。
  - 不要連結到自己（例如在拿破崙的頁面裡連結拿破崙）。
  - 每個行跡站點、每筆城市沿革都至少要有一個 `[[ ]]`。
- 段落之間用 `\n\n` 分隔。**不允許其他任何標記**，包括 HTML、Markdown 粗體、自己寫的網址。
- `data/` 底下**禁止出現 `wikipedia.org` 網址**，維基連結一律由建置時解析產生。

## 三、連結目標不存在時

| 情況 | 做法 |
|---|---|
| 目標屬於自己的時代，但還沒寫 | 先建立 stub：`{"id","type","status":"stub","name":{"zh","en"},"provenance":{"authored_by":"<你>"}}` |
| 目標屬於別的時代 | 寫一個請求檔到 `data/inbox/<你>/<id>.json`，格式為 `{"id","type","name":{"zh","en"},"time":{"start"},"why":"在哪裡需要"}`。由 entity-linker 交給負責的人 |

- 開發模式（`npm run check`）允許連結指向 stub 或 inbox 中的 id。
- 嚴格模式（`npm run lint`，也就是 CI）兩者都不允許，連結指向不存在的 id 也會失敗。

## 四、先修連結（補課）

- 事件的 `lesson.prereq` 寫成 `[{ "id": "capetian-succession-crisis", "why": "百年戰爭的導火線是[[capetian-dynasty|卡佩王朝]]絕嗣後的王位爭奪" }]`。
- 每個事件至少要有 1 個先修項目，建議 1 到 3 個；`why` 寫一句話。
- 先修關係必須構成 DAG，不可以形成循環。建置時會檢查，例如 A 要先讀 B、B 又要先讀 A，就會失敗。
- 先修項目要選「讀者不懂就看不懂本事件」的背景。不要把結果或後續事件放進來。

## 五、Wikidata QID（只限 entity-linker）

- historian **不要自己手打 QID**。實體的 `wikidata` 欄位一律由 entity-linker 查詢後填入：
  1. 用 `wbsearchentities` 搜尋候選。
  2. 用 `wbgetentities` 取得標籤、sitelinks、P31、日期、座標。
- `scripts/wikidata/resolve.mjs` 把結果寫進 `data/cache/wikidata.json`。這是唯一會連網的步驟，User-Agent 一律用 `europa-map-build/0.1`。
- `scripts/wikidata/check.mjs` 只讀快取，做分級檢查：

| 項目 | 標準 |
|---|---|
| 標籤 | 去除變音符號後，`name.en` 或英文別名與 Wikidata 的英文標籤、別名或 enwiki 標題要有 token 包含關係 |
| 人物 | P569／P570 和 `time.start`／`time.end` 相差不超過 2 年 |
| 事件類 | P585，或 P580／P582 構成的區間，和 `time` 相差不超過 1 年 |
| 地點、戰役 | P625 和 `geo.coord` 相距不超過 50 km |
| 時間精度 | 精度只到世紀時，容差放寬 |
| 政權 | 只發警告 |
| 類型 | 人物的 P31 必須是 Q5 |

- 只有一項不符時，只發警告。**兩項以上不符，或類型不符時，CI 失敗。**
- 例外情況可以在實體寫 `"wikidata_override": "理由"`。這類例外的總數有 ratchet 上限。
- 兩個實體使用同一個 QID 時，CI 失敗。
- 維基連結的產生方式：有 zhwiki 條目，就用 `https://zh.wikipedia.org/zh-tw/<title>`；沒有就用 enwiki；兩者都沒有，就不顯示外部連結圖示。

## 六、別名與歧義

- `aliases.zh` 和 `aliases.en` 放的是常見的別稱、舊譯、原文拼法。中國大陸的譯法也可以放在這裡，**只用於搜尋**，內文仍然不能使用。
- 單字別名、被多個實體共用的別名（例如「路易」「查理」）由未連結提及報告另外列入「歧義」清單，**不會自動建議連結**。

## 七、未加連結提及報告

- `npm run report:unlinked` 會掃描所有富文本，找出已知名稱或別名出現、但還沒加連結的地方，輸出到 `reports/unlinked-mentions.md`。
- 補連結時，只處理「該段落第一次提及」的位置。
