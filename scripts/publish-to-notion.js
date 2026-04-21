#!/usr/bin/env node
/**
 * publish-to-notion.js — SRS Markdown → Notion 發佈 orchestrator
 *
 * Pipeline: archive → upload images → convert → safety check → append → state update
 *
 * 依賴：
 *   - scripts/notion-api-client.js  (Notion REST API client)
 *   - scripts/notion-upload-image.js (file_upload CLI)
 *   - scripts/md-to-notion-blocks.py (markdown → block JSON converter, via uv)
 *
 * Exit codes:
 *   0 — 發佈成功（或 --dry-run 成功）
 *   1 — 錯誤（參數錯誤、API 錯誤、safety check 中止）
 *
 * Usage:
 *   node scripts/publish-to-notion.js --batch <id> [--dry-run] [--mapping <path>]
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const os = require('os');

const api = require('./notion-api-client');

// ============================================================
// Constants
// ============================================================

const MAX_BLOCKS = 1000;
const WARN_BLOCKS = 900;
const BATCH_SIZE = 100;
const SCRIPT_DIR = __dirname;

// ============================================================
// CLI Argument Parsing
// ============================================================

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    mapping: './.claude/notion-mapping.json',
    dryRun: false,
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--batch' && args[i + 1]) {
      parsed.batch = args[++i];
    } else if (args[i] === '--mapping' && args[i + 1]) {
      parsed.mapping = args[++i];
    } else if (args[i] === '--dry-run') {
      parsed.dryRun = true;
    }
  }

  if (!parsed.batch) {
    die(
      'Usage: node scripts/publish-to-notion.js --batch <id> ' +
      '[--dry-run] [--mapping <path>]'
    );
  }

  return parsed;
}

// ============================================================
// Helpers
// ============================================================

function log(msg) {
  process.stderr.write(`[publish] ${msg}\n`);
}

function die(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

function loadMapping(mappingPath) {
  const abs = path.resolve(mappingPath);
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf-8'));
  } catch (e) {
    die(`錯誤：無法讀取 mapping 檔案 ${abs}: ${e.message}`);
  }
}

function saveMapping(mapping, mappingPath) {
  const abs = path.resolve(mappingPath);
  fs.writeFileSync(abs, JSON.stringify(mapping, null, 2) + '\n', 'utf-8');
}

function resolveOutputMd(batch, batchData) {
  const outputBaseDir = (batchData && batchData.output_base_dir) || 'output';
  const outputFilename = (batchData && batchData.output_filename) || `requirements-${batch}.md`;
  const outputMd = path.join(
    process.cwd(),
    `${batch}-SRS`,
    outputBaseDir,
    outputFilename
  );
  if (!fs.existsSync(outputMd)) {
    die(`錯誤：找不到 output markdown ${outputMd}`);
  }
  return outputMd;
}

function md5File(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(content).digest('hex');
}

function notionPageUrl(pageId) {
  return `https://www.notion.so/${pageId.replace(/-/g, '')}`;
}

// ============================================================
// Pagination Helper
// ============================================================

async function getAllBlockChildren(blockId) {
  const allResults = [];
  let cursor;
  do {
    const res = await api.getBlockChildren(blockId, cursor);
    allResults.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return allResults;
}

// ============================================================
// Step A: Archive Existing Content (10.3)
// ============================================================

async function archiveExistingContent(childPageId) {
  log('Step A: 清除目標頁面既有內容...');

  // 注意：getBlockChildren 回傳的 block 物件 in_trash 欄位可能失準
  // （Notion API 已知行為：list endpoint 與 retrieve endpoint 不一致），
  // 所以不能 pre-filter，改成 try-delete 並在「已 archive」錯誤時跳過。
  const children = await getAllBlockChildren(childPageId);
  if (children.length === 0) {
    log('Step A: 頁面已為空，跳過 archive');
    return 0;
  }

  log(`Step A: 找到 ${children.length} 個 top-level blocks，開始 archive...`);
  let archivedCount = 0;
  let skippedCount = 0;
  for (let i = 0; i < children.length; i++) {
    try {
      await api.deleteBlock(children[i].id);
      archivedCount++;
    } catch (err) {
      const msg = (err && err.message) || '';
      if (msg.includes('archived') || msg.includes('in trash') || msg.includes("Can't edit")) {
        skippedCount++;
      } else {
        log(`Step A: 第 ${i + 1}/${children.length} 個 block 失敗（id=${children[i].id}）`);
        throw err;
      }
    }
    if ((i + 1) % 40 === 0 || i === children.length - 1) {
      log(`Step A: [${i + 1}/${children.length}] progress (archived=${archivedCount}, skipped=${skippedCount})`);
    }
  }

  log(`Step A: 完成，archive ${archivedCount} 個、跳過 ${skippedCount} 個已 archived`);
  return archivedCount;
}

// ============================================================
// Step B: Image Upload (10.4)
// ============================================================

function uploadImages(batch, outputMd, mappingPath, batchData) {
  log('Step B: 掃描並上傳圖片...');

  const mdContent = fs.readFileSync(outputMd, 'utf-8');
  const mdDir = path.dirname(outputMd);
  const assetsBaseDir = (batchData && batchData.assets_base_dir) || 'assets';
  const assetsDir = path.join(process.cwd(), `${batch}-SRS`, assetsBaseDir);

  const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  const manifest = {};
  let match;
  let uploadCount = 0;
  let cacheHitCount = 0;

  while ((match = imageRegex.exec(mdContent)) !== null) {
    const imgUrl = match[2];

    if (/^https?:\/\//.test(imgUrl)) continue;

    const absPath = path.resolve(mdDir, imgUrl);
    const relToAssets = path.relative(assetsDir, absPath);

    if (relToAssets.startsWith('..')) {
      log(`Step B: 警告 — 圖片 ${imgUrl} 不在 assets 目錄內，跳過上傳`);
      continue;
    }

    if (manifest[relToAssets]) continue;

    try {
      const result = execFileSync('node', [
        path.join(SCRIPT_DIR, 'notion-upload-image.js'),
        '--batch', batch,
        '--file', relToAssets,
        '--mapping', mappingPath,
      ], { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'inherit'] });

      const parsed = JSON.parse(result.trim());
      manifest[relToAssets] = { file_upload_id: parsed.file_upload_id };

      if (parsed.cached) {
        cacheHitCount++;
      } else {
        uploadCount++;
      }
    } catch (e) {
      log(`Step B: 警告 — 上傳 ${relToAssets} 失敗: ${e.message}`);
    }
  }

  const totalImages = Object.keys(manifest).length;
  log(
    `Step B: 完成 — ${totalImages} 張圖片` +
    `（${uploadCount} 上傳, ${cacheHitCount} cache hit）`
  );

  if (totalImages === 0) return null;

  const manifestPath = path.join(
    os.tmpdir(),
    `publish-manifest-${batch}-${Date.now()}.json`
  );
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
  log(`Step B: manifest 寫入 ${manifestPath}`);

  return manifestPath;
}

// ============================================================
// Step C: Convert Markdown → Block JSON (10.5)
// ============================================================

function convertMarkdown(outputMd, manifestPath) {
  log('Step C: 轉換 markdown → Notion block JSON...');

  const uvArgs = ['run', path.join(SCRIPT_DIR, 'md-to-notion-blocks.py'), outputMd];
  if (manifestPath) {
    uvArgs.push('--images-manifest', manifestPath);
  }

  let stdout;
  try {
    stdout = execFileSync('uv', uvArgs, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'inherit'],
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      die(
        '錯誤：找不到 uv 指令。請先安裝：brew install uv\n' +
        '  uv 用於執行 Python converter（md-to-notion-blocks.py）'
      );
    }
    die(`錯誤：converter 執行失敗 — ${e.message}`);
  }

  let blocks;
  try {
    blocks = JSON.parse(stdout);
  } catch (e) {
    die(`錯誤：converter 輸出不是合法 JSON — ${e.message}`);
  }

  if (!Array.isArray(blocks)) {
    die('錯誤：converter 輸出不是 JSON 陣列');
  }

  log(`Step C: 完成 — ${blocks.length} 個 top-level blocks`);
  return blocks;
}

// ============================================================
// Step C.5: Flatten depth > 2 (Notion API limit)
// ============================================================
// Notion 單次 append 只接受 2 層巢狀（top-level → children → grandchildren）。
// 再深的結構會被 400 validation_error 拒掉。此函式把 depth >= 2 的 block 的
// children 平攤：pull out 成 grandparent 那層的 sibling，並在 rich_text 前綴
// 加縮排符號以保留視覺層級。
function flattenDeepChildren(blocks, depth, flattenedCount) {
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const container = block[block.type];
    if (!container || !Array.isArray(container.children)) continue;

    if (depth >= 1) {
      // depth = 1 的 block 之 children 是 depth 2 — 保留，但其下層必須清掉
      // 所以對 depth 2 的 children 遞迴時，carry depth = 2，並在其 children 時 flatten
    }

    if (depth >= 2) {
      // 這個 block 的 children 會是 depth 3+，違規。pull out 到 blocks[] 裡
      const orphans = container.children;
      delete container.children;
      // 為 orphan 加縮排前綴（⇨ 標記這些原本是更深層的子項）
      for (const orphan of orphans) {
        const oc = orphan[orphan.type];
        if (oc && Array.isArray(oc.rich_text) && oc.rich_text.length > 0) {
          const firstRt = oc.rich_text[0];
          if (firstRt.type === 'text' && firstRt.text && typeof firstRt.text.content === 'string') {
            firstRt.text.content = '⇨ ' + firstRt.text.content;
          }
        }
      }
      // 插入 orphans 到當前 block 之後
      blocks.splice(i + 1, 0, ...orphans);
      flattenedCount.value += orphans.length;
      // 對新插入的 orphan 也遞迴（它們現在是 depth，跟 block 同層）
      // 注意：i 不用前進到 orphan，下個 loop iter 會處理它們
    } else {
      // depth 0 或 1：正常遞迴
      flattenDeepChildren(container.children, depth + 1, flattenedCount);
    }
  }
  return blocks;
}

// ============================================================
// Step D: Safety Check (10.6)
// ============================================================

function countBlocks(blocks, depth) {
  let count = 0;
  let maxDepth = depth;
  for (const block of blocks) {
    count++;
    const children = block.children ||
      (block[block.type] && block[block.type].children);
    if (children && Array.isArray(children)) {
      const sub = countBlocks(children, depth + 1);
      count += sub.count;
      if (sub.maxDepth > maxDepth) maxDepth = sub.maxDepth;
    }
  }
  return { count, maxDepth };
}

function safetyCheck(blocks) {
  log('Step D: Safety check...');

  const { count: totalCount, maxDepth } = countBlocks(blocks, 0);
  const columnListCount = blocks.filter((b) => b.type === 'column_list').length;

  log(`Step D: ${blocks.length} top-level, ${totalCount} total (含巢狀), 最大深度 ${maxDepth}, ${columnListCount} column_list`);

  if (blocks.length > MAX_BLOCKS) {
    die(
      `錯誤：top-level block 數 ${blocks.length} 超過 ${MAX_BLOCKS} 上限。` +
      '請考慮拆分為多個頁面'
    );
  }

  if (blocks.length > WARN_BLOCKS) {
    log(`Step D: 警告 — top-level block 數 ${blocks.length} 接近 ${MAX_BLOCKS} 上限`);
  }

  const appendBatches = Math.ceil(blocks.length / BATCH_SIZE);
  const estimatedCalls = appendBatches;

  return { totalCount, maxDepth, columnListCount, appendBatches, estimatedCalls };
}

// ============================================================
// Step E: Append Blocks to Notion (10.7)
// ============================================================

/**
 * Two-pass append for a single column_list block (422 fallback).
 *
 * Pass 1: append column_list with empty columns
 * Pass 2: GET column IDs, then append saved children to each column
 */
