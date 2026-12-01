# 資料來源與授權

本檔列出歐陸時序使用的每一個資料來源、授權查證結果與用途。**新增來源前必須先在這裡登記，並確認授權與 GPL-3.0 相容。**授權不明、非商業條款、商業圖資一律不用。

| 來源 | 版本／釘選 | 授權（查證結果與依據） | 用途 | 狀態 |
|---|---|---|---|---|
| [aourednik/historical-basemaps](https://github.com/aourednik/historical-basemaps) | commit `4b5039e50d8d2464b065bd76ad6086cd4597108d`（2026-11-02） | GPL-3.0（repo 的 LICENSE 檔，GitHub API 也判定為 `gpl-3.0`） | 疆域快照的起點；經裁切、投影、重新對應並修正 | 採用 |
| [Natural Earth](https://www.naturalearthdata.com/) | 5.x（naciscdn.org） | 公眾領域（官網 Terms of Use：“All versions of Natural Earth raster + vector map data … are in the public domain”） | 陸地、海岸、河流、湖泊、現今國界、`SR_HR` 暈渲 | 採用 |
| [Wikidata](https://www.wikidata.org/) | 建置時查詢，結果快取在 `data/cache/wikidata.json` | CC0 | QID、維基百科 sitelinks、生卒年與座標的交叉檢查、zh-tw 標籤參考 | 採用 |
| [Pleiades](https://pleiades.stoa.org/) | 依需要查詢 | CC BY 3.0（網站頁尾：“Creative Commons Attribution 3.0 License”） | 古代地名的座標與 ID；使用時標示來源 | 採用 |
| [江山時序 jiangshan-map](https://github.com/DeanChensj/jiangshan-map) | commit `f2dbc59a65e8b26835852b1d6aefb44b180b2c0e`（2026-11-30） | GPL-3.0 | 借用的程式碼與演算法（各檔案保留原版權宣告並註明修改） | 採用 |
| [OpenCC](https://github.com/BYVoid/OpenCC) 字表（經由 npm `opencc-js` 1.4.2） | 1.4.2 | Apache-2.0（OpenCC）；opencc-js 為 MIT | 只在建置時使用：zh-tw lint 用來偵測簡體字，不打包進網站 | 採用（devDependency） |
| 國家教育研究院「樂詞網」 | 線上查詢 | 政府資料開放授權 | 台灣譯名的**查證依據**；只引用個別詞條，不批次複製 | 參考 |
| DARE（Digital Atlas of the Roman Empire） | — | 程式碼為 Apache-2.0（GitHub `johaahlf/dare`）；**資料授權查不到**，官網無法連線 | — | 暫不使用 |
| CShapes 2.0（ETH Zürich） | — | CC BY-NC-SA 4.0（ETH 官網） | — | **不用**：非商業條款與 GPL-3.0 不相容 |
| Eurostat GISCO | — | 限非商業使用，且須標示 EuroGeographics 版權（GISCO 下載頁的 Copyright notice） | — | **不用**：與 GPL-3.0 不相容；而且 Natural Earth 已足夠 |
| 維基百科正文 | — | CC BY-SA 4.0 | — | **不複製**：摘要一律原創，只放外部連結 |
| Euratlas 等商業圖資 | — | 商業授權 | — | **不用** |

## 史料出處

事件、人物、行跡與沿革引用的著作，登錄在 `data/sources/works/`，各附開放程度（`access`）。引用公版譯本時只摘錄 25 字以內。

## 已知限制

- **historical-basemaps 的出處**：上游 README 自述是從多處收集改作而來（包括 ThinkQuest 學生作品、網路典藏），原始出處並不完整；精度只適合洲際尺度。本專案以它為起點，經 historian 逐一審查對應與時代錯置，修正都在 `data/snapshots/maps/*.json` 的 `fix_note` 留下理由。**所有疆界都是示意性近似，非測繪邊界。**
- **古今地形差異**：底圖的海岸線與河道是現代 Natural Earth 資料，沒有呈現古今變遷（例如拉溫納潟湖、須德海、愛菲索斯淤積）。schema 已預留 `hydro-eras` 欄位，MVP 不處理。
- **沿海無主細帶**：historical-basemaps 的海岸線比 Natural Earth 粗。用陸地遮罩裁切後，每張快照沿海約有 9 萬 km² 寬度不到 6 km 的細帶不屬於任何政權，小島也是如此。為了不替上游指定領土歸屬，這些地方**不自動併入**相鄰政權，畫面上只顯示地形底色。
- **現今國界**：採用 Natural Earth 預設的 admin-0（事實控制線版本）。爭議地區（克里米亞、北賽普勒斯、科索沃等）以國際普遍承認的邊界為準，另加中性註記。
