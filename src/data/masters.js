'use strict';

const { loadCsvRows, parseNumber, parsePercent, normalizeHeader } = require('./csvLoader');
const { validateTierList, validateAwardMaster } = require('./masterValidation');

/**
 * マスター読込 (M2)
 * 基準pt.csv は「品質マスター」「規模マスター」「部署マスター」「賞判定マスター」が
 * 1ファイルに縦積みされている。マーカー行で分割して構造化する。
 */

/**
 * 縦積みCSVを各マスターに分解する。
 *
 * ⚠️ v3.3.0 以降: レガシー関数（互換性維持のみ）
 * - JSON マスタ（loadMastersFromJson）を優先使用
 * - CSV フォールバック廃止に伴い、通常は使用不要
 * - テスト・マイグレーション用途のみ
 *
 * @param {string} filePath
 * @returns {{ quality: Array, scale: Array, departments: Map<string,string>, awards: Array }}
 */
function loadMasters(filePath) {
  const rows = loadCsvRows(filePath);

  // 各セクションの開始行を検出する（col1 に見出しキーワードが入る）
  let qStart = -1;
  let sStart = -1;
  let dStart = -1;
  let aStart = -1; // 賞判定
  rows.forEach((row, i) => {
    const c1 = normalizeHeader(row[1] || '');
    if (qStart === -1 && c1.includes('品質')) qStart = i + 1;
    else if (sStart === -1 && c1 === '規模') sStart = i + 1;
    else if (dStart === -1 && c1.includes('部署')) dStart = i + 1;
    else if (aStart === -1 && c1.includes('賞')) aStart = i + 1;
  });

  const quality = parseQuality(rows.slice(qStart, sStart - 1));
  const scale = parseScale(rows.slice(sStart, dStart - 1));
  // 賞判定セクションがあれば部署はその直前まで。無ければ末尾まで（旧レイアウト互換）。
  const departments = parseDepartments(rows.slice(dStart, aStart === -1 ? undefined : aStart - 1));
  const awards = aStart === -1 ? [] : parseAwards(rows.slice(aStart));

  return { quality, scale, departments, awards };
}

/**
 * 品質マスター: 対工期進捗率(%)の下限値 → Pt。
 * 降順に並べ、値 >= 下限 で最初に一致したPtを採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{ lowerBound: number, pt: number }>}
 */
function parseQuality(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const pt = parseNumber(lastNonEmpty(row));
    if (!Number.isFinite(pt)) continue;
    // col1 が下限パーセント（"120.00%"）。"未満" 等は下限なし(-Infinity)。
    let lowerBound = parsePercent(row[1]);
    if (!Number.isFinite(lowerBound)) lowerBound = -Infinity;
    list.push({ lowerBound, pt });
  }
  list.sort((a, b) => b.lowerBound - a.lowerBound);
  // 範囲ラベルを付与（例: "120.00%以上" / "98.00%〜103.99%" / "97.99%未満"）
  list.forEach((t, i) => {
    if (t.lowerBound === -Infinity) {
      const lowestFinite = list[i - 1] ? list[i - 1].lowerBound : 0;
      t.label = `${fmtPct(lowestFinite - 0.01)}未満`;
    } else if (i === 0) {
      t.label = `${fmtPct(t.lowerBound)}以上`;
    } else {
      t.label = `${fmtPct(t.lowerBound)}〜${fmtPct(list[i - 1].lowerBound - 0.01)}`;
    }
  });
  return list;
}

/**
 * 規模マスター: 収益金額の下限値 → Pt。
 * 降順に並べ、金額 >= 下限 で最初に一致したPtを採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{ lowerBound: number, pt: number, label: string }>}
 */