async function appendColumnListTwoPass(parentId, block) {
  const columnListData = block.column_list || {};
  const originalColumns = columnListData.children || [];
  const savedColumnChildren = originalColumns.map((col) => {
    const colData = col.column || {};
    return colData.children || [];
  });

  const strippedColumns = originalColumns.map((col) => {
    const { children: _children, ...restColumn } = col.column || {};
    return { ...col, column: restColumn };
  });

  const strippedBlock = {
    type: 'column_list',
    column_list: { children: strippedColumns },
  };

  const appendRes = await api.appendBlockChildren(parentId, [strippedBlock]);
  const columnListId = appendRes.results && appendRes.results[0] && appendRes.results[0].id;

  if (!columnListId) {
    throw new Error('two-pass: append column_list 回傳缺少 block id');
  }

  // GET column IDs (not in PATCH response)
  const columnsRes = await api.getBlockChildren(columnListId);
  const columnIds = columnsRes.results.map((c) => c.id);

  if (columnIds.length !== originalColumns.length) {
    log(
      `two-pass 警告：預期 ${originalColumns.length} 個 columns，` +
      `實際取得 ${columnIds.length} 個 — 可能有 children 遺失`
    );
  }

  for (let i = 0; i < columnIds.length && i < savedColumnChildren.length; i++) {
    const children = savedColumnChildren[i];
    if (children.length > 0) {
      await api.appendBlockChildren(columnIds[i], children);
    }
  }
}

