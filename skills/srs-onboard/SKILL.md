---
name: srs-onboard
description: >
  SRS 專案狀態診斷與 mentor（唯讀）。
  當用戶輸入「我是新來的」「這個專案怎麼用」「怎麼開始」「第一次用」「SRS 是什麼」
  「SRS 怎麼運作」「orientation」觸發 Mode 1（新手導覽）；
  輸入「plugin 設定對嗎」「健檢」「check my setup」「看一下專案狀態」「驗證設定」
  觸發 Mode 2（健檢報告）；
  輸入「我卡住了」「我不知道該做什麼」「現在該做什麼」「下一步」「狀態如何」
  「srs status」「R0001 跑到哪了」觸發 Mode 3（進度診斷）。
  本 skill 絕對不修改任何檔案，只讀取、診斷、建議。
---

# srs-onboard — 專案狀態診斷與 mentor

## 定位（Read-Only Contract）

本 skill 是**純診斷用途**的 mentor。它讀取專案現況、判斷使用者處於工作流程
的哪個位置，並以中文給出下一步建議。

**鐵則**：
- **不** Write、Edit、mkdir、rm 任何檔案
- **不**自動觸發其他 skill（srs-check / srs-sync / srs-publish-notion 等）
- **不**假設專案內容——一律從實際檔案讀取
- **不**硬編碼任何特定專案或客戶名稱

若發現缺少的檔案或設定，輸出推薦的 skill 指令，讓使用者**手動決定**是否執行。

## When to Activate

- 使用者第一次接觸專案、想知道「這是什麼」「怎麼開始」 → Mode 1
- 使用者想確認設定齊全與否、要求「健檢」「驗證」「看一下狀態」 → Mode 2
- 使用者卡住、不知道下一步、要查 RID 進度 → Mode 3
- 觸發詞同時符合多個模式時，依優先順序：**Mode 3 > Mode 2 > Mode 1**

---

## 三種模式總覽

| 模式 | 觸發情境 | 診斷深度 |
|------|----------|----------|
| **Mode 1** 新手導覽 | 「我是新來的」「怎麼開始」「orientation」「第一次用」「SRS 是什麼」 | 淺：概念說明 + 指向文件 |
| **Mode 2** 健檢報告 | 「plugin 設定對嗎」「健檢」「check my setup」「看一下專案狀態」「驗證設定」 | 中：逐項核對必要檔案與設定 |
| **Mode 3** 進度診斷 | 「我卡住了」「下一步」「現在該做什麼」「狀態如何」「srs status」「R0001 跑到哪了」 | 深：讀取 workflow state，找最遠已完成點，給具體下一步 |

---

## Step 1: 環境快速偵測（所有模式都執行）

使用 Glob 與 Read 偵測下列項目，結果供後續模式使用：

```
A. repo root 是否有 CLAUDE.md？
   → Glob: CLAUDE.md
   → 若有：讀取並確認含「需求清單」「術語對照表」「子系統對照」章節

B. 是否有 *-SRS/ 批次目錄？
   → Glob: *-SRS/
   → 記錄所有 batch ID（例如 3-B、4-A）

C. 各 batch 的 src/ 下有哪些 R*.md？
   → Glob: {batch}-SRS/src/R*.md（對每個 batch 執行）

D. 是否有 .claude/notion-mapping.json？
   → 若有：讀取，記錄每個 batch 的 child_page_id 是否已填寫

E. 是否有 .claude/workflow-state.json？
   → 若有：讀取，記錄每個 batch / rid 的 check / sync 時間戳與 last_publish

F. Notion API 發佈管道是否可用？
   → 啟發式判斷：
     1. `.mcp.json` 存在且包含 `notionApi` server 設定 → 記為「mcp 可用」
     2. 環境變數 `NOTION_TOKEN` 有設定（或 `.env` 檔可讀到） → 記為「token 可用」
     3. 兩者皆有 → 「可用」；皆無 → 「不可用」
```

## Step 2: 模式選擇邏輯