function parseScale(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const pt = parseNumber(row[2]);
    if (!Number.isFinite(pt)) continue;
    // col1 が下限金額（"20,000,000"）。"100,000未満" 等は下限なし(-Infinity)。
    let lowerBound = parseNumber(row[1]);
    if (!Number.isFinite(lowerBound)) lowerBound = -Infinity;
    list.push({ lowerBound, pt });
  }
  list.sort((a, b) => b.lowerBound - a.lowerBound);
  // 範囲ラベルを付与（例: "20,000,000円以上" / "100,000円未満"）
  list.forEach((t, i) => {
    if (t.lowerBound === -Infinity) {
      const lowestFinite = list[i - 1] ? list[i - 1].lowerBound : 0;
      t.label = `${fmtYen(lowestFinite)}円未満`;
    } else {
      t.label = `${fmtYen(t.lowerBound)}円以上`;
    }
  });
  return list;
}

/** パーセントを "120.00%" 形式に整形する。 */
function fmtPct(n) {
  return `${Number(n).toFixed(2)}%`;
}

/** 金額を3桁カンマ区切りに整形する。 */
function fmtYen(n) {
  return Number(n).toLocaleString('ja-JP');
}

/**
 * 部署マスター: 部署コード → 部署名。
 * @param {string[][]} dataRows
 * @returns {Map<string,string>}
 */
function parseDepartments(dataRows) {
  const map = new Map();
  for (const row of dataRows) {
    const code = normalizeHeader(row[1] || '');
    const name = String(row[2] || '').trim();
    if (code && name) map.set(code, name);
  }
  return map;
}

/**
 * 賞判定マスター: 順位上限 → 賞名・賞キー。
 *   col1 = 順位上限（その順位までが該当。数値でなければ上限なし=Infinity の最下位区分）
 *   col2 = 賞名 / col3 = 賞キー（画面のバッジ配色キー: top/gold/silver/bronze/expect/none）
 * 順位上限の昇順に並べ、rank <= 上限 で最初に一致した区分を採用する。
 * @param {string[][]} dataRows
 * @returns {Array<{maxRank:number, 賞:string, 賞キー:string}>}
 */
function parseAwards(dataRows) {
  const list = [];
  for (const row of dataRows) {
    const name = String(row[2] || '').trim();
    const key = normalizeHeader(row[3] || '');
    if (!name || !key) continue; // 賞名・賞キーが揃わない行は除外
    let maxRank = parseNumber(row[1]);
    if (!Number.isFinite(maxRank)) maxRank = Infinity; // 「以上」等の最下位（支給無し）区分
    list.push({ maxRank, 賞: name, 賞キー: key });
  }
  list.sort((a, b) => a.maxRank - b.maxRank);
  return list;
}

/**
 * 区分リストを下限値の降順（上位区分が先頭）に並べ替える。-Infinity（「未満」の区分）は末尾に来る。
 * 比較は差分ではなく大小で行う（-Infinity 同士の差は NaN になり、並べ替えが不定になるため）。
 * @param {Array<{lowerBound:number}>} list
 * @returns {Array<{lowerBound:number}>}
 */
function sortTiersDesc(list) {
  return list.sort((a, b) => {
    if (a.lowerBound === b.lowerBound) return 0;
    return a.lowerBound < b.lowerBound ? 1 : -1;
  });
}

/** 行の末尾から最初に空でないセルを返す（Pt列が末尾にあるため）。 */
function lastNonEmpty(row) {
  for (let i = row.length - 1; i >= 0; i--) {
    if (String(row[i]).trim() !== '') return row[i];
  }
  return '';
}

/**
 * JSON版マスタを読み込む（強化版 v3.1.0）
 *
 * 【改修内容】
 * - 各JSONファイルが存在しないときはデフォルト値を返す
 * - ファイル不足時もシステムが継続可能（エラーはログに出力）
 * - CSV版との形式互換性を完全に維持
 *
 * @param {string} masterDir - master/ ディレクトリパス
 * @returns {{ quality: Array, scale: Array, departments: Map, awards: Array }}
 */
