---
name: content-pipeline
description: 歐陸時序的內容資料流程與實體 schema，涵蓋 person、place、polity、event、battle、treaty、concept 七種實體的欄位、城市沿革、人物行跡、補課區塊、戰役攻守路線、status 生命週期、跨時代請求，以及交付查核的方式。撰寫或修改任何 data/entities 檔案時都要使用。
---

# 內容資料流程

撰寫任何內容之前，還要一併遵守另外三份規範：
- `citation-standards`：出處
- `entity-linking`：標記與 id
- `zh-tw-terminology`：譯名

## 一、流程

1. **確認分工**：主 session 會給你一份清單，列出要寫哪些實體，以及你擁有哪些 id。**只寫清單內的項目。**
2. **先查證，再撰寫**：
   - 先找到 A 級或 C 級出處，實際打開，記下 `loc`、證據網址和摘錄。
   - 找不到可靠出處的主張，**不要寫進內文**。
3. **建立檔案**：路徑是 `data/entities/<type>/<id>.json`，撰寫期間 `status` 設為 `"draft"`。
   - 需要的連結目標如果還沒有檔案，依 `entity-linking` 的規定處理：自己時代的寫 stub，其他時代的寫 inbox 請求。
4. **自我檢查**：
   - 執行 `npm run check`（唯讀），修正所有錯誤。
   - 摘要不超過 120 字，每個段落的第一次提及都加了連結，沒有中國大陸用語。
5. **完成**：把 `status` 改為 `"ready"`，然後回報主 session，內容包括：
   - 檔案清單。
   - 需要別人處理的 inbox 請求。
   - **你自己沒把握的地方**，例如史學上有爭議、日期有不同說法。
6. **查核**：由 fact-checker 獨立進行，你不會參與。查核判定 failed 時，主 session 會把錯誤交回給你修正。

## 二、共同欄位（每種 type 都有）

```jsonc
{
  "id": "battle-of-cannae",               // 必須等於檔名
  "type": "battle",                        // person|place|polity|event|battle|treaty|concept
  "status": "ready",                       // stub|draft|ready
  "name": { "zh": "坎尼會戰", "en": "Battle of Cannae",
            "orig": [{ "lang": "la", "text": "Pugna Cannensis" }] },
  "aliases": { "zh": ["坎尼戰役"], "en": ["Cannae"] },
  "wikidata": null,                        // historian 留 null，由 entity-linker 填入
  "time": { "start": -216, "end": -216,
            "date": { "y": -216, "m": 8, "d": 2, "calendar": "julian" }, "approx": false },
  "geo": { "coord": [16.13, 41.31], "place": "cannae" },
  "summary": { "zh": "[[second-punic-war|第二次布匿戰爭]]中，[[hannibal|漢尼拔]]以兩翼包圍殲滅羅馬大軍。", "en": "" },
  "related": ["hannibal", "second-punic-war"],
  "detail": { },
  "sources": [ /* 見 citation-standards */ ],
  "provenance": { "authored_by": "historian-classical" }
}
```

時間與座標：
- **年份**：用整數。西元前用負數，**沒有 0 年**。
- `time.date`：存成 `{y, m, d, calendar}`，其中 `y` 也用歷史紀年。1582 年以前的日期一律用儒略曆；英國、俄國等較晚改曆的國家，要依當地實際使用的曆法標示。
- `time`：人物填生卒年；政權填存續期間；事件填起訖年；地點可以省略，或填建城年；概念可以省略。
- **座標**：寫成 `[經度, 緯度]`，保留 2 到 4 位小數。

文字欄位：
- **多語文字**一律寫成 `{ "zh": "…", "en": "…" }` 物件。`en` 可以留空，但**實體的 `name.en` 必填**。
- **富文本欄位**可以使用 `[[ ]]`，清單見 `entity-linking`。

## 三、各 type 的 `detail`

### person

```jsonc
"detail": {
  "roles": [{ "title": { "zh": "法蘭西皇帝" }, "polity": "first-french-empire", "from": 1804, "to": 1814 }],
  "journey": {                              // 只有行跡人物需要
    "title": { "zh": "拿破崙的征戰之路" }, "color": "#8a3b2e",
    "stops": [{
      "time": { "start": 1796, "date": { "y": 1796, "m": 4, "d": 12, "calendar": "gregorian" } },
      "coord": [8.3, 44.39], "place": "montenotte",
      "title": { "zh": "義大利戰役開打" },
      "desc": { "zh": "…（富文本，至少一個 [[ ]]）" },
      "via": [[7.9, 44.2]],                // 選填，用來讓路線轉彎
      "sources": [ … ]
    }]
  }
}
```