```
觸發詞 → 是否匹配 Mode 3 觸發？
  是 → 執行 Step 5（進度診斷）
  否 → 是否匹配 Mode 2 觸發？
    是 → 執行 Step 4（健檢報告）
    否 → 執行 Step 3（新手導覽）
```

所有模式在輸出前，先輸出 Step 1 偵測到的基本環境摘要（2–4 行），讓使用者
知道 skill 看到了什麼。

---

## Step 3: Mode 1 — 新手導覽

**目標**：讓新使用者在 60 秒內理解這個專案的用途與基本操作方式。

### 3.1 概念簡介（不超過 5 點）

1. 本專案 `.claude/skills/` 下的 SRS skill 管線把**檢核、整合、發佈**三件事各自封裝成一個 skill
2. 需求內容存放在本 repo 的 `{batch}-SRS/src/R*.md`，skill 只提供工具
3. 日常操作透過自然語言觸發：「審查 R0001」→ 「SYNC R0001」→ 「PUBLISH」
4. `.claude/workflow-state.json` 記錄每份需求跑到哪一步，確保順序不被跳過
5. `.claude/scripts/publish-to-notion.js` 透過 Notion REST API 把文件推到 Notion workspace（需 `NOTION_TOKEN`）

### 3.2 環境偵測回饋

依 Step 1 結果給出針對性提示：

- **若缺 CLAUDE.md** → 說明需要在使用端 repo 建立 CLAUDE.md（含需求清單、術語表）
- **若無 *-SRS/ 目錄** → 推薦執行 `srs-setup` 初始化，再執行 `srs-new-batch {你的批次ID}`
- **若有批次但 Notion 發佈管道不可用** → 提示需要設定 `NOTION_TOKEN` 並確認 `.mcp.json` 就緒才能 PUBLISH
- **若一切齊全** → 直接提示可以從「審查 R0001」開始

### 3.3 深度文件指引

完整安裝與首次設定流程請見：
- `docs/INSTALL.md`（Notion MCP 授權、bootstrap Notion toggle / child page）
- `README.md`（概念說明、pipeline 圖示）

### 3.4 輸出報告

對照 `report-templates.md` 的「Mode 1 — 新手導覽範本」生成最終輸出。

---

## Step 4: Mode 2 — 健檢報告

**目標**：系統性確認每個必要檔案與設定，輸出 ✓/⚠/✗ 逐項報告。

### 健檢項目清單

| # | 檢查項目 | 通過條件 |
|---|----------|----------|
| H1 | `CLAUDE.md` 存在 | Glob 找到 |
| H2 | `CLAUDE.md` 含「需求清單」章節 | Read 後找到該標題 |
| H3 | `CLAUDE.md` 含「術語對照表」章節 | Read 後找到該標題 |
| H4 | `CLAUDE.md` 含「子系統對照」章節 | Read 後找到該標題 |
| H5 | 有至少一個 `*-SRS/` 批次目錄 | Glob `*-SRS/` 非空 |
| H6 | 各 batch 有 `src/` 目錄且含 R*.md | Glob 結果非空 |
| H7 | `.claude/notion-mapping.json` 存在 | Glob 找到 |
| H8 | `notion-mapping.json` 每個 batch 的 `parent_page_id` 已填寫 | 非 null / 非空字串 |
| H9 | `notion-mapping.json` 每個 batch 的 `child_page_id` 已填寫 | 非 null（null = 還沒首次發佈） |
| H10 | `.claude/workflow-state.json` 存在 | Glob 找到 |
| H11 | `workflow-state.json` 的 batch 清單與實際 `*-SRS/` 目錄一致 | 比對兩邊 key |
| H12 | Notion 發佈管道可用 | `NOTION_TOKEN` 已設定（env 或 `.env`）且 `.mcp.json` 含 `notionApi` server |
| H13 | 已知問題 cross-reference | **條件觸發**：H1-H12 至少一項 ⚠/✗ 才啟動；無命中 KI 時不產生輸出 |

**注意**：H9 `child_page_id = null` 表示尚未做過首次發佈，輸出 ⚠（非 ✗）
並建議執行 `PUBLISH` 做 Discovery（首次建立 child page）。

