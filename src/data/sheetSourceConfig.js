'use strict';

const fs = require('fs');
const path = require('path');
const { toJstIso } = require('../utils/jst');

/**
 * スプレッドシート取込元の設定（ID・シート名）の保存・読み込み
 *
 * 役割: 社員マスタ・抽出データ(ALL) それぞれの取得元スプレッドシート ID とシート名を data/secret/ に永続化する。
 * - 通常は変更しないため、一度保存すれば画面を開き直しても自動で入力される
 * - 保存は管理画面の「保存」操作でのみ行う（取込の実行では保存しない）
 * - data/secret/ は Google 連携情報を置くディレクトリで Git 管理対象外
 */

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const CONFIG_DIR = path.join(DATA_DIR, 'secret');

// Google のスプレッドシート ID は英数字・ハイフン・アンダースコアのみで構成される
const SPREADSHEET_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
// シート名は Google の仕様で使えない文字（\ / ? * [ ] :）を除外する
const SHEET_NAME_FORBIDDEN_PATTERN = /[\\/?*[\]:]/;
const SHEET_NAME_MAX_LENGTH = 100;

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
 * シート名を検証する
 *
 * @param {unknown} value - 検証対象（前後の空白は除去してから判定）
 * @returns {{ok: boolean, value: string, message: string}}
 */
function validateSheetName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) {
    return { ok: false, value: '', message: 'シート名を入力してください' };
  }
  if (name.length > SHEET_NAME_MAX_LENGTH) {
    return { ok: false, value: name, message: `シート名は ${SHEET_NAME_MAX_LENGTH} 文字以内で入力してください` };
  }
  if (SHEET_NAME_FORBIDDEN_PATTERN.test(name)) {
    return { ok: false, value: name, message: 'シート名に使えない文字（\\ / ? * [ ] :）が含まれています' };
  }
  return { ok: true, value: name, message: '' };
}

/**
 * 取込元の設定ストアを作成する
 *
 * @param {{fileName: string, defaultSheetName: string}} options
 *   fileName: data/secret/ 配下の保存ファイル名
 *   defaultSheetName: シート名が未設定のときに使う既定値
 * @returns {{configFile: string, load: Function, save: Function}}
 */
function createSheetSourceConfig({ fileName, defaultSheetName }) {
  const configFile = path.join(CONFIG_DIR, fileName);

  /**
   * 保存済みの設定を読み込む
   *
   * ファイルが無い・壊れている場合は未設定（ID 空・既定のシート名・updatedAt=null）として扱い、例外は投げない。
   *
   * @returns {{spreadsheetId: string, sheetName: string, updatedAt: string|null}}
   */
  function load() {
    const empty = { spreadsheetId: '', sheetName: defaultSheetName, updatedAt: null };
    if (!fs.existsSync(configFile)) return empty;

    try {
      const data = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
      const checkedId = validateSpreadsheetId(data.spreadsheetId);
      if (!checkedId.ok) return empty;
      const checkedName = validateSheetName(data.sheetName);
      return {
        spreadsheetId: checkedId.value,
        sheetName: checkedName.ok ? checkedName.value : defaultSheetName,
        updatedAt: data.updatedAt || null,
      };
    } catch (err) {
      console.warn(`[Sheet Config] スプレッドシート設定を読み込めませんでした（未設定として扱います）: ${err.message}`);
      return empty;
    }
  }

  /**
   * スプレッドシート ID とシート名を保存する
   *
   * 一時ファイルに書いてからリネームし、書き込み途中の破損を防ぐ。
   * sheetName を省略した場合は既定のシート名で保存する。
   *
   * @param {string} spreadsheetId - 保存する ID
   * @param {string} [sheetName] - 保存するシート名
   * @returns {{ok: boolean, spreadsheetId: string, sheetName: string, updatedAt: string|null, message: string}}
   */
  function save(spreadsheetId, sheetName = defaultSheetName) {
    const checkedId = validateSpreadsheetId(spreadsheetId);
    if (!checkedId.ok) {
      return { ok: false, spreadsheetId: '', sheetName: '', updatedAt: null, message: checkedId.message };
    }
    const checkedName = validateSheetName(sheetName);
    if (!checkedName.ok) {
      return { ok: false, spreadsheetId: '', sheetName: '', updatedAt: null, message: checkedName.message };
    }

    const updatedAt = toJstIso(new Date());
    const tmpFile = `${configFile}.tmp`;

    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({ spreadsheetId: checkedId.value, sheetName: checkedName.value, updatedAt }, null, 2),
      'utf-8'
    );
    fs.renameSync(tmpFile, configFile);

    return {
      ok: true,
      spreadsheetId: checkedId.value,
      sheetName: checkedName.value,
      updatedAt,
      message: 'スプレッドシート ID を保存しました',
    };
  }

  return { configFile, load, save };
}

module.exports = {
  validateSpreadsheetId,
  validateSheetName,
  createSheetSourceConfig,
};
