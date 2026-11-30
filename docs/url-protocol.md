# 深連結 URL 協議

本協議沿用江山時序的參數文法，並補上 `entity` 參數、瀏覽器上一頁／下一頁的處理，以及相對於部署根目錄（BASE）的連結規則。實作位置：
- `site/js/core/url.js`：純函式，不碰 DOM，Node 測試可直接匯入。
- `site/js/ui/router.js`：把解析結果套用到畫面上。

## 1. 參數

| 參數 | 值 | 意義 |
|---|---|---|
| `year` | 整數 | 時間軸年份。詳見 §2。 |
| `place` | 地點實體 id | 開啟城市沿革面板，鏡頭飛到該地。 |
| `person` | 人物實體 id | 開啟人物面板；若有行跡，畫出行跡。 |
| `event` | event／battle／treaty 實體 id | 開啟事件面板（含補課區塊與攻守路線），時間軸跳到事件年份。 |
| `entity` | 任何實體 id | 通用入口。收到後依實體類型改寫成標準參數，見 §3。 |
| `stop` | 從 0 起算的整數 | 搭配 `person`，指定行跡的站點。 |
| `lang` | `zh-TW`（預設）或 `en` | 介面語言，詳見 §2。 |
| `layers` | 以逗號分隔，例如 `members,terrain-off` | 圖層開關。 |
| `center` | `lon,lat` | 鏡頭中心（經緯度）。 |
| `zoom` | 1–8 的數字 | 縮放倍率；1 代表看到整個畫框。 |
| `quiz` | `locate` | 開始「找地點」測驗。 |
| `q` | 字串 | 執行一次搜尋並選取第一個結果。這是一次性參數。 |

## 2. 參數值的解析規則

### `year`
- 接受以下寫法：`-509`、`509bc`、`509bce`、`前509`、`西元前509`。
- 歷史紀年沒有 0 年：
  - 遇到 `0`，往目前移動的方向修正成 `-1` 或 `1`。
  - 第一次載入、沒有移動方向時，一律改成 `1`。
- 超出範圍時，夾到 `site.config.json` 設定的 `timeline.start` 到 `timeline.end` 之間。

### `lang`
接受以下寫法，大小寫不拘：

| 寫法 | 視為 |
|---|---|
| `zh-tw`、`zh-hant`、`tw`、`hant`、`zh` | `zh-TW` |
| `en` | `en` |

### 非法值
- 不認得的 id 或無法解析的值，一律忽略。
- 忽略時在 console 發出一則 `warn`，不讓頁面出錯。

## 3. 標準參數與 `?entity=` 改寫

每種實體類型都有一個「標準參數」：

| 實體類型 | 標準參數 |
|---|---|
| battle、event、treaty | `?event=<id>` |
| person | `?person=<id>` |
| place | `?place=<id>`，同時保留或補上 `year` |
| polity、concept | `?entity=<id>` |

`?entity=<id>` 可以接受任何類型。載入後，用 `history.replaceState` 把網址改寫成該類型的標準參數。

舉例來說，`?entity=battle-of-waterloo` 會變成 `?event=battle-of-waterloo`。

## 4. 優先順序

**面板**由一個參數決定。若同時出現多個，只採用最優先的一個：

`event` > `person` > `place` > `entity`

**時間軸**只由 `year` 決定：
- 有給 `year`，就以它為準。
- 沒給 `year`，就依面板決定：
  - 事件：`time.start`
  - 人物：有指定 `stop` 時取該站的年份；沒有就取 `time.start`
  - 地點：保留目前的年份
  - 政權：取最近一個含有該政權的快照年份

**鏡頭**的決定方式：
- 有給 `center` 或 `zoom`，就照用。
- 都沒給，就用面板的預設：飛到事件、地點或行跡上。

## 5. 瀏覽器歷史紀錄

| 動作 | 寫法 |
|---|---|
| 開啟或關閉面板、切換到另一個實體 | `history.pushState`，按上一頁可以回到原本的面板 |
| 拖動時間軸、移動鏡頭、切換圖層 | `history.replaceState`，延遲 400 ms 才寫；播放或拖動時暫停寫入 |
| `popstate` | 重新解析網址，還原面板、年份與鏡頭；不再寫回網址 |

- 頁面剛載入、使用者還沒有任何互動（pointerdown、keydown、wheel）時，不寫回網址。這條沿用江山時序的做法。
- 只要使用者一移動，`q`、`quiz` 這類一次性參數就從網址中移除。

## 6. 連結與 BASE

部署位置：
- 正式環境：`https://grapycalpis.github.io/europa-map/`
- 本機 `npm run serve`：同樣使用 `/europa-map/` 前綴，讓路徑與正式環境一致。

連結的寫法：
- **所有站內連結都用相對路徑**，不寫死網域，也不以 `/` 開頭。
  - 主頁面裡的實體連結寫成 `./?entity=<id>`（富文本渲染器產生的 `href`）。
  - 靜態專題頁位在 `topics/<type>/<id>.html`。這些頁面回到地圖的連結由建置程式計算相對路徑，例如 `../../?event=<id>`。
- **頁內攔截**：主頁面裡帶有本協議參數的 `<a>`，點擊時由 router 攔截，在頁內處理，不重新載入。
  - 攔截只在一般點擊時發生。按住修飾鍵（Ctrl、⌘、Shift、Alt）或用中鍵點擊時，照瀏覽器預設行為開新分頁。

## 7. 範例

| 網址 | 效果 |
|---|---|
| `?year=1815&place=vienna` | 時間軸在 1815 年，開啟維也納的沿革面板 |
| `?event=battle-of-waterloo` | 時間軸跳到 1815 年，鏡頭飛到滑鐵盧，開啟補課區塊 |
| `?person=napoleon&stop=3` | 拿破崙行跡的第 4 站 |
| `?entity=feudalism` | 開啟詞彙表面板中的「封建制度」 |
| `?entity=holy-roman-empire&layers=members` | 開啟神聖羅馬帝國的政權面板，並顯示帝國成員 |
| `?year=-216&center=16.13,41.31&zoom=5&lang=en` | 英文介面，西元前 216 年，鏡頭對準坎尼附近 |
