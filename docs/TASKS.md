# 任務清單

每個階段結束時更新本檔並 commit。詳細規格見 [PLAN.md](PLAN.md)。

## 階段 0：研究與計畫
- [x] 三個 Explore agent 平行分析江山時序
- [x] 資料來源授權逐一查證
- [x] Plan agent 審查草稿，修正後送審
- [x] `docs/reference-analysis.md`
- [x] `docs/PLAN.md`（2026-11-30 審核通過）

## 階段 1：骨架、引擎、底圖、時間軸、CI 骨架
- [x] Node 26、devDependency、Playwright Chromium
- [x] LICENSE、README（含改作聲明）、CLAUDE.md、site.config.json
- [x] `.claude/` hooks、6 個 skill、12 個 agent
- [x] `docs/url-protocol.md`
- [x] 最小版 lint：schema、markup、zh-tw、sources、wiki-url
- [x] Natural Earth 底圖與地形（geodata-engineer）
- [x] 投影器、SVG 圖層、相機、時間軸、router、i18n、手機版面（frontend-engineer）
- [x] ci.yml、deploy-pages.yml、效能基準

## 階段 2：疆域快照
- [x] fetch、prepare-snapshot、36 個年份的 NAME 清單
- [x] Wikidata 解析器與分級檢查
- [x] 譯名表種子與中國大陸用語清單
- [x] 各時代的 maps、meta、polity 實體
- [x] VLQ 打包、拓撲稽核
- [x] 快照切換、成員圖層、標籤避讓、政權卡
- [x] 爭議區依 Natural Earth disputed areas 切出（occupied／contested 獨立單位）
- [x] 爭議政權出處：10 筆全數 verified（1 筆 failed 經原作者修正後複查通過）
- [ ] 上游幾何錯誤待修（見 docs/snapshot-issues.md，列為後續工作）

## 階段 3：實體庫與補課
- [ ] 嚴格 lint、出處稽核加帳本比對、未連結提及報告
- [ ] 實體名冊與 40 個概念
- [ ] 富文本、小卡、補課 UI、詞彙表
- [ ] 人物與概念的查核

## 階段 4：內容
- [ ] 40 座城市沿革
- [ ] 60 個事件（含補課區塊）
- [ ] 10 條人物行跡
- [ ] 戰役攻守路線
- [ ] 查核、潤稿、補連結

## 階段 5：搜尋與對外介面
- [ ] 搜尋
- [ ] 深連結全功能、測驗
- [ ] 靜態專題頁、sitemap、llms.txt
- [ ] europaAPI、WebMCP、MCP server、europa-atlas skill

## 階段 6：全面 QA
- [ ] Playwright 全套測試、版面、效能
- [ ] 盲查 20 個事件
- [ ] CI 全綠
