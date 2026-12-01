# 歐陸時序 · Chronicles of Europa

本專案是歐洲加地中海世界的歷史互動地圖，時間從西元前 509 年到今天。使用者可以拖動時間軸看疆域變遷、點城市看沿革、點人物看行跡、點戰役看攻守路線。內文中的每個實體都能點開「補課」。

- 介面以台灣繁體中文為主，英文為輔。
- 本專案改作自江山時序（DeanChensj/jiangshan-map @ `f2dbc59a`），授權為 **GPL-3.0**。
- 完整計畫見 `docs/PLAN.md`；原專案分析見 `docs/reference-analysis.md`。

## 硬性規則（不得違反）

1. **授權**
   - 每一個資料來源都必須查證授權，並記錄在 `data/SOURCES.md`。授權不明的來源、非商業授權（CShapes、GISCO）、商業圖資（Euratlas）一律不用。
   - 從江山時序借用的程式碼要保留檔頭：`Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, <YYYY-MM>.`
2. **出處**
   - 以下內容都必須附出處：event、battle、treaty、person、每個行跡站點、每筆城市沿革、concept。
   - 出處格式為「著作 + 章節或頁碼」，並附上自己實際開過的證據網址與原文摘錄（≤25 字）。
   - **嚴禁捏造書名、頁碼或摘錄。**只用維基百科或 AI 輸出當出處，一律不算數。
   - 查核必須由**沒參與撰寫**的 `fact-checker` 進行，結果寫在 `data/checks/`。
   - 無法確認的出處標為 unverified，UI 會低調顯示。
3. **疆界**：地圖與面板一律註明「示意性近似，非測繪邊界」。上游資料有錯就修正，並在 `fix_note` 寫下理由；**不捏造幾何**。
4. **台灣譯名**
   - 人名、地名、政權名一律用台灣通行譯名，以 `data/glossary/zh-tw.json` 為準。
   - 內文不得出現中國大陸用語，例如「奧斯曼帝國」「信息」「意大利」。別名欄位可以放這些寫法，供搜尋使用。
   - 標點用全形，引號用「」『』。
5. **內文連結**
   - 富文本只允許兩種標記：`[[id]]`、`[[id|顯示文字]]`。
   - 每段第一次提到某個實體就加連結。
   - 連結指向不存在的 id，CI 就會失敗。
   - `data/` 裡禁止手寫 `wikipedia.org` 網址；維基連結一律在建置時由 Wikidata 解析產生。
6. **輕量**
   - 靜態網站，可部署到 GitHub Pages。
   - 執行期零依賴，使用原生 ES modules，只用系統字型。
   - 遵守首屏效能預算（`scripts/perf-budget.mjs`）。
7. **URL 協議**：照 `docs/url-protocol.md`。站內連結一律用相對路徑，因為部署在 `/europa-map/` 底下。

## 目錄

| 路徑 | 內容 |
|---|---|
| `site/` | 前端原始碼，直接上線，不轉譯。`js/core/` 不准碰 DOM（Node 測試、CLI、MCP 會直接匯入）；`js/ui/` 放 DOM 相關程式碼 |
| `dist/` | `npm run build` 的產物（gitignore）。部署上傳的就是這個資料夾 |
| `data/entities/<type>/<id>.json` | 實體，單一真實來源。type 有 person、battle、event、treaty、polity、place、concept |
| `data/checks/<id>.json` | 查核結果，只有 fact-checker 能寫 |
| `data/snapshots/{meta,maps,geo}/` | 疆域快照：說明、上游名稱對應、已投影的幾何 |
| `data/basemap/` | 底圖向量（已投影） |
| `data/sources/works/<id>.json` | 著作書目 |
| `data/glossary/` | 譯名表、中國大陸用語清單 |
| `data/inbox/<agent>/` | 跨時代的實體請求 |
| `data/ledger/writes.jsonl` | hook 自動記錄的寫入帳本，**不要手改** |
| `data/cache/wikidata.json` | Wikidata 快取 |
| `scripts/` | 建置、lint、稽核、報告、地理處理 |
| `tests/unit/`、`tests/e2e/` | 單元測試、端對端測試 |
| `.claude/skills/`、`.claude/agents/` | 開發用的 skills 和 subagents |
| `skills/europa-atlas/` | 給終端使用者的 LLM 用的 skill |

## 常用指令

```bash
npm run build          # 建置到 dist/（只有主 session 執行）
npm run serve          # 在 http://localhost:8787/europa-map/ 提供 dist/
npm run check          # 唯讀的開發模式 lint，subagent 用這個
npm run lint           # 嚴格模式 lint（CI 用這個）
npm run audit:sources  # 出處與查核稽核
npm run test:unit
npm run test:e2e       # Playwright，需要先 build
npm run ci             # 完整 CI：build → lint → audit → perf → unit → e2e
npm run report:unlinked  # 未加連結的提及報告，輸出到 reports/
```

地形處理用 Python：`uv run scripts/geo/terrain.py`。腳本用 PEP 723 宣告依賴，需要 Python 3.11 以上，不要用系統的 3.9。

## 協作規則

- **只有主 session 會 commit 和 push。**subagent 不執行任何 git 寫入指令。
- **只有主 session 會跑 `npm run build`**（它會寫入 `dist/`）。subagent 只跑唯讀的 `npm run check`、`npm run test:unit`。
  - subagent 需要預覽時，要建置到自己的私有目錄：`node scripts/build/build.mjs --out .cache/build-<agent>`。
  - 然後用 `node scripts/serve.mjs --dir .cache/build-<agent> --port <自選>` 提供服務。
- 每個 agent 只能寫自己被分配的路徑。`.claude/hooks/guard-paths.mjs` 會依 `agent_type` 強制執行，越界的寫入會被拒絕。
- 多人會寫的資料一律「一筆一檔」，不要把多個實體塞進同一個檔案。
- **`data/` 底下的檔案一律用 Write 或 Edit 工具寫入**，不要用腳本或 shell 重新導向批次產生。原因是寫入帳本只記錄工具寫入，用腳本寫的話，帳本會漏記，出處稽核就無法確認誰寫過哪個檔案。
- 跨時代的實體需求，寫一個請求檔到 `data/inbox/<自己的 agent 名>/<id>.json`，由 entity-linker 合併。
- historian 不要手打 Wikidata QID，由 entity-linker 查詢後填入。
- 查核者只能拿到出處和要驗證的主張，不讀作者的推理過程，而且必須自己重新抓證據。

## 程式風格

- 使用原生 ES modules（`.js`、`.mjs`），不用 TypeScript，不用框架。
- 註解可以寫繁中。
- 富文本只能解析成 DOM 節點，**不得使用 innerHTML 插入資料內容**。
- 年份一律用歷史紀年：負數代表西元前，沒有 0 年。日期存成 `{y, m, d, calendar}`。
- 幾何在建置時就投影成地圖座標（1 單位 = 1 km，Y 向南），規格見 `site/js/core/projection.js`。
- JSON 一律用兩格縮排，結尾換行。

## Commit 規範

- 每個階段結束時 commit 並 push 到 `origin main`。
- 訊息第一行格式為 `<type>: phase N — <摘要>`，內文條列重點。
- 結尾附上：

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  ```