function loadMastersFromJson(masterDir) {
  const fs = require('fs');
  const path = require('path');

  // 各JSONファイルのパス
  const qualityPath = path.join(masterDir, 'quality_point_master.json');
  const scalePath = path.join(masterDir, 'scale_point_master.json');
  const departmentPath = path.join(masterDir, 'department_master.json');
  const awardPath = path.join(masterDir, 'award_master.json');

  // 【改修】各ファイルの読み込みをトライ・キャッチで個別処理
  let quality = null;
  let scale = null;
  let department = null;
  let award = null;

  try {
    if (fs.existsSync(qualityPath)) {
      quality = JSON.parse(fs.readFileSync(qualityPath, 'utf8'));
    } else {
      console.warn(`[マスタ読込] quality_point_master.json が見つかりません: ${qualityPath}`);
    }
  } catch (err) {
    console.error(`[マスタ読込] quality_point_master.json 解析エラー:`, err.message);
  }

  try {
    if (fs.existsSync(scalePath)) {
      scale = JSON.parse(fs.readFileSync(scalePath, 'utf8'));
    } else {
      console.warn(`[マスタ読込] scale_point_master.json が見つかりません: ${scalePath}`);
    }
  } catch (err) {
    console.error(`[マスタ読込] scale_point_master.json 解析エラー:`, err.message);
  }

  try {
    if (fs.existsSync(departmentPath)) {
      department = JSON.parse(fs.readFileSync(departmentPath, 'utf8'));
    } else {
      console.warn(`[マスタ読込] department_master.json が見つかりません: ${departmentPath}`);
    }
  } catch (err) {
    console.error(`[マスタ読込] department_master.json 解析エラー:`, err.message);
  }

  try {
    if (fs.existsSync(awardPath)) {
      award = JSON.parse(fs.readFileSync(awardPath, 'utf8'));
    } else {
      console.warn(`[マスタ読込] award_master.json が見つかりません: ${awardPath}`);
    }
  } catch (err) {
    console.error(`[マスタ読込] award_master.json 解析エラー:`, err.message);
  }

  // 【改修】デフォルト値の設定（ファイル不足時も動作継続）
  if (!quality) {
    console.warn(`[マスタ読込] 品質マスタ: デフォルト値を使用`);
    quality = { items: [] };
  }
  if (!scale) {
    console.warn(`[マスタ読込] 規模マスタ: デフォルト値を使用`);
    scale = { items: [] };
  }
  if (!department) {
    console.warn(`[マスタ読込] 部署マスタ: デフォルト値を使用`);
    department = { items: [] };
  }
  if (!award) {
    console.warn(`[マスタ読込] 賞判定マスタ: デフォルト値を使用`);
    award = { items: [] };
  }

  // CSV版の形式に正規化（集計ロジック互換性のため）
  // 区分判定（rules.js の lookupTier）は下限値の降順を前提とするため、読み込み時に必ず並べ替える。
  const qualityList = sortTiersDesc((quality.items || []).map(q => ({
    lowerBound: q.lowerBound !== null ? q.lowerBound : -Infinity,
    pt: q.point,
    label: q.label,
  })));

  const scaleList = sortTiersDesc((scale.items || []).map(s => ({
    lowerBound: s.lowerBound !== null ? s.lowerBound : -Infinity,
    pt: s.point,
    label: s.label,
  })));

  const departmentMap = new Map(
    (department.items || []).map(d => [d.deptCd, d.deptName])
  );

  // 区分の形式を検証（実行時の判定が誤らないよう、問題があれば警告する。読み込みは継続）
  for (const [label, list] of [['品質', qualityList], ['規模', scaleList]]) {
    const v = validateTierList(list, label);
    v.errors.forEach((e) => console.warn(`[マスタ検証] ${e}`));
  }

  // 賞判定は maxRank の昇順が前提（awardForRank は先頭から順に判定する）
  const awardRaw = award.items || [];
  const rawAwardCheck = validateAwardMaster(awardRaw);
  [...rawAwardCheck.errors, ...rawAwardCheck.warnings].forEach((m) => console.warn(`[マスタ検証] ${m}`));
  const awardList = awardRaw.map(a => ({
    maxRank: a.maxRank === null ? Infinity : a.maxRank,
    賞: a.awardName,
    賞キー: a.awardKey,
  })).sort((a, b) => (a.maxRank === b.maxRank ? 0 : (a.maxRank < b.maxRank ? -1 : 1)));

  return {
    quality: qualityList,
    scale: scaleList,
    departments: departmentMap,
    awards: awardList,
  };
}

