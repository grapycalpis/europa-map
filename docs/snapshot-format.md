# 疆域快照執行期資料格式

本文件定義疆域快照在建置後的資料格式。`scripts/build/snapshots.mjs` 讀取三份來源，產生本文件描述的檔案，前端再透過 `site/js/ui/map.js` 的 `setSnapshot()` 讀取。

| 來源 | 內容 | 撰寫者 |
|---|---|---|
| `data/snapshots/geo/*.geojson` | 幾何 | geodata-engineer |
| `data/snapshots/maps/*.json` | 上游名稱對應到政權 | historian |
| `data/snapshots/meta/*.json` | 適用年份與說明 | historian |

## `dist/data/snapshots/index.json`

```jsonc
{
  "v": 1,
  "first": "s1815.json",                // 預設年份對應的快照，屬於首屏資料，計入效能預算
  "snapshots": [
    { "id": "s1815", "year": 1815, "from": 1815, "to": 1830, "file": "s1815.json",
      "caption": { "zh": "…（富文本）", "en": "…" }, "note": { "zh": "…", "en": "…" } }
  ]
}
```

- `polities` 是政權 id 到快照 id 清單的對照，格式為 `{ "<polity-id>": ["s1650", "s1715", ...] }`。
  - level 0、level 1，以及建置時溶解出的母體外框都列入；`culture:`、`unclaimed:` 開頭的不列。
  - 每個政權底下的快照依年份排序；政權 id 本身依字母排序。
  - 用途：`?entity=<政權>` 沒有指定年份時，跳到最近一張含有該政權的快照。
- `snapshots` 依 `from` 排序。
- 選快照的規則：
  - 年份落在某個快照的 `[from, to)` 區間內，就用那個快照。
  - 年份落在兩個快照之間的空檔，就用區間最接近的那個，並在時間軸上提示「本期無快照，顯示最近的○○年」。

## `dist/data/snapshots/<id>.json`

```jsonc
{
  "id": "s1815", "year": 1815,
  "polities": [                          // level 0：主權政權、文化區、附庸
    { "id": "kingdom-of-prussia",        // 政權實體 id；文化區用 "culture:<slug>"
      "zh": "普魯士王國", "en": "Kingdom of Prussia",
      "kind": "state",                   // state | culture | unclaimed
      "rel": "sovereign",                // relation 的值域見 add-territory-snapshot skill
      "suz": null,                       // 附庸或朝貢對象的宗主政權 id
      "rank": 1,                         // label_rank，1–4
      "group": null,                     // 小邦群組，例如 "italian-states"
      "color": "#5a7d9a",                // 取自政權實體的 detail.tint；沒有就依 id 雜湊挑色
      "start": 1701, "end": 1918,        // 政權存續年份，供生命週期畫暗用
      "label": [512.3, -2890.1],         // 標籤位置（地圖座標），取最大多邊形的內部點
      "area": 280000,                    // 面積（km²），決定標籤避讓的優先序
      "rings": [["<外環>", "<洞>"], ["<另一塊的外環>"]] }   // codec 編碼的多塊多邊形
  ],
  "members": [                           // level 1：複合體的成員，只在 layers=members 時繪製
    { "...": "欄位同上", "parent": "german-confederation" }
  ],
  "groups": [ { "id": "italian-states", "zh": "義大利諸邦", "en": "Italian states", "label": [x, y] } ]
}
```

### 欄位補充

- **座標**：`label` 與 `groups[].label` 都是地圖座標，單位 km，Y 向南，精確到 0.1 km。
- **非實體 id**：
  - 文化區一律用 `culture:<slug>`，slug 取自 maps 的 `label.en`，沒有時改用鍵名。
  - `kind: "unclaimed"` 比照辦理，用 `unclaimed:<slug>`。
  - 這兩種 id 都不是實體 id，前端不寫進網址。
- **`suz`**：取自 maps 的 `suzerain` 欄位，也接受 `suz`。
- **群組名稱**：依序取用 maps 的 `groups: {<id>: {zh, en}}`、同 id 的實體名稱，都沒有時才用 id 本身。
- **`rank` 預設值**：maps 沒寫 `label_rank` 時，state 為 3，culture 為 4。

### 建置時的處理規則

- **合併**：上游的多個 feature 若對應到同一個 `polity`（直接對應，或經 `merge_into` 指定），合併成一個多塊多邊形。
- **捨棄**：標記 `drop: true` 的 feature 直接捨棄。
- **溶解**：level 1 成員指向的 `parent`，若在 level 0 沒有自己的 feature，就把該 parent 底下的成員溶解，產生母體的外框。
- **繪製順序**：先畫 `culture`，再畫 `state`；`state` 依面積由大到小繪製，讓小政權疊在上層、點得到。
