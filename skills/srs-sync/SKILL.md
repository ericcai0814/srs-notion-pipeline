---
name: srs-sync
description: >
  SRS 需求文件同步流程（獨立 .md ↔ 整合版）。
  當用戶輸入「SYNC R00XX」「同步 R00XX」「SYNC ALL」
  或在修改獨立需求檔後需要將內容同步至整合版文件時觸發。
  確保獨立需求檔與整合版需求文件兩處內容一致，並維護版本說明紀錄。
---

# SRS 需求同步 Skill

將 `{batch}-SRS/{source_base_dir}/R00XX_*.md` 之最新內容同步至總整文件
`{batch}-SRS/{output_base_dir}/{output_filename}`。路徑從
`.claude/notion-mapping.json` 讀取（見下方「Batch Resolution」表格）。

這是純 md → md 的同步流程，**不觸及 Notion**。Notion 發佈由
`srs-publish-notion` skill 負責。

## 對使用者輸出的語氣（必讀）

本 skill 的所有對使用者輸出（完成報告、中斷訊息、警告）必須遵守
`.claude/references/pm-narrative-style.md` 定義的六原則。執行任何輸出前，
先 Read 該檔，特別注意：

- **原則 1**：禁用 `merge-srs.js` / `workflow-state.json` / `BLOCKED` /
  `pre-check` / `md5` / ✅⚠️❌ / emoji 等工程詞彙與符號
- **原則 3**：「待釐清決策」必須以五類分類呈現（客戶側 / 跨需求 /
  待技術評估 / 待 PM 決策 / 內部）
- **原則 6**：所有中斷訊息採「為什麼擋住 + 怎麼辦」雙段式
- 完成報告：Mode A 用 Level 1 範本（單一需求動作）；Mode B 用 Level 2
  範本（批次表格總覽）

> 本段規範**只規範對使用者的輸出**。SKILL.md 內部給 Claude 看的執行步驟
> 仍可使用工程詞彙（Claude 需要精確指令）。

## 設計分層

`srs-sync` 是**業務層**，呼叫一個確定性腳本完成主要的合併工作：

```
業務層：srs-sync skill（本檔）
  └─ 工具層：.claude/scripts/merge-srs.js（純 node，no LLM）
```

**分工原則**：
- **腳本** 處理檔案合併、貳、需求大綱 自動產生、**壹、版本說明 增量合併**
  （從每個 `src/R*.md` 的「七、版本說明」抽列 → 與 output 的「壹」做差集 →
  append 缺漏列 → 全表依 `date ASC, rid ASC` 重排） — 確定性、可重複
- **LLM** 處理 貳、需求大綱 的 sanity check（確認順序與內容合理）、檢核
  output 結構、對腳本印出的「+N 列」做合理性檢查

## Batch Resolution（多 batch 推斷）

本 skill 操作對象是「某個 SRS batch」，目錄結構為 `{batch}-SRS/`。執行任何
動作前，必須先決定 **batch ID**：

1. **若使用者輸入有明確 batch 指定**（例如「對 3-B 跑」、「in 4-A」、
   「batch phase-1」、「{batch} 的 R0001」），用該 batch
2. **否則**：用 Glob 列出 repo root 下所有 `*-SRS/` 目錄
   - **恰好 1 個** → 自動使用該 batch（單 batch 體驗，零摩擦）
   - **0 個** → 報錯「找不到任何 SRS batch」並停止
   - **2 個以上** → 報錯，列出可選 batch 與正確指令格式並停止：
     ```
     需要先指定要同步的批次 — 偵測到多個批次

     目前 repo 內有以下批次可同步：
       - 3-B  (3-B-SRS/)
       - 4-A  (4-A-SRS/)

     請在指令中明確指定，例如：
       SYNC R0001 in 3-B
       同步 3-B 的所有需求
     ```
3. **不要猜**。寧可報錯讓使用者明確指定，也不要默默選一個。

從 batch ID 推導路徑。**所有目錄名稱都應該從 `.claude/notion-mapping.json`
的 `batches[{batch}]` 讀取**；若該欄位缺漏，fallback 到下列預設值：

| 欄位 | mapping key | fallback 預設 |
|------|-------------|---------------|
| src 目錄 | `source_base_dir` | `src` |
| output 目錄 | `output_base_dir` | `output` |
| output 檔名 | `output_filename` | `requirements-{batch}.md` |
| assets 目錄 | `assets_base_dir` | `assets` |
| child_page_id | `sandbox.child_page_id` | （無；publish 時會報錯） |

