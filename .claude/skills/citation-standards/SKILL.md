---
name: citation-standards
description: 歐陸時序的出處撰寫與獨立查核規範，涵蓋出處分級、證據先行、loc 格式、checks 檔案格式、unverified 判定、嚴禁捏造、查核者不得查核自己寫的內容。撰寫或查核任何事件、人物、行跡站點、城市沿革、概念的出處時都要使用。
---

# 出處撰寫與查核規範

## 一、哪些內容需要出處

以下每一項都至少要有一筆出處：

| 對象 | 出處寫在哪裡 |
|---|---|
| event、battle、treaty、person、concept | 實體的 `sources` |
| 每個行跡站點 | `detail.journey.stops[].sources` |
| 每筆城市沿革 | `detail.genealogy[].sources` |

## 二、出處分級

依可驗證程度，**由高到低**選用：

| 等級 | 定義 | 例子 | 能查核到的程度 |
|---|---|---|---|
| **A** | 開放全文的一手史料，或公版參考書 | Perseus、LacusCurtius、Project Gutenberg、Wikisource、Avalon Project（耶魯，條約原文）、Internet Archive 的公版書（例如《劍橋中世紀史》1911–36、《劍橋近代史》1902–12） | 全文核對 |
| **B** | 現代學術著作 | 出版社、Google Books、Internet Archive 借閱的預覽 | 只能查到可預覽的範圍；查不到就算 unverified |
| **C** | 可公開查閱的參考條目 | Encyclopaedia Britannica 線上條目（寫明條目名和章節標題）、Oxford Reference 的公開摘要 | 條目與章節 |

- 每個 major 事件**至少要有一筆 A 或 C 級出處**。
- 公版書的觀點可能已經過時，最好再搭配一筆 B 或 C。

**禁止的做法**：
- 只用維基百科、部落格、AI 輸出當出處。
- 捏造書名、作者、頁碼、章節或摘錄。
- 引用自己沒有實際開啟過的頁面。

## 三、撰寫格式（作者）

### 著作登錄：`data/sources/works/<work-id>.json`

```json
{ "id": "livy-ab-urbe-condita", "kind": "primary", "author": "Titus Livius", "title": "Ab Urbe Condita",
  "title_zh": "羅馬建城以來史", "translation": "Rev. Canon Roberts, 1912", "year": -9,
  "url": "https://www.perseus.tufts.edu/hopper/text?doc=Perseus:text:1999.02.0026", "access": "open" }
```

- `kind`：`primary`、`secondary`、`reference`、`dataset` 之一。
- `access`：`open`、`preview`、`closed` 之一。
- 現代著作要填 `isbn` 和 `publisher`。
- work id 的格式：`<作者姓>-<年份>` 或 `<書名縮寫>`，全小寫加連字號，例如 `chandler-1966`、`britannica-online`。

### 實體裡的一筆出處

```json
{ "id": "s1", "work": "livy-ab-urbe-condita", "loc": "22.47–22.49",
  "claim": "坎尼會戰的日期與羅馬軍的損失",
  "evidence": { "url": "https://…/22.47", "quote": "原文摘錄 ≤25 字" } }
```

**`loc` 的格式**：
- 古典文獻用標準分段，例如 `22.47–22.49`、`Gallic War 7.68–89`。
- 現代書籍寫 `ch. 5, pp. 120–124`。
- 參考條目寫 `"Hundred Years' War" § The Edwardian War`。

**`claim`**：一句話，說明這筆出處支持哪一個主張。

**`evidence`**：
- `url` 是你實際開啟、而且能看到該段文字的網址。
- `quote` 是原文摘錄，不超過 25 字或 25 個英文詞。
- 無法取得線上原文時（例如付費著作），可以省略 `evidence`。但這樣在查核時最多只能得到 `catalog`，結果就是 unverified。

**數量**：每筆出處只支持一兩個具體主張。要支持多個主張，就分成多筆出處。

## 四、查核（只限 fact-checker）

查核者必須符合以下條件：
- **從來沒有寫過**該實體。帳本 `data/ledger/writes.jsonl` 會記錄所有寫入，稽核時會比對。
- 只讀實體的 `sources`，以及 `claim` 對應的那段文字。**不讀作者的推理過程，也不讀作者給主 session 的回報。**

### 查核步驟（每筆出處）

1. 確認 `works/<id>.json` 的書目真實存在。
   - 有 ISBN：用 Open Library 或出版社頁面核對。
   - 公版書：用 Internet Archive 或 Gutenberg 核對。
2. **自己重新開啟**證據網址，或自己另外找到該著作的線上全文。找到 `loc` 指的段落，確認它支持 `claim`。
3. 摘錄必須真的出現在該頁上。對不上就算 `failed`。
4. 判定結果：

| 判定 | 條件 |
|---|---|
| `verified` + `fulltext` | 讀到全文段落，且段落支持主張 |
| `verified` + `preview` | 在預覽頁或條目章節中確認 |
| `unverified` + `catalog` | 只確認到書確實存在，看不到內容 |
| `failed` | 書不存在；`loc` 錯誤；段落不支持主張；摘錄不符 |

### 結果寫在 `data/checks/<entity-id>.json`

```json
{
  "entity": "battle-of-cannae",
  "results": [
    { "source": "s1", "status": "verified", "method": "fulltext", "by": "fact-checker", "at": "2026-12-05",
      "evidence": "https://…", "note": "22.49 記載執政官保盧斯陣亡，與主張相符" }
  ]
}
```

- 行跡站點與城市沿革的出處，`source` 欄位要寫路徑，例如 `journey.stops[3].s1`、`genealogy[2].s1`。
- 判定為 `failed` 時，在 `note` 寫清楚錯在哪裡，交回主 session，由**原作者**修正。查核者不得自己修改實體。

## 五、CI 規則（`npm run audit:sources`）

- 該有出處卻沒有出處 → 失敗。
- 引用不存在的 work → 失敗。
- 出處沒有對應的查核結果 → 失敗。
- 有 `failed` → 失敗。
- 查核結果的 `by` 不是查核 agent，或者帳本顯示查核者寫過這個實體 → 失敗。
- `unverified` 允許，但會：
  - 在 UI 上低調標示。
  - 寫進 `npm run report:verification` 的統計。
