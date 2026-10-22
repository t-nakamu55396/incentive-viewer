'use strict';

/**
 * JSON マスタのバリデーション
 * - スキーマチェック（必須フィールド、型チェック）
 * - ビジネスルール（重複チェック、範囲チェック）
 */

/**
 * 品質マスタのバリデーション
 * @param {Array} items
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateQualityMaster(items) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(items)) {
    return { ok: false, errors: ['品質マスタ: データの形式が正しくありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('品質マスタ: 区分を1件以上登録してください');
    return { ok: false, errors, warnings };
  }

  // スキーマチェック
  const boundSet = new Set();
  for (const [i, item] of items.entries()) {
    if (!item.id) {
      errors.push(`品質マスタ（${i + 1}行目）: 内部IDがありません。画面を再読み込みしてください`);
    }
    if (typeof item.point !== 'number' || !Number.isInteger(item.point)) {
      errors.push(`品質マスタ（${i + 1}行目）: ポイントは整数で入力してください（入力値: ${item.point}）`);
    }
    if (typeof item.point === 'number' && (item.point < 0 || item.point > 100)) {
      errors.push(`品質マスタ（${i + 1}行目）: ポイントは0～100の範囲で入力してください（入力値: ${item.point}）`);
    }
    // 注: label は server 側で自動生成されるため、チェックスキップ

    // 重複チェック: 同一下限値
    if (item.lowerBound !== null && item.lowerBound !== undefined) {
      if (boundSet.has(item.lowerBound)) {
        errors.push(`品質マスタ（${i + 1}行目）: 下限値 (%) ${item.lowerBound} が重複しています`);
      }
      boundSet.add(item.lowerBound);
    }
  }

  // ビジネスルール: lowerBound が降順か、ポイントが降順か
  const bounds = items.map(x => x.lowerBound).filter(x => x !== null && Number.isFinite(x));
  for (let i = 1; i < bounds.length; i++) {
    if (bounds[i] >= bounds[i - 1]) {
      errors.push(`品質マスタ: 下限値 (%) は大きい順に並べてください（${bounds[i - 1]}% の次に ${bounds[i]}%）`);
      break;
    }
  }

  // ポイント逆転チェック: 下限値が大きいランクのポイント >= 下限値が小さいランクのポイント でないか
  for (let i = 0; i < items.length - 1; i++) {
    if (items[i].lowerBound !== null && items[i + 1].lowerBound !== null &&
        items[i].point < items[i + 1].point) {
      errors.push(`品質マスタ: 下限値 ${items[i].lowerBound}% のポイント(${items[i].point}pt) は、` +
        `下限値 ${items[i + 1].lowerBound}% のポイント(${items[i + 1].point}pt) より大きく設定してください`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 規模マスタのバリデーション
 * @param {Array} items
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateScaleMaster(items) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(items)) {
    return { ok: false, errors: ['規模マスタ: データの形式が正しくありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('規模マスタ: 区分を1件以上登録してください');
    return { ok: false, errors, warnings };
  }

  // スキーマチェック
  const boundSet = new Set();
  for (const [i, item] of items.entries()) {
    if (!item.id) {
      errors.push(`規模マスタ（${i + 1}行目）: 内部IDがありません。画面を再読み込みしてください`);
    }
    if (typeof item.point !== 'number' || !Number.isInteger(item.point)) {
      errors.push(`規模マスタ（${i + 1}行目）: ポイントは整数で入力してください（入力値: ${item.point}）`);
    }
    if (typeof item.point === 'number' && (item.point < 0 || item.point > 100)) {
      errors.push(`規模マスタ（${i + 1}行目）: ポイントは0～100の範囲で入力してください（入力値: ${item.point}）`);
    }
    // 注: label は server 側で自動生成されるため、チェックスキップ

    // 重複チェック: 同一下限値
    if (item.lowerBound !== null && item.lowerBound !== undefined) {
      if (boundSet.has(item.lowerBound)) {
        errors.push(`規模マスタ（${i + 1}行目）: 下限値 (円) ${item.lowerBound} が重複しています`);
      }
      boundSet.add(item.lowerBound);
    }
  }

  // ビジネスルール: lowerBound が降順か
  const bounds = items.map(x => x.lowerBound).filter(x => x !== null && Number.isFinite(x));
  for (let i = 1; i < bounds.length; i++) {
    if (bounds[i] >= bounds[i - 1]) {
      errors.push(`規模マスタ: 下限値 (円) は大きい順に並べてください（${bounds[i - 1]}円 の次に ${bounds[i]}円）`);
      break;
    }
  }

  // ポイント逆転チェック: 下限値が大きいランクのポイント >= 下限値が小さいランクのポイント でないか
  for (let i = 0; i < items.length - 1; i++) {
    if (items[i].lowerBound !== null && items[i + 1].lowerBound !== null &&
        items[i].point < items[i + 1].point) {
      errors.push(`規模マスタ: 下限値 ${items[i].lowerBound}円 のポイント(${items[i].point}pt) は、` +
        `下限値 ${items[i + 1].lowerBound}円 のポイント(${items[i + 1].point}pt) より大きく設定してください`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 部署マスタのバリデーション（機能強化版）
 * @param {Array} items - 新しい部署マスタ項目配列
 * @param {Object} opts - オプション
 *   - oldItems: 既存の部署マスタ項目配列（コード変更検出用）
 *   - employeeMasterPath: 社員マスタJSONのパス（削除制限チェック用）
 *   - extractDataPath: 抽出データ(ALL).csvのパス（削除制限チェック用。v7.2.0以降は(ALL)版のみ有効）
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateDepartmentMaster(items, opts = {}) {
  const errors = [];
  const warnings = [];
  const { oldItems = [], employeeMasterPath, extractDataPath } = opts;

  // items が配列でない場合のエラーハンドリング
  if (!Array.isArray(items)) {
    const itemsType = items === null ? 'null' : typeof items;
    // 詳細は開発者向けにログへ出し、利用者には項目名だけを返す
    console.error(`[validateDepartmentMaster] 部署マスタの形式不正（受け取った型: ${itemsType}, 値: ${JSON.stringify(items).substring(0, 100)}）`);
    return { ok: false, errors: ['部署マスタ: データの形式が正しくありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('部署マスタ: 部署を1件以上登録してください');
    return { ok: false, errors, warnings };
  }

  const deptCds = new Set();
  const oldDeptCdsMap = new Map();

  // 既存部署のマップを作成（ID → 部署コード）
  oldItems.forEach(item => {
    oldDeptCdsMap.set(item.id, item.deptCd);
  });

  for (const [i, item] of items.entries()) {
    // スキーマ
    if (!item.id) {
      errors.push(`部署マスタ（${i + 1}行目）: 内部IDがありません。画面を再読み込みしてください`);
    }
    if (!item.deptCd || typeof item.deptCd !== 'string' || item.deptCd.trim().length === 0) {
      errors.push(`部署マスタ（${i + 1}行目）: 部署CDは空欄にできません`);
      continue;
    }
    if (!item.deptName || typeof item.deptName !== 'string' || item.deptName.trim().length === 0) {
      errors.push(`部署マスタ（${i + 1}行目）: 部署名は空欄にできません`);
    }

    // 重複チェック
    if (deptCds.has(item.deptCd)) {
      errors.push(`部署マスタ（${i + 1}行目）: 部署CD "${item.deptCd}" が重複しています`);
    }
    deptCds.add(item.deptCd);

    // コード変更不可チェック（既存データのコード変更を防止）
    if (oldDeptCdsMap.has(item.id) && oldDeptCdsMap.get(item.id) !== item.deptCd) {
      errors.push(`部署マスタ（${i + 1}行目）: 登録済みの部署CDは変更できません（${oldDeptCdsMap.get(item.id)} → ${item.deptCd}）`);
    }

    // 形式チェック（推奨: "GB20"のような形式）
    if (!/^[A-Z]{2}\d{2}$/.test(item.deptCd)) {
      warnings.push(`部署マスタ（${i + 1}行目）: 部署CD "${item.deptCd}" は標準形式（例: GB20）ではありません`);
    }
  }

  // 削除制限チェック（使用中の部署は削除不可）
  if (opts.checkDeletion) {
    const deletedIds = oldItems
      .filter(oldItem => !items.some(newItem => newItem.id === oldItem.id))
      .map(oldItem => oldItem.deptCd);

    if (deletedIds.length > 0 && employeeMasterPath && extractDataPath) {
      const fs = require('fs');
      let usedDeptCds = new Set();

      // employee_master.json から使用中の部署コードを収集
      if (fs.existsSync(employeeMasterPath)) {
        try {
          const employeeMaster = JSON.parse(fs.readFileSync(employeeMasterPath, 'utf8'));
          if (employeeMaster.employees) {
            Object.values(employeeMaster.employees).forEach(emp => {
              if (emp.dept_cd) usedDeptCds.add(emp.dept_cd);
            });
          }
        } catch (err) {
          console.warn(`employee_master.json の読み込みに失敗: ${err.message}`);
        }
      }

      // 抽出データ(ALL).csv から使用中の部署コードを収集（v7.2.0以降）
      if (fs.existsSync(extractDataPath)) {
        try {
          const { loadCsvObjects } = require('./csvLoader');
          const { records } = loadCsvObjects(extractDataPath);
          records.forEach(record => {
            if (record['部署CD']) usedDeptCds.add(record['部署CD']);
          });
        } catch (err) {
          console.warn(`抽出データ(ALL).csv の読み込みに失敗: ${err.message}`);
        }
      }

      // 削除対象が使用中の場合はエラー
      deletedIds.forEach(deptCd => {
        if (usedDeptCds.has(deptCd)) {
          errors.push(`部署CD "${deptCd}" は社員・実績データで使用中のため削除できません`);
        }
      });
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 賞判定マスタのバリデーション
 * @param {Array} items
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateAwardMaster(items) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(items)) {
    return { ok: false, errors: ['賞判定マスタ: データの形式が正しくありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('賞判定マスタ: 賞を1件以上登録してください');
    return { ok: false, errors, warnings };
  }

  const maxRanks = new Set();

  for (const [i, item] of items.entries()) {
    // スキーマ
    if (!item.id) {
      errors.push(`賞判定マスタ（${i + 1}行目）: 内部IDがありません。画面を再読み込みしてください`);
    }
    if (!item.awardName || typeof item.awardName !== 'string' || item.awardName.trim().length === 0) {
      errors.push(`賞判定マスタ（${i + 1}行目）: 賞名は空欄にできません`);
    }
    if (!item.awardKey || typeof item.awardKey !== 'string' || item.awardKey.trim().length === 0) {
      errors.push(`賞判定マスタ（${i + 1}行目）: 賞の内部キーがありません。画面を再読み込みしてください`);
    }

    // maxRank: 数値、Infinity、またはnull（JSONシリアライズされたInfinity）を許可
    const normalizedMaxRank = item.maxRank === null ? Infinity : item.maxRank;
    if (typeof normalizedMaxRank !== 'number' && normalizedMaxRank !== Infinity) {
      errors.push(`賞判定マスタ（${i + 1}行目）: 対象順位は数値で入力してください`);
      continue;
    }

    // 重複チェック
    if (maxRanks.has(normalizedMaxRank)) {
      errors.push(`賞判定マスタ（${i + 1}行目）: 対象順位 ${normalizedMaxRank} が重複しています`);
    }
    maxRanks.add(normalizedMaxRank);
  }

  // 昇順チェック（重要: recalculateRanks() で maxRank 昇順が前提）
  // 元の items 配列の順序に沿って maxRank を検査
  let prevFiniteMaxRank = -Infinity;
  for (const [i, item] of items.entries()) {
    const normalizedMaxRank = item.maxRank === null ? Infinity : item.maxRank;
    if (normalizedMaxRank === Infinity) continue; // 最下位は順序チェック対象外

    if (normalizedMaxRank <= prevFiniteMaxRank) {
      errors.push(`賞判定マスタ: 対象順位は昇順になるように設定してください（${items[i-1]?.awardName || 'N/A'} の ${prevFiniteMaxRank} の後に ${item.awardName} の ${normalizedMaxRank} があります）`);
      break;
    }
    prevFiniteMaxRank = normalizedMaxRank;
  }

  // Infinity が存在するか（最下位区分）
  if (!maxRanks.has(Infinity)) {
    warnings.push('賞判定マスタ: 最下位の賞（対象順位が空欄）が設定されていません');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * マスタ全体のバリデーション（ファイルバージョンチェック）
 * @param {Object} masters - { quality, scale, department, award }
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateAllMasters(masters) {
  const errors = [];
  const warnings = [];

  if (typeof masters !== 'object' || masters === null) {
    return { ok: false, errors: ['マスタ: データの形式が正しくありません'], warnings };
  }

  // 各マスタのバリデーション
  const qualityResult = validateQualityMaster(masters.quality?.items || []);
  errors.push(...qualityResult.errors);
  warnings.push(...qualityResult.warnings);

  const scaleResult = validateScaleMaster(masters.scale?.items || []);
  errors.push(...scaleResult.errors);
  warnings.push(...scaleResult.warnings);

  const departmentResult = validateDepartmentMaster(masters.department?.items || []);
  errors.push(...departmentResult.errors);
  warnings.push(...departmentResult.warnings);

  const awardResult = validateAwardMaster(masters.award?.items || []);
  errors.push(...awardResult.errors);
  warnings.push(...awardResult.warnings);

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 区分マスタ（実行時の形式: { lowerBound, pt }）の形式を検証する。
 * 区分の判定（rules.js の lookupTier）は、下限値の降順・重複なし・点数が数値であることを前提とする。
 * @param {Array<{lowerBound: number, pt: number}>} list - 読み込み後の区分一覧
 * @param {string} label - 表示用の名称（例: 品質）
 * @returns {{ok: boolean, errors: string[], warnings: string[]}}
 */
