---
name: add-territory-snapshot
description: 新增或修改歐陸時序的疆域快照，流程為選年份、下載、裁切、投影、列出 NAME 清單、填寫政權對應（maps）、設定適用年份（meta）、拓撲與生命週期檢查。historian 寫 maps/meta、geodata-engineer 處理幾何時使用。
---

# 新增疆域快照

一個快照由三個檔案組成，id 的格式是 `s<year>`，例如 `s-500`、`s1815`：

| 檔案 | 擁有者 | 內容 |
|---|---|---|
| `data/snapshots/geo/<id>.geojson` | geodata-engineer | 已投影、已清理的幾何 |
| `data/snapshots/maps/<id>.json` | 該時代的 historian | 上游名稱 → 政權實體的對應 |
| `data/snapshots/meta/<id>.json` | 該時代的 historian | 適用年份與說明 |

各時代負責的年份範圍（由 hook 強制）：

| 時代 | 年份 |
|---|---|
| 古典 | -509 到 475 |
| 中世紀 | 476 到 1491 |
| 近世 | 1492 到 1788 |
| 近現代 | 1789 以後 |

## 步驟

### 1. 下載（geodata-engineer）

- 用 `scripts/geo/fetch.mjs` 抓 historical-basemaps 在 `4b5039e5` 這個 commit 下的 `geojson/world_<year>.geojson`。西元前的檔名寫成 `world_bc<year>`。
- 用 `scripts/geo/prepare-snapshot.mjs <id>` 依序處理：
  1. 裁切到 BBOX。
  2. 用陸地遮罩裁切。
  3. 簡化。
  4. 產生 `data/snapshots/names/<id>.json`。這是上游所有 feature 的 NAME、SUBJECTO、PARTOF、BORDERPRECISION 清單，並附上面積與代表點的經緯度。
     - 格式為 `{ "snapshot": "s1650", "source": "hb:world_1650@4b5039e5", "features": [{ "name", "subjecto", "partof", "borderprecision", "area_km2", "point": [lon, lat] }] }`。
     - 依面積由大到小排序。
     - 快照 lint 用它檢查 maps 是否涵蓋了每個 NAME。

### 2. 填寫對應（historian）

在 `maps/<id>.json` 中，上游的每個 NAME 都要有一筆對應：

```json
{
  "snapshot": "s1650",
  "source": "hb:world_1650@4b5039e5",
  "map": {
    "Austrian Empire": { "polity": "habsburg-monarchy", "level": 0, "relation": "sovereign", "kind": "state", "label_rank": 1,
                         "fix_note": "上游誤標為奧地利帝國（1804 年才成立）；1650 年應為哈布斯堡君主國" },
    "Holy Roman Empire": { "polity": "holy-roman-empire", "level": 0, "relation": "sovereign", "kind": "state", "label_rank": 1 },
    "Lucca": { "polity": "republic-of-lucca", "level": 0, "relation": "sovereign", "kind": "state", "label_rank": 4, "group": "italian-states" },
    "Brushed Pottery culture": { "polity": null, "kind": "culture", "label": { "zh": "刷紋陶文化", "en": "Brushed Pottery culture" } },
    "?": { "drop": true }
  }
}
```

各欄位的意義：

| 欄位 | 意義 |
|---|---|
| `polity` | 政權實體 id。這個實體必須存在，至少是 stub。 |
| `level` | 0 代表主權政權；1 代表複合體的成員，必須同時填 `parent`。 |
| `relation` | `sovereign`、`member`、`vassal`、`tributary`、`personal-union`、`colony`、`occupied`、`contested` 之一。 |
| `kind` | `state`、`culture`、`unclaimed` 之一。`culture` 只畫淡色紋理，不當作國家。 |
| `label_rank` | 1 到 4。數字越大，越晚才顯示標籤；小邦設為 4，並加上 `group`。 |
| `suzerain` | 宗主政權的實體 id。附庸、朝貢、共主邦聯必填。前端會用宗主的色相加上紋理來畫。 |
| `drop: true` | 捨棄這個 feature，直接顯示為陸地。 |
| `merge_into` | 把這個 feature 併入另一個 NAME。用於上游把同一個政權切成多塊的情況。 |
| `fix_note` | **只要修正了上游的錯誤，就必填**，寫明理由。 |

**群組名稱**：可在 maps 頂層加上 `"groups": { "italian-states": { "zh": "義大利諸邦", "en": "Italian states" } }`。

**鍵的寫法**：
- 一般用上游的 NAME 字串，必須逐字相同，包含結尾空白。NAME 為 null 或空字串的 feature，鍵寫 `""`。
- 要指定單一 feature 時，用 `"#<索引>"`，索引就是它在 `names/<id>.json` 的 `features` 陣列中的位置（從 0 起算）。`"#<索引>"` 優先於 NAME。
  - 典型用途：上游把真實疆域放在無名 feature 上（例如 s1994 的瑞士國土）；或同名的多塊需要分給不同政權。
- `names` 檔中的 `dropped` 陣列，列的是裁切後已經消失的 feature，**不需要**對應；有需要時在 `fix_note` 中說明。

修正上游錯誤時的原則：
- **不捏造幾何**。如果上游的形狀大錯，在 `fix_note` 記下來並回報給主 session，由 geodata-engineer 在 `data/snapshots/overrides/` 加入有出處的修正。
- 疆界本來就是示意性近似，不要追求測繪精度。

### 3. 設定適用年份與說明（historian）

`meta/<id>.json` 的格式：

```json
{
  "id": "s1650", "year": 1650, "from": 1648, "to": 1700,
  "source": "hb:world_1650@4b5039e5",
  "caption": { "zh": "1650 年：[[peace-of-westphalia|西發里亞和約]]之後", "en": "1650: after the Peace of Westphalia" },
  "note": { "zh": "示意性近似，非測繪邊界。神聖羅馬帝國內部諸邦未細分。" }
}
```

- `from`／`to` 是半開區間 `[from, to)`，代表這張快照「最能代表」的期間。
  - **不要自動填到下一個快照的年份。**要依史實判斷：一旦疆域大幅改變（例如 1453 年君士坦丁堡陷落），就應該結束。
- 相鄰快照的區間可以留空。這段期間在時間軸上會顯示「這段期間沒有快照，顯示最近的 ○○ 年」。
- 區間不可以重疊。

### 4. 檢查

```bash
npm run check   # 會跑 snapshot lint：maps 是否涵蓋所有 NAME、polity 是否存在、區間是否重疊、生命週期
```

- **生命週期 lint**：如果政權的 `time.end` 早於快照的 `to`，會發出警告。執行期會把這塊疆域畫暗，並註明滅亡年份。
- geodata-engineer 另外要跑 `node scripts/geo/audit-topology.mjs --check`。

## 碎片化原則（神聖羅馬帝國、日耳曼邦聯、義大利諸邦）

- 預設只畫 level 0。複合體以母體外框呈現；上游把成員拆開時，在建置時依 `parent` 溶解出外框。
- 成員設為 level 1，填上 `parent`。只有在使用者打開「顯示帝國成員」（`layers=members`）時才畫。
- 上游沒有細分成員時，**不要編造**成員的幾何。改在該政權實體的 `detail.members` 列出成員 id。