/**
 * Append a batch of blocks. On 422 with column_list present,
 * falls back to per-block append with two-pass for column_lists.
 */
async function appendBatch(parentId, blocks, batchLabel) {
  try {
    await api.appendBlockChildren(parentId, blocks);
    return;
  } catch (err) {
    const hasColumnList = blocks.some((b) => b.type === 'column_list');
    if (err.status !== 422 || !hasColumnList) {
      throw err;
    }
    log(`${batchLabel} 422 detected — falling back to column_list two-pass`);
  }

  for (const block of blocks) {
    if (block.type === 'column_list') {
      await appendColumnListTwoPass(parentId, block);
    } else {
      await api.appendBlockChildren(parentId, [block]);
    }
  }
}

async function appendBlocks(childPageId, blocks) {
  log('Step E: 開始 append blocks...');

  const totalBlocks = blocks.length;
  let appended = 0;

  for (let i = 0; i < totalBlocks; i += BATCH_SIZE) {
    const batch = blocks.slice(i, Math.min(i + BATCH_SIZE, totalBlocks));
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(totalBlocks / BATCH_SIZE);
    const label = `[${batchNum}/${totalBatches}]`;

    await appendBatch(childPageId, batch, label);

    appended += batch.length;
    log(`${label} appended ${batch.length} blocks (${appended}/${totalBlocks})`);
  }

  log(`Step E: 完成 — 共 append ${appended} blocks`);
}

