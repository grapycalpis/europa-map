# 歐陸時序 · Chronicles of Europa

**歐洲與地中海世界的歷史互動地圖，時間從西元前 509 年到今天。**

- 拖動時間軸，看疆域如何變遷。
- 點一座城市，看它的名稱和統治政權如何更迭。
- 點一個人物，看他一生的行跡。
- 點一場戰役，看雙方的攻守路線。

內文裡出現的每個人名、戰役、條約、政權、地名、概念，都能點開「補課」，延伸學習。

> [!NOTE]
> 本專案**改作自[江山時序](https://github.com/DeanChensj/jiangshan-map)**（DeanChensj/jiangshan-map，GPL-3.0），屬於**非官方的衍生專案**，並非江山時序的官方網站。我們借用了原專案的地圖引擎思路、幾何編碼、拓撲稽核、出處稽核、效能預算與 URL 協議。借用的檔案都保留了原版權宣告並註明修改，詳見 [docs/reference-analysis.md](docs/reference-analysis.md)。

> [!IMPORTANT]
> 地圖上的歷史疆界是**示意性近似，不是測繪邊界**，請勿當作精確或權威的邊界引用。

## 特色

- **補課系統**：
  - 滑過連結，會出現小卡，內容有摘要、年份、類型，以及維基百科連結。維基連結優先指向中文版（台灣用字），沒有中文條目時退回英文版。
  - 點擊連結，站內會跳轉到該年份與地點，或開啟實體面板。
  - 每個事件都附「補課」區塊，包括「先讀這個」的先修連結、前因、後果、關鍵人物。
  - 另有概念詞彙表，收錄封建制度、選帝侯、教宗國等概念。
- **出處可查**：
  - 事件、人物、行跡站點、城市沿革都附有出處，格式是「著作加章節或頁碼」。
  - 出處由另一個沒參與撰寫的查核流程獨立核對；無法確認的會標示出來。
- **台灣譯名**：鄂圖曼、拿破崙、查理曼、神聖羅馬帝國……統一由譯名表管理，並由 lint 阻擋中國大陸用語。
- **輕量**：
  - 靜態網站，部署在 GitHub Pages。
  - 原生 ES modules，執行期零依賴，只用系統字型。
  - 首屏有效能預算把關。

## 深連結

| 網址 | 效果 |
|---|---|
| `?year=1815&place=vienna` | 1815 年的維也納 |
| `?event=battle-of-waterloo` | 滑鐵盧戰役，含補課區塊與攻守路線 |
| `?person=napoleon` | 拿破崙的行跡 |
| `?entity=feudalism` | 詞彙表：封建制度 |
| `?lang=en` | 英文介面 |

完整規格見 [docs/url-protocol.md](docs/url-protocol.md)。

## 開發

需要 Node 26 以上；地形處理另外需要 [uv](https://docs.astral.sh/uv/)。

```bash
npm ci
npx playwright install chromium   # 端對端測試用
npm run build                     # 建置到 dist/
npm run serve                     # http://localhost:8787/europa-map/
npm run check                     # 開發模式 lint
npm run ci                        # 完整 CI
```

架構、資料 schema 與各階段計畫見 [docs/PLAN.md](docs/PLAN.md)；開發規範見 [CLAUDE.md](CLAUDE.md)。

## 資料來源與授權

- **程式碼與本專案整理的資料**：[GPL-3.0](LICENSE)。
- **各資料來源**：授權與用途逐一列在 [data/SOURCES.md](data/SOURCES.md)。主要來源有：
  - [aourednik/historical-basemaps](https://github.com/aourednik/historical-basemaps)：GPL-3.0，用於疆域
  - [Natural Earth](https://www.naturalearthdata.com/)：公眾領域，用於底圖與地形
  - [Wikidata](https://www.wikidata.org/)：CC0
  - [Pleiades](https://pleiades.stoa.org/)：CC BY 3.0
- **轉載與再利用**：請註明「歐陸時序」與「改作自江山時序」，並附上兩個專案的連結，以及上述原始來源。

發現錯誤？請[提交糾錯](https://github.com/grapycalpis/europa-map/issues/new?template=data-error.yml)，最好附上出處。
