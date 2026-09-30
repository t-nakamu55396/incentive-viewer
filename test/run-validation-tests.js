#!/usr/bin/env node

/**
 * test/run-validation-tests.js
 *
 * サーバー起動 + バリデーションテスト自動実行スクリプト
 *
 * 実行: node test/run-validation-tests.js
 */

'use strict';

const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  bold: '\x1b[1m'
};

let serverProcess = null;

/**
 * サーバーを起動
 */
function startServer() {
  return new Promise((resolve, reject) => {
    console.log(`${colors.cyan}${colors.bold}サーバー起動中...${colors.reset}`);

    const cwd = path.join(__dirname, '..');
    serverProcess = spawn('node', ['server.js'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let serverReady = false;

    serverProcess.stdout.on('data', (data) => {
      const output = data.toString();
      if (!serverReady && output.includes('サーバー起動')) {
        serverReady = true;
        console.log(`${colors.green}✓ サーバー起動完了${colors.reset}\n`);
        resolve();
      }
    });

    serverProcess.stderr.on('data', (data) => {
      console.error(`${colors.yellow}サーバー警告: ${data}${colors.reset}`);
    });

    serverProcess.on('error', reject);

    // 30秒以内にサーバーが起動しない場合はタイムアウト
    setTimeout(() => {
      if (!serverReady) {
        reject(new Error('サーバー起動タイムアウト'));
      }
    }, 30000);
  });
}

/**
 * テストを実行
 */
function runTests() {
  return new Promise((resolve, reject) => {
    console.log(`${colors.cyan}${colors.bold}バリデーションテスト実行中...${colors.reset}\n`);

    const testProcess = spawn('node', ['test/test-validation-api.js'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit'
    });

    testProcess.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`テストプロセスが終了コード ${code} で終了しました`));
      }
    });

    testProcess.on('error', reject);
  });
}

/**
 * サーバーをシャットダウン
 */
function stopServer() {
  return new Promise((resolve) => {
    if (serverProcess) {
      console.log(`\n${colors.cyan}サーバー停止中...${colors.reset}`);
      serverProcess.kill('SIGTERM');
      setTimeout(resolve, 1000);
    } else {
      resolve();
    }
  });
}

/**
 * メイン処理
 */
async function main() {
  try {
    await startServer();
    await runTests();
    await stopServer();

    console.log(`${colors.green}${colors.bold}すべてのプロセスが完了しました${colors.reset}\n`);
    process.exit(0);
  } catch (err) {
    await stopServer();
    console.error(`${colors.red}${colors.bold}エラー: ${err.message}${colors.reset}`);
    process.exit(1);
  }
}

// Ctrl+C でクリーンアップ
process.on('SIGINT', async () => {
  console.log(`\n${colors.yellow}中断されました${colors.reset}`);
  await stopServer();
  process.exit(1);
});

main();
