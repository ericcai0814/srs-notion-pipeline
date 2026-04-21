# 下一步建議矩陣（完整版）

> **何時讀此檔**：srs-onboard 在 Mode 1/2/3 結尾要產出「下一步推薦」時讀此檔，
> 依偵測到的缺失對照矩陣，輸出推薦的 skill 指令。本 skill 只輸出推薦，
> **不自動執行**——使用者必須手動觸發推薦的 skill。

---

| 偵測到的缺失 | 推薦行動 |
|--------------|----------|
| 無 `.claude/` 目錄或無 `workflow-state.json` | 執行 `srs-setup` |
| 無任何 `*-SRS/` batch 目錄 | 執行 `srs-new-batch {你的批次ID}` |
| 有 batch 目錄但無 `src/R*.md` | 建立 `{batch}-SRS/src/R0001_功能名稱.md` 後執行 `srs-check R0001` |
| rid 在 src 存在但無任何 state 記錄 | 執行 `srs-check {rid}` |
| rid 有 check.ts 但無 sync.ts | 執行 `SYNC {rid}` |
| rid 有 sync.ts 但 batch 無 last_publish.ts | 執行 `PUBLISH` |
| `child_page_id = null`（首次發佈前） | 執行 `PUBLISH`（Discovery 模式，自動建立 child page） |
| output md5 漂移 | 先確認 output 的手動改動，再執行 `SYNC {batch}` 重產 |
| `notion-mapping.json` 缺少 `parent_page_id` | 填入 Notion 父頁面 URL 中的 UUID |
| Notion 發佈管道不可用 | 執行 `srs-setup` 檢查 `NOTION_TOKEN` 與 `.mcp.json` 的 `notionApi` server |
| CLAUDE.md 缺少需求清單章節 | 補充「需求清單」章節至專案 CLAUDE.md |
| CLAUDE.md 缺少術語對照表 | 補充「術語對照表」章節至專案 CLAUDE.md |
| state batch 清單與 `*-SRS/` 目錄不一致 | 確認是否有 batch 目錄被移除或新增，手動對齊或執行 `srs-new-batch` |
