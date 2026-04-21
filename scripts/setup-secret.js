#!/usr/bin/env node
/**
 * setup-secret.js
 *
 * 互動式設定 NOTION_TOKEN，寫入對應平台的 shell profile 或建立 .env 檔。
 *
 * 支援：
 *   macOS / Linux  → ~/.zshrc（預設）或 ~/.bash_profile
 *   Windows (PowerShell) → $PROFILE（通常是 Documents/PowerShell/Microsoft.PowerShell_profile.ps1）
 *   通用（所有平台）→ 在當前目錄建立 .env 檔（搭配 dotenv 或手動 source）
 *
 * 用法：
 *   node .claude/scripts/setup-secret.js
 *   node .claude/scripts/setup-secret.js --env-file   (直接建立 .env，不問互動)
 *   node .claude/scripts/setup-secret.js --profile    (直接寫入 shell profile，不問互動)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

const args = process.argv.slice(2);
const forceEnvFile = args.includes('--env-file');
const forceProfile = args.includes('--profile');

const isWindows = process.platform === 'win32';

// ── 工具函式 ────────────────────────────────────────────────────────────────

function ask(rl, question) {
  return new Promise(resolve => rl.question(question, resolve));
}

function maskToken(token) {
  if (!token || token.length < 12) return '***';
  return token.slice(0, 6) + '...' + token.slice(-4);
}

function appendLineIfMissing(filePath, line) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  if (existing.includes(line)) {
    return 'already-present';
  }
  const separator = existing.endsWith('\n') || existing === '' ? '' : '\n';
  fs.appendFileSync(filePath, `${separator}${line}\n`);
  return 'written';
}

// ── macOS / Linux：寫入 shell profile ────────────────────────────────────────

function writeToShellProfile(token) {
  const shell = process.env.SHELL || '';
  const defaultProfile = shell.includes('zsh')
    ? path.join(os.homedir(), '.zshrc')
    : path.join(os.homedir(), '.bash_profile');

  const exportLine = `export NOTION_TOKEN="${token}"`;
  const result = appendLineIfMissing(defaultProfile, exportLine);

  if (result === 'already-present') {
    console.log(`\n  已存在（不重複寫入）：${defaultProfile}`);
    console.log(`  NOTION_TOKEN 設定行已在檔案中。`);
  } else {
    console.log(`\n  已寫入：${defaultProfile}`);
    console.log(`  新增行：${exportLine}`);
  }

  console.log('\n  生效方式（選一）：');
  console.log(`    source ${defaultProfile}`);
  console.log('    或重新開一個終端視窗');
}

// ── Windows：提示寫入 PowerShell profile ─────────────────────────────────────

function writeToWindowsProfile(token) {
  // $PROFILE 展開通常是：
  //   %USERPROFILE%\Documents\PowerShell\Microsoft.PowerShell_profile.ps1
  const profileDir = path.join(os.homedir(), 'Documents', 'PowerShell');
  const profileFile = path.join(profileDir, 'Microsoft.PowerShell_profile.ps1');

  fs.mkdirSync(profileDir, { recursive: true });

  const setLine = `$env:NOTION_TOKEN = "${token}"`;
  const result = appendLineIfMissing(profileFile, setLine);

  if (result === 'already-present') {
    console.log(`\n  已存在（不重複寫入）：${profileFile}`);
  } else {
    console.log(`\n  已寫入：${profileFile}`);
    console.log(`  新增行：${setLine}`);
  }

  console.log('\n  生效方式：');
  console.log('    重新開一個 PowerShell 視窗');
  console.log('    或在目前視窗執行：. $PROFILE');
  console.log('\n  若看到「無法執行指令碼」錯誤，請先執行（一次性）：');
  console.log('    Set-ExecutionPolicy -Scope CurrentUser RemoteSigned');
}

// ── 通用：寫入 .env 檔 ────────────────────────────────────────────────────────

function writeToEnvFile(token) {
  const envFile = path.join(process.cwd(), '.env');
  const line = `NOTION_TOKEN=${token}`;
  const result = appendLineIfMissing(envFile, line);

  if (result === 'already-present') {
    console.log(`\n  已存在（不重複寫入）：${envFile}`);
  } else {
    console.log(`\n  已建立／更新：${envFile}`);
  }

  console.log('\n  提醒：');
  console.log('    .env 已加入 .gitignore（請確認），勿 commit 此檔案');
  console.log('    要讓 Claude Code 讀到，請用：');
  console.log('      macOS/Linux：export $(cat .env | xargs) && claude');
  console.log('      Windows PS：Get-Content .env | ForEach-Object { $k,$v=$_.split("="); [Environment]::SetEnvironmentVariable($k,$v,"Process") }');
}

// ── 主流程 ────────────────────────────────────────────────────────────────────

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log('═══════════════════════════════════════════════');
  console.log('  NOTION_TOKEN 設定工具');
  console.log('═══════════════════════════════════════════════');
  console.log();

  // 取得 token
  const existing = process.env.NOTION_TOKEN || '';
  let token;

  if (existing) {
    console.log(`  偵測到環境中已有 NOTION_TOKEN：${maskToken(existing)}`);
    const ans = await ask(rl, '  使用現有 token？[Y/n] ');
    if (ans.trim().toLowerCase() !== 'n') {
      token = existing;
    }
  }

  if (!token) {
    token = await ask(rl, '  請貼上你的 Notion Integration Token\n  (ntn_... 或 secret_...)：\n  > ');
    token = token.trim();
  }

  if (!token) {
    console.error('\n  沒有 token，中止。');
    rl.close();
    process.exit(1);
  }

  console.log(`\n  Token：${maskToken(token)}`);

  // 選擇寫入方式
  let mode;

  if (forceEnvFile) {
    mode = 'env-file';
  } else if (forceProfile) {
    mode = isWindows ? 'windows' : 'profile';
  } else {
    console.log('\n  要把 token 寫到哪裡？');
    if (isWindows) {
      console.log('    [1] PowerShell profile（每次開終端機自動生效）');
      console.log('    [2] .env 檔（手動 source，適合不想改 profile 的情況）');
    } else {
      console.log('    [1] Shell profile（~/.zshrc 或 ~/.bash_profile，每次開終端機自動生效）');
      console.log('    [2] .env 檔（手動 source，適合 CI 或多環境切換）');
    }
    const choice = await ask(rl, '  選擇 [1/2]，預設 1：');
    mode = (choice.trim() === '2') ? 'env-file' : (isWindows ? 'windows' : 'profile');
  }

  // 執行寫入
  console.log();
  if (mode === 'env-file') {
    writeToEnvFile(token);
  } else if (mode === 'windows') {
    writeToWindowsProfile(token);
  } else {
    writeToShellProfile(token);
  }

  // 提示更新 .mcp.json
  console.log('\n  下一步：');
  console.log('    確認 .mcp.json 中的 NOTION_TOKEN 已改為空字串');
  console.log('    （Claude Code 啟動時會繼承 shell 環境，空字串 = 使用系統環境變數）');
  console.log();

  rl.close();
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