### H13 啟動規則

- **全綠跳過**：H1-H12 全 ✓ → H13 完全不執行（不讀 KNOWN_ISSUES.md、不產生
  「可能是已知問題」區段，避免噪音）
- **任一 ⚠/✗ 觸發**：啟動 lookup 流程 → 對照 `docs/KNOWN_ISSUES.md` 找符合
  的 KI 條目附加在報告尾端

H13 的詳細 lookup 流程、parser 陷阱（`H1` 不該匹配 `H10` 等字串相等邊界）、
KI 條目格式、絕不做的事，請讀 `h13-known-issues.md`。

### 4.4 輸出報告

對照 `report-templates.md` 的「Mode 2 — 健檢報告範本」生成最終輸出。

---

## Step 5: Mode 3 — 進度診斷

**目標**：讀取 workflow state，報告每個 rid 的進度，找出最遠已完成點，給出
最具體的下一步建議。

### 5.1 讀取狀態

1. 讀取 `.claude/workflow-state.json`（若不存在，推薦先執行 `srs-setup` 或
   `srs-check` 讓 Preflight 自動建立）
2. 讀取 `.claude/notion-mapping.json`（若存在）
3. 用 Glob 列出各 batch 的 `src/R*.md`（以 src 為準，state 可能漏掉新加的 rid）

### 5.2 比對 src vs state

對每個 batch，比對：
- src 中存在的 rid（Glob 結果）
- state 中有記錄的 rid（`records` 物件的 key）

若 src 有但 state 沒有 → 此 rid「從未跑過任何 skill」。

### 5.3 各 rid 進度分類

| 狀態 | 判斷條件 |
|------|----------|
| 未開始 | state 無此 rid 的任何記錄 |
| 已 check | `records.{rid}.check.ts` 存在，但無 `sync.ts` |
| 已 sync | `records.{rid}.sync.ts` 存在 |
| 已發佈 | 同 batch 的 `last_publish.ts` 存在（批次級，非 rid 級） |
| output 已漂移 | `last_sync_output_md5` 與 `output/requirements-{batch}.md` 的實際 md5 不符 |

md5 比對方式（唯讀 Bash）：
```bash
md5 output/requirements-{batch}.md   # macOS
# 或
md5sum output/requirements-{batch}.md  # Linux
```
與 state 中的 `last_sync_output_md5` 比對，不符則標記 ⚠ 漂移。

### 5.4 輸出進度表

對照 `report-templates.md` 的「Mode 3 — 進度診斷範本」生成最終輸出。每個
batch 一張表，再給「最高優先下一步」建議（依 `next-step-recipes.md` 的矩陣）。

---

## 下一步建議（快速參考）

最常見 4 種缺失的推薦行動如下；**完整 13 種缺失對應的矩陣請讀
`next-step-recipes.md`**：

| 偵測到的缺失 | 推薦行動 |
|--------------|----------|
| 無 `.claude/` 目錄或無 `workflow-state.json` | 執行 `srs-setup` |
| 無任何 `*-SRS/` batch 目錄 | 執行 `srs-new-batch {你的批次ID}` |
| rid 有 check.ts 但無 sync.ts | 執行 `SYNC {rid}` |
| rid 有 sync.ts 但 batch 無 last_publish.ts | 執行 `PUBLISH` |

本 skill 只輸出推薦，**不自動執行**——使用者必須手動觸發。

---

## Anti-Patterns

以下是 srs-onboard 最常踩的雷。每條都標明「錯／對」對比：

### 1. H13 KI 識別子用 substring match

**錯**：把 `Health check trigger: H1` 用 substring match 對照 `failed = {H10, H11}`
集合，誤命中（因為 `"H1"` 是 `"H10"` 的子字串）。

**對**：以逗號 + 空白 split 後做**字串相等**比對。`"H1"` ≠ `"H10"`、`"H1"` ≠ `"H12"`。
詳見 `h13-known-issues.md` 的 Lookup 流程第 5 步。

### 2. 健檢全綠仍 grep KNOWN_ISSUES.md

