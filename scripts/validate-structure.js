#!/usr/bin/env node
/**
 * Validate SRS batch structure.
 *
 * Directory names are resolved in this order:
 *   1. --mapping <path>           (explicit mapping file)
 *   2. .claude/notion-mapping.json (auto-detect if exists in CWD)
 *   3. legacy defaults: src/, assets/
 *
 * Checks:
 *   - Batch directory exists
 *   - {source_base_dir}/ exists and contains at least one R*.md
 *   - All {source_base_dir}/R*.md filenames match R\d{4}_.+\.md
 *   - Each R*.md contains the 六大章節 (一-六) as substring (any heading level)
 *   - {assets_base_dir}/R{NNNN}/ subfolders match an existing R-number (orphan check)
 *   - Non-R named subfolders in assets (e.g., 共用) are SKIPPED (intentional)
 *
 * Exit code:
 *   0 — all checks passed
 *   1 — one or more issues found (issues listed)
 *   2 — fatal error (batch / src dir missing)
 *
 * Usage:
 *   node scripts/validate-structure.js <batch-dir> [--mapping <path>]
 */

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mapping') {
      flags.mapping = argv[++i];
    } else if (a.startsWith('--mapping=')) {
      flags.mapping = a.slice('--mapping='.length);
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const batchDir = positional[0];
if (!batchDir) {
  console.error('Usage: node scripts/validate-structure.js <batch-dir> [--mapping <path>]');
  process.exit(2);
}

const batchId = path.basename(batchDir).replace(/-SRS$/, '');

// Resolve mapping: explicit flag > auto-detect .claude/notion-mapping.json > none
const defaultMappingPath = path.join(process.cwd(), '.claude', 'notion-mapping.json');
const mappingPath = flags.mapping
  ? path.resolve(flags.mapping)
  : (fs.existsSync(defaultMappingPath) ? defaultMappingPath : null);

let batchData = null;
if (mappingPath) {
  try {
    const mapping = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
    batchData = (mapping.batches && mapping.batches[batchId]) || null;
  } catch (e) {
    console.error(`Warning: failed to read mapping ${mappingPath}: ${e.message}`);
  }
}

const sourceBaseDir = (batchData && batchData.source_base_dir) || 'src';
const assetsBaseDir = (batchData && batchData.assets_base_dir) || 'assets';

const issues = [];
const errors = [];

const srcDir = path.join(batchDir, sourceBaseDir);
const assetsDir = path.join(batchDir, assetsBaseDir);

if (!fs.existsSync(batchDir)) errors.push(`Batch directory not found: ${batchDir}`);
if (!fs.existsSync(srcDir)) errors.push(`${sourceBaseDir}/ directory not found: ${srcDir}`);

const REQUIRED_SECTIONS = [
  '一、需求說明',
  '二、使用情境',
  '三、功能需求',
  '四、非功能需求',
  '五、驗收條件',
  '六、待釐清項目',
  '七、版本說明',
];
const validRPattern = /^R\d{4}_.+\.md$/;
const rNumbers = new Set();

if (errors.length === 0) {
  const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.md'));
  if (files.length === 0) {
    issues.push(`${sourceBaseDir}/ has no .md files`);
  }
  for (const f of files) {
    if (!validRPattern.test(f)) {
      issues.push(`${sourceBaseDir}/${f}: filename does not match R\\d{4}_.+\\.md`);
      continue;
    }
    const rNum = f.match(/^R(\d{4})/)[1];
    rNumbers.add(rNum);
    const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
    for (const sec of REQUIRED_SECTIONS) {
      if (!content.includes(sec)) {
        issues.push(`${sourceBaseDir}/${f}: missing section "${sec}"`);
      }
    }
  }

  if (fs.existsSync(assetsDir)) {
    const subdirs = fs.readdirSync(assetsDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
    for (const sub of subdirs) {
      const m = sub.match(/^R(\d{4})$/);
      if (!m) {
        // Non-R named subfolder (e.g., 共用 / shared) — intentional, skip
        continue;
      }
      if (!rNumbers.has(m[1])) {
        issues.push(`${assetsBaseDir}/${sub}: no matching ${sourceBaseDir}/R${m[1]}_*.md (orphan)`);
      }
    }
  }
}

console.log(`Validating ${batchDir}/`);
console.log('');

if (errors.length > 0) {
  console.error('✗ Fatal errors:');
  errors.forEach(e => console.error(`  · ${e}`));
  process.exit(2);
}

if (issues.length === 0) {
  console.log('✓ All checks passed');
  console.log(`  · ${rNumbers.size} requirement(s) found: ${[...rNumbers].sort().map(r => 'R' + r).join(', ')}`);
  process.exit(0);
}

console.log(`⚠ ${issues.length} issue(s) found:`);
issues.forEach(i => console.log(`  · ${i}`));
process.exit(1);
