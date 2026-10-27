'use strict';

const fs = require('fs');
const path = require('path');
const { toJstIso } = require('../utils/jst');

/**
 * 社員マスタの取得元スプレッドシート ID の保存・読み込み
 *
 * 役割: 社員マスタ同期（OAuth 版）で使うスプレッドシート ID を data/secret/ に永続化する。
 * - 通常は変更しないため、一度保存すれば画面を開き直しても自動で入力される
 * - 保存は管理画面の「保存」操作でのみ行う（同期の実行では保存しない）
 * - data/secret/ は Google 連携情報を置くディレクトリで Git 管理対象外
 */

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const CONFIG_DIR = path.join(DATA_DIR, 'secret');
const CONFIG_FILE = path.join(CONFIG_DIR, 'employee_master_sheet.json');

// Google のスプレッドシート ID は英数字・ハイフン・アンダースコアのみで構成される
const SPREADSHEET_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * スプレッドシート ID を検証する
 *
 * @param {unknown} value - 検証対象（前後の空白は除去してから判定）
 * @returns {{ok: boolean, value: string, message: string}}
 */
function validateSpreadsheetId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!id) {
    return { ok: false, value: '', message: 'スプレッドシート ID を入力してください' };
  }
  if (!SPREADSHEET_ID_PATTERN.test(id)) {
    return {
      ok: false,
      value: id,
      message: 'スプレッドシート ID の形式が正しくありません（URL ではなく ID の部分のみを入力してください）',
    };
  }
  return { ok: true, value: id, message: '' };
}

/**
 * 保存済みのスプレッドシート ID を読み込む
 *
 * ファイルが無い・壊れている場合は未設定（空文字）として扱い、例外は投げない。
 *
 * @returns {{spreadsheetId: string, updatedAt: string|null}}
 */
function loadEmployeeMasterSheetConfig() {
  const empty = { spreadsheetId: '', updatedAt: null };
  if (!fs.existsSync(CONFIG_FILE)) return empty;

  try {
    const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    const checked = validateSpreadsheetId(data.spreadsheetId);
    if (!checked.ok) return empty;
    return { spreadsheetId: checked.value, updatedAt: data.updatedAt || null };
  } catch (err) {
    console.warn(`[Sheet Config] 社員マスタのスプレッドシート設定を読み込めませんでした（未設定として扱います）: ${err.message}`);
    return empty;
  }
}

/**
 * スプレッドシート ID を保存する
 *
 * 一時ファイルに書いてからリネームし、書き込み途中の破損を防ぐ。
 *
 * @param {string} spreadsheetId - 保存する ID
 * @returns {{ok: boolean, spreadsheetId: string, updatedAt: string|null, message: string}}
 */
function saveEmployeeMasterSheetConfig(spreadsheetId) {
  const checked = validateSpreadsheetId(spreadsheetId);
  if (!checked.ok) {
    return { ok: false, spreadsheetId: '', updatedAt: null, message: checked.message };
  }

  const updatedAt = toJstIso(new Date());
  const tmpFile = `${CONFIG_FILE}.tmp`;

  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(tmpFile, JSON.stringify({ spreadsheetId: checked.value, updatedAt }, null, 2), 'utf-8');
  fs.renameSync(tmpFile, CONFIG_FILE);

  return { ok: true, spreadsheetId: checked.value, updatedAt, message: 'スプレッドシート ID を保存しました' };
}

module.exports = {
  validateSpreadsheetId,
  loadEmployeeMasterSheetConfig,
  saveEmployeeMasterSheetConfig,
  CONFIG_FILE,
};