**錯**：H1-H12 全 ✓ 仍讀 `docs/KNOWN_ISSUES.md` 並輸出「查無已知問題」placeholder。

**對**：全綠時 H13 完全不執行——不讀檔、不產生任何 H13 區段。「查無已知問題」
這種文案會讓使用者誤以為 H13 主動保證了「這次沒踩任何已知雷」，但其實 H13
從未啟動過，沒做出任何 coverage 保證。

### 3. 自動觸發後續 skill

**錯**：Mode 2 健檢發現 H7 缺 `notion-mapping.json` → 自動執行 `srs-setup` 修。

**對**：只輸出推薦：「請執行 `srs-setup`」。read-only contract 的核心是
**讓使用者保持決策權**——本 skill 修任何東西，使用者就失去了「先看完報告再
決定要不要修」的機會。

### 4. 從過去 memory 假設專案設定

**錯**：上次跑過 srs-onboard 時 batch 是 `3-B`，這次直接假設仍是 `3-B`，不重新 Glob。

**對**：每次都從實際檔案讀取（Glob `*-SRS/` 拿 batch 清單、Read 對應 json
拿狀態）。Memory 用來記錄「這個專案的工作流程慣例」，不是用來快取「上次看到
的檔案內容」——那會在使用者剛新增 batch 後給出過時報告。

---

## 完成檢查

- [ ] 依觸發詞選定正確模式（Mode 3 > Mode 2 > Mode 1 優先順序）
- [ ] Step 1 環境偵測結果已在報告頂端顯示
- [ ] 報告以「下一步推薦」結尾，每項推薦包含具體 skill 指令
- [ ] 所有偵測都使用 Read / Glob / Bash（唯讀）完成
- [ ] **沒有修改任何檔案**（Write / Edit / mkdir / rm 皆未使用）
- [ ] 沒有自動觸發其他 skill
- [ ] 沒有硬編碼特定專案名稱或客戶名稱
- [ ] 對應 Mode 的報告範本已對照 `report-templates.md` 生成

---

## 不做什麼（Read-Only Boundary）

以下行為**絕對禁止**，即使使用者要求也不能做：

| 禁止行為 | 原因 |
|----------|------|
| Write / Edit 任何 `.md`、`.json` 或其他檔案 | 違反 read-only contract |
| 建立目錄（mkdir） | 交給 `srs-setup` / `srs-new-batch` |
| 自動觸發 `srs-check`、`srs-sync`、`srs-publish-notion` | 使用者必須明確觸發 |
| 從 Notion 拉取資料反寫 markdown | 違反單向同步原則 |
| 複製 template 檔案至 `.claude/` | 交給 `srs-setup` 的 Preflight |
| 根據過去記憶假設專案設定 | 必須每次從實際檔案讀取 |

若使用者請求的行為觸及上述禁止項目，解釋原因，並告知應執行哪個 skill 來完成。

---

## Further Reading

按需載入，不要一次全讀：

| 情境 | 檔案 |
|---|---|
| 要產出 Mode 1 / 2 / 3 報告 | `report-templates.md` |
| Mode 2 健檢有 ⚠/✗ 並準備執行 H13 cross-reference | `h13-known-issues.md` |
| 需要查特定缺失對應推薦哪個 skill（13 種完整矩陣） | `next-step-recipes.md` |

主檔保留決策邏輯與骨架；reference 檔放執行細節與範本。職責不重疊。

---

## Integration

| 銜接 | 說明 |
|------|------|
| 前置 | 無——本 skill 可在任何時間點觸發 |
| 後續（Mode 1） | 若缺設定 → `srs-setup`；若準備好 → `srs-check {rid}` |
| 後續（Mode 2） | 依健檢缺失項目執行對應 skill（見 `next-step-recipes.md`） |
| 後續（Mode 3） | 依進度表執行：`srs-check` → `srs-sync` → `PUBLISH` |
| 規範來源 | 本 skill 提供診斷邏輯；專案資料（需求清單、術語表）來自使用端 `CLAUDE.md` |