- batch dir：`{batch}-SRS/`
- src 目錄：`{batch}-SRS/{source_base_dir}/`
- output 檔：`{batch}-SRS/{output_base_dir}/{output_filename}`
- assets 目錄：`{batch}-SRS/{assets_base_dir}/`
- Notion target：讀專案的 `.claude/notion-mapping.json` 的 `batches[{batch}]`

## Trigger

- `SYNC R0001`、`/srs-sync R0001`
- 「同步 R0001 到總整」「把 R0002 更新到總整文件」
- `SYNC ALL` / `/srs-sync-all` — 對所有需求依序執行

## 來源與目標

| 角色 | 路徑 |
|------|------|
| 來源（source of truth） | `{batch}-SRS/{source_base_dir}/R00XX_*.md` |
| 目標（合併版） | `{batch}-SRS/{output_base_dir}/{output_filename}` |

**方向鐵則：單向同步，來源 → 目標。禁止反向。**

## 總整文件結構

合併版 md 檔（路徑由 mapping 決定）由三個固定 H1 章節組成：

```markdown
# 壹、版本說明

| 修改日期 | 需求編號 | 修改項目 |
|---|---|---|
| YYYY-MM-DD | R0001 | 同步 {某變更描述} |
| ... | ... | ... |

# 貳、需求大綱

- 【R0001】{功能名稱 1}
- 【R0002】{功能名稱 2}
- ...

# 參、需求內容

## 【R0001】{功能名稱 1}
（R0001 全文，從 src/R0001_*.md 串入）

---

## 【R0002】{功能名稱 2}
（R0002 全文）
...
```

- **壹、版本說明**：版本變更紀錄表，由 `merge-srs.js` 從各 R 檔的「七、版本說明」增量合併
- **貳、需求大綱**：由 `merge-srs.js` 自動從 `src/R*.md` 標題抽出
- **參、需求內容**：由 `merge-srs.js` 自動串接 `src/R*.md` 全文

## Workflow

### Preflight: 確保 workflow state + pre-check

#### P.1 ensure state 檔存在

```bash
node .claude/scripts/workflow-state.js ensure \
  .claude/workflow-state.json \
  .claude/scripts/workflow-state.template.json
```

行為同 `srs-check` 的 Preflight：檔案不存在則從 template 複製，**不中斷**。

#### P.2 pre-check（依 Mode 分支）

**Mode A（SYNC R00XX）**：

```bash
node .claude/scripts/workflow-state.js pre-check-sync \
  .claude/workflow-state.json {batch} R00XX
```

**Mode B（SYNC ALL）**：

```bash
# {source_base_dir} 從 mapping 讀；若 mapping 無此欄位則用 'src'
node .claude/scripts/workflow-state.js pre-check-sync-all \
  .claude/workflow-state.json {batch} {batch}-SRS/{source_base_dir}
```

Mode B 不因「只有部分 rid 沒 check」而靜默跳過 — 只要任一個 rid 從未被
srs-check 過，腳本就會 exit 1 並列出完整 missing 清單。使用者必須逐項
補齊、強制繼續、或取消。

#### P.3 pre-check 結果處理

> **對使用者輸出時**，所有訊息必須是 PM 語氣（不出現 `Pre-check` /
> `BLOCKED` / `exit code` / `state` / `override` 等工程詞彙）。Claude
> 內部判斷流程仍依下列 exit code 規則。

- **Exit 0** → 進入對應 Mode 的步驟 1
- **Exit 1**（有 R 未經審核）→ 停下，**從 stderr 解析出哪些 rid 缺審核**，
  以下列 PM 語氣呈現：

  **Mode A 範例（單一需求）**：
  ```
  暫緩同步 — R0044 尚未經審核

  目前 R0044 還沒跑過審核流程，若直接同步到總整文件，可能會把未檢核的
  內容（章節歸屬、術語、寫作風格、Notion 相容性等）一併帶入。

  建議怎麼處理？

    [1] 先審核 R0044 再同步（推薦）
    [2] 我已自行確認內容沒問題，跳過審核直接同步
    [3] 暫緩同步，稍後再處理
  ```

  **Mode B 範例（批次同步）**：
  ```
  暫緩同步 — 有 N 份需求尚未經審核

  下列需求還沒跑過審核流程：
    R0058、R0068

  若直接做批次同步，這些需求會以未檢核的狀態被併入總整文件。

  建議怎麼處理？

    [1] 先逐一審核這 N 份，再重跑批次同步（推薦）
    [2] 我已自行確認所有內容沒問題，跳過審核直接同步全部
    [3] 暫緩同步，稍後再處理
  ```

  等使用者輸入 `1` / `2` / `3` 或同義詞（「先審」「跳過」「等等」「先做 1」
  「沒事繼續」等寬鬆語意）後處理：
  - `1` → 啟動 `srs-check`（Mode A 帶該 rid；Mode B 引導使用者逐一審核），
    完成後由使用者自行重跑 sync
  - `2` → 跳過審核檢查進入步驟 1。**不寫 override 紀錄**（設計取捨：
    state 只記實際跑過的事，不記使用者選過什麼）
  - `3` → 停止流程，**不**做任何同步操作。對使用者回覆「已暫緩同步，
    沒有變更任何檔案」

