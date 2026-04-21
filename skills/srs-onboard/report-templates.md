# Mode 1 / 2 / 3 報告範本

> **何時讀此檔**：srs-onboard 準備輸出對應 Mode 的報告時讀此檔，挑對應 section
> 對照範本生成。每個 Mode 的範本獨立、不互相依賴，可只讀需要的那一份。

---

## Mode 1 — 新手導覽範本

```
## 歡迎使用 SRS 自動化 Skill 管線

【環境偵測】
- CLAUDE.md：✓ 找到，含需求清單（N 項）、術語對照表、子系統對照
- Batch 目錄：✓ 找到 {batch}（共 N 份 R*.md）
- Notion 發佈管道：✓ 可用（NOTION_TOKEN + .mcp.json）

【Skill 管線是什麼】
這套 skill 管線把 SRS 需求文件的三件事各自封裝成 skill：
  1. 「審查 R0001」→ srs-check：10 項格式/術語合規檢核，直接修正
  2. 「SYNC R0001」→ srs-sync：合併 src/ 至 output/requirements-{batch}.md
  3. 「PUBLISH」→ srs-publish-notion：推送至 Notion workspace 沙箱頁面

【日常流程】
  編輯 src/R*.md → 審查 → SYNC → PUBLISH

【下一步建議】
你已具備基本設定。建議從第一份需求開始：
→ 說「審查 R0001」讓 srs-check 做合規檢核

完整安裝與 Notion 授權說明：docs/INSTALL.md
```

---

## Mode 2 — 健檢報告範本

```
## SRS 健檢報告

【環境偵測基礎】
- 偵測時間：2026-04-13T10:00:00Z
- 偵測路徑：/path/to/project

### 健檢結果

| # | 項目 | 狀態 | 說明 |
|---|------|------|------|
| H1 | CLAUDE.md 存在 | ✓ | |
| H2 | 需求清單章節 | ✓ | 共 N 項 |
| H3 | 術語對照表章節 | ✓ | |
| H4 | 子系統對照章節 | ⚠ | 缺少此章節，srs-check 的角色辨識會跳過 |
| H5 | *-SRS/ 目錄 | ✓ | 找到：{batch}（共 1 個） |
| H6 | src/ 含 R*.md | ✓ | {batch}-SRS/src/ 共 N 份 |
| H7 | notion-mapping.json | ✗ | 缺少 .claude/notion-mapping.json |
| H8 | parent_page_id | ✗ | 依賴 H7，跳過 |
| H9 | child_page_id | ✗ | 依賴 H7，跳過 |
| H10 | workflow-state.json | ✓ | |
| H11 | state ↔ 目錄一致性 | ✓ | |
| H12 | Notion 發佈管道 | ⚠ | `NOTION_TOKEN` 或 `.mcp.json` 缺失，PUBLISH 無法執行 |

### 發現問題

1. ✗ **H7 缺少 notion-mapping.json**：請執行 `srs-setup` 或手動複製
   `templates/notion-mapping.json.tmpl` 至 `.claude/notion-mapping.json`
   並填入 `parent_page_id`（Notion 父頁面 URL 中的 UUID）

2. ⚠ **H12 Notion 發佈管道不可用**：請執行 `srs-setup` 重新設定 `NOTION_TOKEN` 與 `.mcp.json`（不再需要額外 OAuth plugin）

3. ⚠ **H4 缺少子系統對照**：在 CLAUDE.md 補上「子系統對照」章節，srs-check 才能辨識角色

### 可能是已知問題（H13 cross-reference）

以下 KI 條目的 `Health check trigger` 命中本次失敗的健檢項：

#### KI-0003: notion-mapping.json 缺失時 PUBLISH 卡住

- **觸發**：H7
- **Symptom**: srs-publish-notion 在 `.claude/notion-mapping.json` 不存在時
  卡在 Preflight，無明確錯誤訊息
- **Resolution**: 執行 `srs-setup`，依互動提示建立 `.claude/notion-mapping.json`
- **Related**: #18

（若本次健檢全綠，H13 不啟動，此區段不出現；若有失敗但無 KI 命中，此區段
同樣不出現——不會顯示 placeholder。）
```

---

## Mode 3 — 進度診斷範本

```
## SRS 進度診斷

【環境偵測基礎】
- Batch：{batch}（src/ 共 N 份需求）
- workflow-state.json：✓ 存在
- notion-mapping.json：✓ child_page_id 已填（曾發佈過）

### {batch} 進度表

| RID | Check | Sync | 發佈 | 狀態 |
|-----|-------|------|------|------|
| R0001 | 2026-04-10 | 2026-04-10 | ✓ | 已發佈 |
| R0002 | 2026-04-11 | — | — | 已 check，待 sync |
| R0003 | — | — | — | 未開始 |

⚠ output/requirements-{batch}.md md5 已漂移（與 state 記錄不符）
  → 懷疑 output 在最後一次 SYNC 後被手動編輯
  → 建議重跑 srs-sync 或確認改動是否要保留在 src/

### 最高優先下一步

1. **立即處理漂移**：
   → 若 output 的手動改動需要保留，請先把改動反移回對應的 src/R*.md
   → 接著執行：「SYNC {batch}」（全量重產 output）

2. **繼續推進 R0002**：
   → 執行：「SYNC R0002」

3. **R0003 尚未開始**：
   → 執行：「審查 R0003」
```