- 行跡建議 6 到 15 站，依時間排序。
- 每一站都要附出處。
- 每站的 `desc` 控制在 150 字以內。

### place（城市沿革）

```jsonc
"detail": {
  "modern": { "country": "土耳其", "name_local": "İstanbul" },
  "genealogy": [
    { "from": -667, "to": 330, "name_orig": "Βυζάντιον", "lang": "grc", "name_zh": "拜占庭",
      "polity": null, "status": "city",
      "note": { "zh": "希臘殖民城邦，扼守[[bosporus|博斯普魯斯海峽]]。" }, "sources": [ … ] },
    { "from": 330, "to": 1453, "name_orig": "Κωνσταντινούπολις", "lang": "grc", "name_zh": "君士坦丁堡",
      "polity": "byzantine-empire", "status": "capital", "note": { "zh": "…" }, "sources": [ … ] }
  ]
}
```

- 時段要從建城或首次見於記載開始，一直寫到今天；時段之間不可重疊。
- 只要**名稱或統治政權**有變化，就另起一筆。
- `status` 的值為 `capital`、`city`、`town`、`port`、`fortress`、`ruin` 之一。
- 每一筆都要附出處，`note` 至少要有一個 `[[ ]]`。

### event／battle／treaty（**每一個都要有補課區塊 `lesson`**）

```jsonc
"detail": {
  "level": "major",                         // major：前因與後果合計至少 150 字；minor：至少 60 字
  "lesson": {
    "prereq": [{ "id": "first-punic-war", "why": { "zh": "迦太基在[[first-punic-war|第一次布匿戰爭]]失去西西里，種下復仇的動機。" } }],
    "background": { "zh": "前因（富文本）" },
    "course": { "zh": "經過（選填）" },
    "consequences": { "zh": "後果（富文本）" },
    "key_people": ["hannibal", "scipio-africanus"]
  },
  // 以下只有 battle 需要：
  "sides": [
    { "key": "carthage", "label": { "zh": "迦太基" }, "polities": ["carthage"], "commanders": ["hannibal"], "color": "#2b5b84" },
    { "key": "rome", "label": { "zh": "羅馬" }, "polities": ["roman-republic"], "commanders": ["lucius-aemilius-paullus"], "color": "#b53826" }
  ],
  "routes": [
    { "side": "carthage", "kind": "march", "label": { "zh": "漢尼拔南下" },
      "path": [[15.55, 41.46], [16.13, 41.31]] }
  ],
  "outcome": { "zh": "迦太基大勝。" }
  // 以下只有 treaty 需要：
  // "parties": ["kingdom-of-france", "holy-roman-empire"], "terms": { "zh": "主要條款（富文本）" }
}
```

戰役路線的規則：
- 只畫**戰略層級**的行軍路線，例如從駐地到戰場，或主力的機動。**不畫戰術陣形。**
- 每條路徑 2 到 12 個點。
- `kind` 的值為 `march`、`naval`、`retreat`、`pursuit` 之一。
- 多路進攻時，用 `prongs` 列出多條路徑。

### polity

```jsonc
"detail": {
  "capitals": [{ "place": "vienna", "from": 1533, "to": 1918 }],
  "predecessors": ["duchy-of-austria"], "successors": ["austrian-empire"],
  "parent": null, "members": [], "tint": "#c9a227"
}
```

- `tint` 是地圖填色，同一個政權在每個快照都用同一個顏色。
- 複合體（例如神聖羅馬帝國）在 `members` 列出主要成員。

### concept（概念詞彙表）

```jsonc
"detail": { "category": "politics", "body": { "zh": "說明（富文本，不超過 600 字）" }, "see_also": ["vassal"] }
```

- `category` 的值為 `politics`、`religion`、`economy`、`military`、`society`、`culture`、`law` 之一。

## 四、`status` 生命週期

| 狀態 | 意義 |
|---|---|
| `stub` | 只有 id、type、名稱、owner，代表「保留這個 id」 |
| `draft` | 撰寫中 |
| `ready` | 完成，可以交付查核 |

- 開發模式的 lint 允許連結指向 stub。
- 階段結束時進入嚴格模式（CI），**所有 stub 都必須補成 ready，或者刪除**。

## 五、撰寫守則

- **內容要原創**。不要翻譯或改寫維基百科的段落；用自己的話，依據出處撰寫。
- **爭議要說清楚**。史學上有爭議的地方（日期、傷亡數字、責任歸屬），寫成「一說…，另一說…」，並分別附出處。
- **當代議題要中立**。烏克蘭、賽普勒斯、科索沃、以巴等議題，用中性措辭，以國際普遍承認的邊界為準，並附出處。
- **年份用歷史紀年**。傷亡數字、軍隊人數寫成「約」，並附出處。