- **Exit 2** → 腳本異常，**不直接揭露 stderr 內容**，改以 PM 語氣回覆：
  ```
  同步流程遇到無法處理的狀況

  事前檢查時出現預期外的錯誤，可能是進度紀錄檔損壞或路徑設定有誤。
  我已暫停同步，建議：
    1. 確認 .claude/notion-mapping.json 的 batch 設定正確
    2. 若問題持續，可手動刪除 .claude/workflow-state.json 後重試（會
       重置進度紀錄，但不影響 SRS 內容）
  ```
  並把原始錯誤訊息以 collapsible 的「技術細節」段附在後面（給願意 debug
  的人看）。

> 設計註：三選一的選項措辭與 `srs-publish-notion` 保持一致 — 要改一起改。

### Mode A: 單一需求同步（SYNC R00XX）

#### 1. 確認來源檔存在

```bash
# {source_base_dir} 從 mapping 讀
ls {batch}-SRS/{source_base_dir}/R00XX_*.md
```

若找不到，回報並停止。

#### 2. 執行 merge 腳本

```bash
# --mapping 讓 merge-srs.js 讀 mapping 取 source_base_dir / output_base_dir /
# output_filename；不傳則 fallback 到 src/ output/ requirements-{batch}.md
node .claude/scripts/merge-srs.js {batch}-SRS \
  --mapping .claude/notion-mapping.json
```

此腳本會：
- 讀取 `src/` 下所有 `R*.md`，按 R 編號排序
- 重新產生「貳、需求大綱」（從每份 R 檔的第一個 H1 標題抽出）
- 重新產生「參、需求內容」（串接所有 R 檔 H1→H2 後的全文）
- **增量合併**「壹、版本說明」：從每份 `src/R*.md` 的「七、版本說明」
  抽出資料列 → 與 output 的「壹」以 `(修改日期, 需求編號, 修改項目)`
  三欄做 dedup → 把缺漏列併入 → 全表依 `date ASC, rid ASC` 重排

> 注意：參、需求內容 是「全量重產」，不是 incremental update。即使你
> 只改了 R0001，merge 後其他 R 檔的對應段落也會被重新串入。這是預期行為。
>
> 壹、版本說明 則採增量合併：既有列（含手寫的「發布版本 v0.1」這類
> 非 R 列）不會被刪除，重跑多次冪等（既有列存在則跳過）。

#### 3. LLM：檢查「壹、版本說明」合併結果

`merge-srs.js` 會自動合併 — stdout 會印出類似：

```
壹、版本說明：existing 3 列 + new 12 列 = 15 列（依日期升冪重排）
  新增明細：R0044: +9, R0053: +1, R0054: +1, R0060: +1
```

LLM 需做的 sanity check：

- **new 列數合理**：若使用者剛在 src/R00XX_*.md 的「七、版本說明」加了
  N 列，new 應該 ≥ N（可能 > N，若其他 R 檔也有未同步的列）
- **new 明細對得上**：報告列的 rid 應該包含使用者這次改動的 R 編號
- **既有列沒被吃掉**：existing 列數應該 ≥ 上次 sync 後的總列數

若報告異常（例如 new = 0 但使用者明明改了七、或 existing 列數暴跌），
Read output 檔案肉眼比對，排查 src 的「七、版本說明」heading 層級是否
有打錯（支援 H2~H6，但不能寫成 bold 或其他非 heading 語法）。

**不再需要由 LLM 用 Edit 手動加列**。SYNC 本身不再產生「同步 R00XX」
這類 meta 紀錄 — 變更歷史的唯一來源是各 R 檔自己的「七、版本說明」。