// ============================================================
// Step F: State Update (10.8)
// ============================================================

function updateState(mapping, batch, outputMd, mappingPath) {
  log('Step F: 更新 mapping state...');

  const batchData = mapping.batches[batch];
  const md5 = md5File(outputMd);

  batchData.sandbox.last_synced_at = new Date().toISOString();
  batchData.sandbox.last_synced_source_md5 = md5;
  saveMapping(mapping, mappingPath);

  log(`Step F: last_synced_source_md5 = ${md5}`);
  log(`Step F: last_synced_at = ${batchData.sandbox.last_synced_at}`);
}

// ============================================================
// Main
// ============================================================

async function main() {
  const args = parseArgs();
  const { batch, mapping: mappingPath, dryRun } = args;

  const mapping = loadMapping(mappingPath);

  if (!mapping.batches || !mapping.batches[batch]) {
    die(`錯誤：mapping 中找不到 batch "${batch}"`);
  }

  const batchData = mapping.batches[batch];
  const childPageId = batchData.sandbox && batchData.sandbox.child_page_id;

  if (!childPageId) {
    die(
      `錯誤：batch "${batch}" 的 sandbox.child_page_id 尚未設定。\n` +
      `請在 Notion UI 建立 child page 後，將 URL 貼到 .claude/notion-mapping.json 的 sandbox.child_page_id 與 sandbox.child_page_url`
    );
  }

  const outputMd = resolveOutputMd(batch, batchData);

  log(`batch: ${batch}`);
  log(`output: ${outputMd}`);
  log(`target: ${childPageId}`);
  log(`mode: ${dryRun ? 'dry-run' : 'publish'}`);
  log('');

  // Step A: Archive existing content
  const archivedCount = await archiveExistingContent(childPageId);

  // Step B: Upload images
  const manifestPath = uploadImages(batch, outputMd, mappingPath, batchData);

  // Step C: Convert markdown → block JSON
  const blocks = convertMarkdown(outputMd, manifestPath);

  // Step D: Safety check
  // Step C.5: flatten depth > 2 before safety check
  const flattenedCount = { value: 0 };
  flattenDeepChildren(blocks, 0, flattenedCount);
  if (flattenedCount.value > 0) {
    log(`Step C.5: 平攤 ${flattenedCount.value} 個超過 Notion 2 層限制的深層 block（加 ⇨ 前綴標記）`);
  }

  const stats = safetyCheck(blocks);

  if (dryRun) {
    log('');
    log('=== DRY-RUN PREVIEW ===');
    console.log(JSON.stringify({
      batch,
      mode: 'dry-run',
      archived_blocks: archivedCount,
      top_level_blocks: blocks.length,
      total_blocks: stats.totalCount,
      max_depth: stats.maxDepth,
      column_list_count: stats.columnListCount,
      estimated_append_batches: stats.appendBatches,
      estimated_api_calls: stats.estimatedCalls,
      images_manifest: manifestPath || null,
    }, null, 2));
    log('dry-run 完成 — Steps E/F 已跳過');
    return;
  }

  // Step E: Append blocks
  await appendBlocks(childPageId, blocks);

  // Step F: State update
  // Reload mapping from disk — Step B's child processes wrote image cache
  // entries directly to the file, so our in-memory copy is stale.
  const freshMapping = loadMapping(mappingPath);
  updateState(freshMapping, batch, outputMd, mappingPath);

  // Final report
  log('');
  log('=== PUBLISH COMPLETE ===');
  console.log(JSON.stringify({
    batch,
    mode: 'publish',
    archived_blocks: archivedCount,
    appended_blocks: blocks.length,
    total_blocks: stats.totalCount,
    column_list_count: stats.columnListCount,
    child_page_id: childPageId,
    child_page_url: notionPageUrl(childPageId),
    synced_at: freshMapping.batches[batch].sandbox.last_synced_at,
    source_md5: freshMapping.batches[batch].sandbox.last_synced_source_md5,
  }, null, 2));
}

main().catch((err) => {
  process.stderr.write(`\n[publish] 錯誤：${err.message || err}\n`);
  if (err.status) {
    process.stderr.write(`  Notion API: ${err.status} ${err.code} — ${err.message}\n`);
  }
  if (err.requestId) {
    process.stderr.write(`  Request ID: ${err.requestId}\n`);
  }
  process.exit(1);
});