/**
 * JSON版マスタロード（完全化版 v3.3.0）
 *
 * 【改修内容 Phase 3】
 * - CSV フォールバック完全削除
 * - JSON版のみで動作
 * - JSON ファイル不足時はエラーを発生させ、詳細メッセージを出力
 *
 * ⚠️ v3.3.0 以降: JSON マスタが必須
 * - data/draft/master/ 配下の 4 つの JSON ファイルが必須
 * - 不足時はシステム起動が失敗（デグレ防止）
 *
 * @param {string} masterJsonDir - master/ ディレクトリパス（JSON版必須）
 * @param {string} masterCsvPath - 基準pt.csv のパス（v3.3.0 では参考のみ、未使用）
 * @returns {{ quality: Array, scale: Array, departments: Map, awards: Array }}
 */
function loadMastersAuto(masterJsonDir, masterCsvPath) {
  const fs = require('fs');
  const path = require('path');

  // 【Phase 3】JSON版が必須 - ディレクトリ存在確認
  if (!fs.existsSync(masterJsonDir)) {
    const errMsg = `❌ マスタ JSON ディレクトリが見つかりません: ${masterJsonDir}`;
    console.error(`[マスタ読込] ${errMsg}`);
    throw new Error(errMsg);
  }

  // JSON版の読み込み試行
  try {
    const result = loadMastersFromJson(masterJsonDir);

    // マスタの完全性を検証
    const validation = validateMastersJson(result);
    if (!validation.ok) {
      const errMsg = `❌ マスタJSONが不完全です:\n${validation.errors.join('\n')}`;
      console.error(`[マスタ読込] ${errMsg}`);
      throw new Error(errMsg);
    }

    return result;
  } catch (err) {
    // JSON読み込みに失敗した場合、詳細エラーを出力して終了
    const errMsg = `❌ マスタJSON読み込みエラー: ${err.message}\n\n要件:\n- data/draft/master/quality_point_master.json\n- data/draft/master/scale_point_master.json\n- data/draft/master/department_master.json\n- data/draft/master/award_master.json`;
    console.error(`[マスタ読込] ${errMsg}`);
    throw err;
  }
}

/**
 * JSON版マスタのバリデーション（v3.1.0新規）
 * マスタが不完全な場合、詳細なエラーメッセージを返す
 *
 * @param {Object} masters - loadMastersFromJson() の出力
 * @returns {{ ok: boolean, errors: Array<string> }}
 */
function validateMastersJson(masters) {
  const errors = [];

  if (!masters.quality || masters.quality.length === 0) {
    errors.push('❌ 品質マスタが空です。quality_point_master.json を確認してください。');
  }
  if (!masters.scale || masters.scale.length === 0) {
    errors.push('❌ 規模マスタが空です。scale_point_master.json を確認してください。');
  }
  if (!masters.departments || masters.departments.size === 0) {
    errors.push('❌ 部署マスタが空です。department_master.json を確認してください。');
  }
  if (!masters.awards || masters.awards.length === 0) {
    errors.push('❌ 賞判定マスタが空です。award_master.json を確認してください。');
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

module.exports = { loadMasters, loadMastersFromJson, loadMastersAuto, validateMastersJson };