function validateTierList(list, label) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(list) || list.length === 0) {
    errors.push(`${label}マスタ: 区分が1件もありません`);
    return { ok: false, errors, warnings };
  }

  const seen = new Set();
  list.forEach((tier, i) => {
    if (typeof tier.pt !== 'number' || !Number.isFinite(tier.pt)) {
      errors.push(`${label}マスタ（${i + 1}行目）: 点数（pt）が数値ではありません（入力値: ${tier.pt}）`);
    }
    const bound = tier.lowerBound;
    if (!(typeof bound === 'number' && (Number.isFinite(bound) || bound === -Infinity))) {
      errors.push(`${label}マスタ（${i + 1}行目）: 下限値が数値ではありません（入力値: ${bound}）`);
      return;
    }
    if (seen.has(bound)) {
      errors.push(`${label}マスタ（${i + 1}行目）: 下限値 ${bound} が重複しています`);
    }
    seen.add(bound);
    if (i > 0 && typeof list[i - 1].lowerBound === 'number' && list[i - 1].lowerBound < bound) {
      errors.push(`${label}マスタ（${i + 1}行目）: 下限値は大きい順に並べてください（${list[i - 1].lowerBound} の後に ${bound}）`);
    }
  });

  return { ok: errors.length === 0, errors, warnings };
}

module.exports = {
  validateQualityMaster,
  validateScaleMaster,
  validateDepartmentMaster,
  validateAwardMaster,
  validateAllMasters,
  validateTierList,
};
