#!/usr/bin/env node
/**
 * Append a new batch entry to an existing notion-mapping.json file.
 *
 * New batch sandbox fields are all null; 使用者需在 Notion UI 建好 child page
 * 後，把 child_page_url 與 child_page_id 手動填入 mapping。
 *
 * Atomic write: writes to <mapping-path>.tmp, then renames to <mapping-path>.
 *
 * Usage:
 *   node append-batch-mapping.js <mapping-path> <batch-id>
 *
 * Exit codes:
 *   0 — OK (entry added successfully)
 *   1 — BLOCKED (user-resolvable: file missing, batch already exists)
 *   2 — ERROR (bad args, JSON parse failure)
 */

'use strict';

const fs = require('fs');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function die(code, msg) {
  process.stderr.write(msg.replace(/\n?$/, '\n'));
  process.exit(code);
}

function ok(msg) {
  process.stdout.write(msg.replace(/\n?$/, '\n'));
}

function writeMapping(mappingPath, data) {
  const tmpPath = mappingPath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmpPath, mappingPath);
}

// ---------------------------------------------------------------------------
// Argument validation
// ---------------------------------------------------------------------------

const mappingPath = process.argv[2];
const batchId     = process.argv[3];

if (!mappingPath || !batchId) {
  die(2, 'Usage: node append-batch-mapping.js <mapping-path> <batch-id>');
}

// ---------------------------------------------------------------------------
// Read & parse existing mapping
// ---------------------------------------------------------------------------

if (!fs.existsSync(mappingPath)) {
  die(
    1,
    `BLOCKED: notion-mapping.json 不存在: ${mappingPath}. ` +
    `請先執行 srs-setup 初始化專案。`
  );
}

let raw;
try {
  raw = fs.readFileSync(mappingPath, 'utf8');
} catch (e) {
  die(2, `ERROR: 無法讀取 ${mappingPath}: ${e.message}`);
}

let mapping;
try {
  mapping = JSON.parse(raw);
} catch (e) {
  die(2, `ERROR: JSON 解析失敗 (${mappingPath}): ${e.message}`);
}

if (mapping == null || typeof mapping !== 'object') {
  die(2, `ERROR: mapping root 必須是物件: ${mappingPath}`);
}

if (!mapping.batches || typeof mapping.batches !== 'object') {
  mapping.batches = {};
}

// ---------------------------------------------------------------------------
// Guard: batch already exists
// ---------------------------------------------------------------------------

if (Object.prototype.hasOwnProperty.call(mapping.batches, batchId)) {
  die(
    1,
    `BLOCKED: batch "${batchId}" 已存在於 mapping，沒有新增的必要。`
  );
}

// ---------------------------------------------------------------------------
// Build new entry
// 從既有 batch 繼承目錄結構設定（assets_base_dir / output_base_dir）。
// output_filename 每 batch 唯一，不繼承；child_page_id 由使用者在 Notion UI
// 建 page 後手動填入。
// ---------------------------------------------------------------------------

const existingBatchKeys = Object.keys(mapping.batches);
const inheritFrom = existingBatchKeys.length > 0
  ? mapping.batches[existingBatchKeys[0]]
  : null;

const newEntry = {
  sandbox: {
    child_page_id:             null,
    child_page_url:            null,
    last_synced_at:            null,
    last_synced_source_md5:    null,
  },
  images: {},
};

if (inheritFrom && inheritFrom.assets_base_dir) {
  newEntry.assets_base_dir = inheritFrom.assets_base_dir;
}
if (inheritFrom && inheritFrom.output_base_dir) {
  newEntry.output_base_dir = inheritFrom.output_base_dir;
}

mapping.batches[batchId] = newEntry;

// ---------------------------------------------------------------------------
// Atomic write
// ---------------------------------------------------------------------------

writeMapping(mappingPath, mapping);

// ---------------------------------------------------------------------------
// Success report
// ---------------------------------------------------------------------------

ok(`OK: 已新增 batch "${batchId}" 到 ${mappingPath}`);
ok(
  `     請在 Notion 的父頁面下手動建立 child page（PM 要求的 toggle 結構由你在 Notion 端維護），` +
  `然後把 child page URL 填入 sandbox.child_page_url 與 child_page_id。`
);
ok(
  `     另請補上 output_filename（本 batch 的合併文件檔名，例：需求說明文件${batchId}.md）。`
);