#### 4. LLM：sanity check「貳、需求大綱」

腳本自動產生 貳，但 LLM 應再 Read 一次 output，確認：
- 貳 列出的需求份數與 src 目錄中 R-files 數量一致
- 順序按 R 編號遞增
- 標題拼字、括號全形/半形與 src 一致
- 沒有編號跳號（例如專案 CLAUDE.md 需求清單有 R0055，但 src 沒有；
  應該確認是預期還是 src 漏檔）

若有異常，回報並建議使用者檢查 src/。

#### 5. 結構驗證（選用）

```bash
node .claude/scripts/validate-structure.js {batch}-SRS
```

確認 src 結構仍然合規（應該已合規，因為使用者多半才剛 srs-check 過）。

#### 5.5. 寫入 workflow state

`merge-srs.js` 成功後、輸出報告之前，把本次 sync 記入 state：

```bash
# 記錄 per-rid sync 時間戳
node .claude/scripts/workflow-state.js record \
  .claude/workflow-state.json {batch} R00XX sync

# 更新 batch 層級的 last_sync_output_md5（publish pre-check 會比對這個值）
node .claude/scripts/workflow-state.js set-output-md5 \
  .claude/workflow-state.json {batch} {batch}-SRS/{output_base_dir}/{output_filename}
```

若 P.3 階段使用者選 `[2] 強制繼續`，以上兩行仍要跑（state 要反映實際變更）。

#### 6. 輸出同步結果（PM 敘事語氣，Level 1 範本）

**執行前先 Read `.claude/references/pm-narrative-style.md`**。Level 1
範本骨架：

```
## R00XX {功能名稱} — 已同步至總整文件

進度：已審核（{月/日}）→ 已同步至總整文件（{今天 月/日 時:分}）→ 待發佈
涉及子系統：{從 CLAUDE.md 需求清單抓該 R 的「涉及子系統」欄}

待釐清決策（共 N 項；資料源：src/R00XX 第六章）
   客戶側     X 項：{條目摘要}
   跨需求     Y 項：與 R00XX 之 {重點}
   待技術評估 Z 項：{重點}
   待 PM 決策 W 項：{重點}
   內部       V 項：{重點}

本次同步影響
   • 版本紀錄：併入 R00XX「七、版本說明」歷史紀錄（去重後新增 N 列）
   • 內容章節：依最新 src 重新整合，章節結構不變
   • {若使用者選了「跳過審核」}：⚠ 本次同步未經審核就執行，內容正確
     性由使用者自行確認

業務銜接（若有）
   • {與其他 R 的共用流程 / 跨子系統依賴}

下一步
   [建議] 客戶審閱前發佈到 Notion 沙箱：PUBLISH
   [可選] 若內容仍有調整：先改 src/R00XX_*.md 後重跑 SYNC R00XX
```

**填寫指引**：
- 「進度」三段式：「已審核」/「已同步」/「已發佈」由 `.claude/workflow-state.json`
  的紀錄判斷，但**對使用者不揭露此檔名**
- 「待釐清決策」分類規則見 `.claude/references/pm-narrative-style.md`
  原則 3；某類為 0 項時不顯示該行；全部 0 項則整段省略
- 「本次同步影響」的「N 列」由 `merge-srs.js` stdout 印的「new N 列」轉述；
  若 N=0 直接寫「（本次無新版本紀錄）」
- 「業務銜接」與「待釐清」可重疊（同一條目可同時是跨需求 + 業務銜接），
  業務銜接段強調「需要溝通的對象」，待釐清強調「需要決策的內容」

### Mode B: 全量同步（SYNC ALL）

跟 Mode A 幾乎一樣。Mode B 沒有「只改了某一份」的語義，所以差別在於
合併報告涵蓋的 R 範圍較廣（可能一次帶入多份 R 的新列）。

1. 確認 `src/` 下有 R-files
2. 跑 `node .claude/scripts/merge-srs.js {batch}-SRS`
3. LLM 檢查壹合併報告（stdout 的 existing/new/總列數 + 新增明細），做
   sanity check：是否所有預期有變動的 R 檔都出現在明細裡
