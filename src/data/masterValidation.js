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
    return { ok: false, errors: ['items がArray型ではありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('品質マスタは最低1件の設定が必要です');
    return { ok: false, errors, warnings };
  }

  // スキーマチェック
  for (const [i, item] of items.entries()) {
    if (!item.id) {
      errors.push(`[品質][${i}] id が指定されていません`);
    }
    if (typeof item.point !== 'number' || item.point < 0) {
      errors.push(`[品質][${i}] point は0以上の数値である必要があります（got ${item.point}）`);
    }
    if (typeof item.label !== 'string' || item.label.trim().length === 0) {
      errors.push(`[品質][${i}] label は空でない文字列である必要があります`);
    }
  }

  // ビジネスルール: lowerBound が降順か
  const bounds = items.map(x => x.lowerBound).filter(x => x !== null && Number.isFinite(x));
  for (let i = 1; i < bounds.length; i++) {
    if (bounds[i] >= bounds[i - 1]) {
      errors.push(`[品質] lowerBound が降順でありません: ${bounds[i - 1]} → ${bounds[i]}`);
      break;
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
    return { ok: false, errors: ['items がArray型ではありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('規模マスタは最低1件の設定が必要です');
    return { ok: false, errors, warnings };
  }

  // スキーマチェック
  for (const [i, item] of items.entries()) {
    if (!item.id) {
      errors.push(`[規模][${i}] id が指定されていません`);
    }
    if (typeof item.point !== 'number' || item.point < 0) {
      errors.push(`[規模][${i}] point は0以上の数値である必要があります（got ${item.point}）`);
    }
    if (typeof item.label !== 'string' || item.label.trim().length === 0) {
      errors.push(`[規模][${i}] label は空でない文字列である必要があります`);
    }
  }

  // ビジネスルール: lowerBound が降順か
  const bounds = items.map(x => x.lowerBound).filter(x => x !== null && Number.isFinite(x));
  for (let i = 1; i < bounds.length; i++) {
    if (bounds[i] >= bounds[i - 1]) {
      errors.push(`[規模] lowerBound が降順でありません: ${bounds[i - 1]} → ${bounds[i]}`);
      break;
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * 部署マスタのバリデーション
 * @param {Array} items
 * @returns {{ok: boolean, errors: Array, warnings: Array}}
 */
function validateDepartmentMaster(items) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(items)) {
    return { ok: false, errors: ['items がArray型ではありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('部署マスタは最低1件の設定が必要です');
    return { ok: false, errors, warnings };
  }

  const deptCds = new Set();

  for (const [i, item] of items.entries()) {
    // スキーマ
    if (!item.id) {
      errors.push(`[部署][${i}] id が指定されていません`);
    }
    if (!item.deptCd || typeof item.deptCd !== 'string' || item.deptCd.trim().length === 0) {
      errors.push(`[部署][${i}] deptCd は空でない文字列である必要があります`);
      continue;
    }
    if (!item.deptName || typeof item.deptName !== 'string' || item.deptName.trim().length === 0) {
      errors.push(`[部署][${i}] deptName は空でない文字列である必要があります`);
    }

    // 重複チェック
    if (deptCds.has(item.deptCd)) {
      errors.push(`[部署][${i}] deptCd が重複しています: ${item.deptCd}`);
    }
    deptCds.add(item.deptCd);

    // 形式チェック（推奨: "GB20"のような形式）
    if (!/^[A-Z]{2}\d{2}$/.test(item.deptCd)) {
      warnings.push(`[部署][${i}] deptCd が標準形式（例: GB20）でありません: ${item.deptCd}`);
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
    return { ok: false, errors: ['items がArray型ではありません'], warnings };
  }

  if (items.length === 0) {
    errors.push('賞判定マスタは最低1件の設定が必要です');
    return { ok: false, errors, warnings };
  }

  const maxRanks = new Set();

  for (const [i, item] of items.entries()) {
    // スキーマ
    if (!item.id) {
      errors.push(`[賞判定][${i}] id が指定されていません`);
    }
    if (!item.awardName || typeof item.awardName !== 'string' || item.awardName.trim().length === 0) {
      errors.push(`[賞判定][${i}] awardName は空でない文字列である必要があります`);
    }
    if (!item.awardKey || typeof item.awardKey !== 'string' || item.awardKey.trim().length === 0) {
      errors.push(`[賞判定][${i}] awardKey は空でない文字列である必要があります`);
    }

    // maxRank: 数値、Infinity、またはnull（JSONシリアライズされたInfinity）を許可
    const normalizedMaxRank = item.maxRank === null ? Infinity : item.maxRank;
    if (typeof normalizedMaxRank !== 'number' && normalizedMaxRank !== Infinity) {
      errors.push(
        `[賞判定][${i}] maxRank は数値、Infinity、またはnullである必要があります（got ${typeof item.maxRank}）`
      );
      continue;
    }

    // 重複チェック
    if (maxRanks.has(normalizedMaxRank)) {
      errors.push(`[賞判定][${i}] maxRank が重複しています: ${normalizedMaxRank}`);
    }
    maxRanks.add(normalizedMaxRank);
  }

  // 昇順チェック（重要: recalculateRanks() で maxRank 昇順が前提）
  const sortedMaxRanks = Array.from(maxRanks)
    .filter(x => x !== Infinity)
    .sort((a, b) => a - b);
  for (let i = 1; i < sortedMaxRanks.length; i++) {
    if (sortedMaxRanks[i] <= sortedMaxRanks[i - 1]) {
      errors.push(`[賞判定] maxRank が昇順でありません`);
      break;
    }
  }

  // Infinity が存在するか（最下位区分）
  if (!maxRanks.has(Infinity)) {
    warnings.push('[賞判定] maxRank に Infinity（最下位「支給無し」）が設定されていません');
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
    return { ok: false, errors: ['masters がobject型ではありません'], warnings };
  }

  // 各マスタのバリデーション
  const qualityResult = validateQualityMaster(masters.quality?.items || []);
  errors.push(...qualityResult.errors.map(e => `【品質】${e}`));
  warnings.push(...qualityResult.warnings.map(w => `【品質】${w}`));

  const scaleResult = validateScaleMaster(masters.scale?.items || []);
  errors.push(...scaleResult.errors.map(e => `【規模】${e}`));
  warnings.push(...scaleResult.warnings.map(w => `【規模】${w}`));

  const departmentResult = validateDepartmentMaster(masters.department?.items || []);
  errors.push(...departmentResult.errors.map(e => `【部署】${e}`));
  warnings.push(...departmentResult.warnings.map(w => `【部署】${w}`));

  const awardResult = validateAwardMaster(masters.award?.items || []);
  errors.push(...awardResult.errors.map(e => `【賞判定】${e}`));
  warnings.push(...awardResult.warnings.map(w => `【賞判定】${w}`));

  return { ok: errors.length === 0, errors, warnings };
}

module.exports = {
  validateQualityMaster,
  validateScaleMaster,
  validateDepartmentMaster,
  validateAwardMaster,
  validateAllMasters,
};