4. Sanity check 貳
5. validate-structure（選用）
5.5. 寫入 workflow state（全量）：

   ```bash
   # 對 src/ 下每個 R00XX 寫 sync 紀錄
   for rid in $(ls {batch}-SRS/{source_base_dir}/R*_*.md | sed -E 's|.*/(R[0-9]+)_.*|\1|'); do
     node .claude/scripts/workflow-state.js record \
       .claude/workflow-state.json {batch} "$rid" sync
   done

   node .claude/scripts/workflow-state.js set-output-md5 \
     .claude/workflow-state.json {batch} {batch}-SRS/{output_base_dir}/{output_filename}
   ```

6. 輸出總體摘要（PM 敘事語氣，Level 2 範本）

   **執行前先 Read `.claude/references/pm-narrative-style.md`**。Level 2
   表格範本（每份 R 一列）：

   ```
   ## {batch} 批次同步完成 — 共 N 份需求

   | 需求 | 名稱 | 進度 | 待釐清 | 本次變更 |
   |------|------|------|--------|----------|
   | R0044 | 點檢作業功能 | 待發佈 | 5 項（3 客戶側、1 跨需求、1 PM 決策） | 併入 8 列版本紀錄 |
   | R0050 | 報修作業功能 | 待發佈 | 3 項（2 客戶側、1 跨需求） | 併入 5 列版本紀錄 |
   | ... | ... | ... | ... | ... |

   整批阻擋點
      • {跨多個 R 的客戶側待釐清，建議集中收斂}
      • {跳過審核就同步的 R}
      • {版本紀錄無新增的 R 集中提示}

   下一步
      [建議] 一併發佈到 Notion 供客戶審閱：PUBLISH
   ```

   **填寫指引**：
   - 「進度」欄填單字：`未審`／`已審待同步`／`待發佈`／`已發佈`
   - 「待釐清」欄為 0 項時填「（無）」；若超過一類請以「（X 客戶側、
     Y 跨需求、Z PM 決策）」標註
   - 「本次變更」欄沒有新增列時填「（無變動）」
   - 「整批阻擋點」段為空時整段省略

## 邊界情況

| 情況 | 處理 |
|------|------|
| 來源檔不存在 | 跳過該需求並警告（SYNC ALL 不中斷） |
| 內容未變動 | merge-srs.js 仍會跑；若 src 的「七」也沒新列，壹會印 `new 0 列`，output 除 md5 外無實質差異 |
| `output/` 不存在 | merge-srs.js 自動建立；壹為空表，所有 src「七」的列都會以 new 身分併入 |
| 合併版 md 檔被手動破壞（壹 表格缺失） | merge-srs.js 會重建壹，既有列遺失（因為抽不到）；LLM 要警告使用者歷史已失落，建議從 git 還原 |
| 獨立檔無「七、版本說明」 | 該檔貢獻 0 新列；不影響其他檔的合併 |
| 獨立檔的「七」heading 層級異常（例如寫成 bold `**七、版本說明**`） | 抽不到 → 該檔貢獻 0 新列；LLM 應在 sanity check 時警覺並請使用者修正 heading 語法 |
| src 檔的 H1 格式不對（例如用 `## R00XX` 而非 `# R00XX`） | merge-srs.js 會 fall back 到檔名做 section title — 仍可運作但標題會缺括號內容；LLM 應提示使用者修正 src H1 |

## 完成檢查

- [ ] 來源檔存在
- [ ] `node .claude/scripts/merge-srs.js {batch}-SRS` 已執行成功
- [ ] 「壹、版本說明」合併報告已檢視（existing/new/總列數合理、new 明細含預期 R 編號）
- [ ] 「貳、需求大綱」已 sanity check（順序、編號、拼字）
- [ ] 結構 validation 通過（若有跑）
- [ ] workflow-state 已記錄對應的 `sync` 時間戳並更新 `last_sync_output_md5`
- [ ] 同步結果已輸出給使用者

## Integration

| 銜接 | 說明 |
|------|------|
| 前置 | `srs-check` skill — 先修正再 sync |
| 後續 | `srs-publish-notion` skill — sync 完後發佈到 Notion 沙箱 |
| 觸發來源 | 使用者手動執行或在 `srs-check` 完成後接續 |
| 腳本依賴 | `.claude/scripts/merge-srs.js`（專案本地，從專案根目錄執行；不依賴 plugin） |

## 預期的完整流程序列

```
srs-check R00XX     → 審查並修正 src/R00XX_*.md
srs-sync R00XX      → 跑 merge-srs.js + 維護版本說明
srs-publish-notion  → 發佈到 Notion 沙箱 toggle（含 publish gate）
```

沙箱階段**不做自動 orchestration**，三個步驟手動執行以利 debug。
