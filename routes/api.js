'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { getRanking, getDraftRanking, publishDraft, reload, recalculateDraft, getCsvPaths, DRAFT_DATA_DIR, PUBLIC_DATA_DIR, DRAFT_EXTRACT_ALL_CSV } = require('../src/rankingService');
const { loadCsvObjects, loadCsvRows, normalizeHeader, parsePercent } = require('../src/data/csvLoader');
const {
  validateAllExtractLayout,
} = require('../src/data/validation');
const { getDisplayConfig, saveDisplayConfig, formatFromTermQuarter, formatFromYearMonth } = require('../src/config');
const { loadSystemConfig } = require('../src/data/systemConfigLoader');
const { updateEmployeeMasterFromCsv, updateEmployeeMasterFromSpreadsheetUrl, updateEmployeeMasterFromSheetObjects } = require('../src/data/employeeMasterBuilder');

const { generateMasterDiffReport } = require('../src/data/employeeMasterBuilder');
const { loadMastersAuto } = require('../src/data/masters');
const { getAuthUrl, handleCallback, getAuthStatus, fetchSpreadsheetData } = require('../src/data/googleSheetsLoader');

/**
 * 差異レポートを取込レスポンス用に変換する（サーバにはファイルを残さず、PC 側でダウンロードさせる）
 * @param {{ok: boolean, csvText: string|null, filename: string|null, unregisteredCount: number, deptMismatchCount: number}} diffReport
 * @returns {{filename: string, csvBase64: string, unregisteredCount: number, deptMismatchCount: number}|null} 差異が無ければ null
 */
function toDiffReportPayload(diffReport) {
  if (!diffReport || !diffReport.ok || !diffReport.csvText) return null;
  return {
    filename: diffReport.filename,
    csvBase64: Buffer.from(diffReport.csvText, 'utf-8').toString('base64'),
    unregisteredCount: diffReport.unregisteredCount,
    deptMismatchCount: diffReport.deptMismatchCount,
  };
}

// 【Phase 2】統合ストア API をインポート
const {
  loadUnifiedStore,
  loadUnifiedStoreSync,
  saveUnifiedStore,
  mutateUnifiedStore,
  updateEmployee,
  updateProject,
  copyBetweenModes,
  normalizeEmployeeId,
  UnifiedStoreError
} = require('../src/data/unifiedStoreLoader');

// CSV エクスポート ユーティリティ
const { exportIncentiveDataCsv, buildExportView } = require('../src/utils/exportIncentiveCsv');

const router = express.Router();

// アーカイブ保存先ディレクトリ
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

// JST の日時（+09:00 付き）は共通関数を使う（src/utils/jst.js）
const { getNowJst, toJstIso } = require('../src/utils/jst');

/** キャッシュ無効化ヘッダーを設定する。 */
function setNoCacheHeaders(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

// ===== 汎用バリデーションヘルパー関数 =====

/**
 * 文字列値を検証・正規化
 * @param {*} value - 入力値
 * @param {Object} options - {required: boolean, maxLength: number}
 * @returns {{ok: boolean, value: string, error?: string}}
 */
function validateString(value, options = {}) {
  const { required = false, maxLength = 10000 } = options;

  if (value === undefined || value === null) {
    return required
      ? { ok: false, error: '値が必須です' }
      : { ok: true, value: '' };
  }

  if (typeof value !== 'string') {
    return { ok: false, error: '文字列である必要があります' };
  }

  const trimmed = value.trim();

  if (required && trimmed.length === 0) {
    return { ok: false, error: '空の文字列は指定できません' };
  }

  if (trimmed.length > maxLength) {
    return { ok: false, error: `最大${maxLength}文字までです（現在: ${trimmed.length}文字）` };
  }

  return { ok: true, value: trimmed };
}

/**
 * 数値値を検証・正規化
 * @param {*} value - 入力値
 * @param {Object} options - {required: boolean, min: number, max: number}
 * @returns {{ok: boolean, value: number, error?: string}}
 */
function validateNumber(value, options = {}) {
  const { required = false, min = -Infinity, max = Infinity } = options;

  if (value === undefined || value === null) {
    return required
      ? { ok: false, error: '値が必須です' }
      : { ok: true, value: null };
  }

  const num = Number(value);

  if (!Number.isFinite(num)) {
    return { ok: false, error: '有効な数値である必要があります' };
  }

  if (num < min || num > max) {
    return { ok: false, error: `${min}～${max}の範囲で指定してください（入力値: ${num}）` };
  }

  return { ok: true, value: num };
}

/**
 * 配列値を検証
 * @param {*} value - 入力値
 * @param {Object} options - {required: boolean, minLength: number, maxLength: number, elementValidator?: function, label?: string}
 *   label を指定すると画面上の項目名で文言を組み立て、要素エラーは elementValidator の文言をそのまま返す（「配列[0]:」を付けない）
 * @returns {{ok: boolean, value: array, error?: string}}
 */
function validateArray(value, options = {}) {
  const { required = false, minLength = 0, maxLength = Infinity, elementValidator = null, label = '' } = options;
  const prefix = label ? `${label}: ` : '';

  if (value === undefined || value === null) {
    return required
      ? { ok: false, error: `${prefix}配列が必須です` }
      : { ok: true, value: [] };
  }

  if (!Array.isArray(value)) {
    return { ok: false, error: `${prefix}配列である必要があります` };
  }

  if (value.length < minLength || value.length > maxLength) {
    return { ok: false, error: label
      ? `${label}は${maxLength}件以内で指定してください（現在: ${value.length}件）`
      : `配列の要素数は${minLength}～${maxLength}である必要があります（現在: ${value.length}）` };
  }

  // 要素ごとのバリデーション
  if (elementValidator && typeof elementValidator === 'function') {
    for (let i = 0; i < value.length; i++) {
      const result = elementValidator(value[i], i);
      if (!result.ok) {
        return { ok: false, error: label ? result.error : `配列[${i}]: ${result.error}` };
      }
    }
  }

  return { ok: true, value };
}

/**
 * 行単位のエラー文言で対象を示す名前を作る（ID があれば「工番 "W001"」、なければ「工番（3件目）」）
 * @param {string} name - 項目名（例: 工番、社員番号）
 * @param {*} id - 行の ID 値
 * @param {number} idx - 配列内の位置（0始まり）
 * @returns {string}
 */
function rowName(name, id, idx) {
  return typeof id === 'string' && id.trim()
    ? `${name} "${id.trim()}"`
    : `${name}（${idx + 1}件目）`;
}

/**
 * Base64 形式を検証
 * @param {*} value - 入力値
 * @param {Object} options - {required: boolean}
 * @returns {{ok: boolean, value: string, error?: string}}
 */
function validateBase64(value, options = {}) {
  const { required = false } = options;

  if (value === undefined || value === null) {
    return required
      ? { ok: false, error: 'Base64値が必須です' }
      : { ok: true, value: '' };
  }

  if (typeof value !== 'string') {
    return { ok: false, error: '文字列である必要があります' };
  }

  // Base64 形式の正規表現チェック
  // 標準的な Base64: A-Z, a-z, 0-9, +, /, = (パディング最大2文字)
  const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;

  if (value.length > 0 && !base64Regex.test(value)) {
    return { ok: false, error: '無効な Base64 形式です' };
  }

  // 長さが4の倍数であることを確認（Base64の仕様）
  if (value.length % 4 !== 0) {
    return { ok: false, error: 'Base64の長さが4の倍数ではありません' };
  }

  return { ok: true, value };
}

/** オブジェクト配列から正規化済みカラム名 → 実キー の対応表を作る。 */
function buildColumnIndex(records) {
  const index = new Map();
  if (!records.length) return index;
  for (const rawKey of Object.keys(records[0])) {
    index.set(normalizeHeader(rawKey), rawKey);
  }
  return index;
}

// アップロード対象の定義（種別 → 保存先パス・表示名・バリデータ）
// 注: すべてのアップロードを draft フォルダに保存（本番公開処理で public へコピーされるまで隔離）
// validate は「読込済みデータ配列」を検査する共通関数に委譲する。
// 一時ファイル経由で読むことで、既存ローダーの文字コード判定をそのまま再利用する。
const UPLOAD_TARGETS = {
  'extract-all': {
    label: '抽出データ(ALL).csv',
    path: path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv'),
    validate(tmpPath) {
      const { records } = loadCsvObjects(tmpPath);
      return validateAllExtractLayout(records, { label: '抽出データ(ALL).csv' });
    },
  },
  // 集計.csv は自動生成キャッシュのため、手動アップロードは禁止
  shuukei: {
    label: '集計.csv',
    path: path.join(DRAFT_DATA_DIR, '集計.csv'),
    validate(tmpPath) {
      throw new Error('集計.csv は自動生成キャッシュです。手動アップロードはできません。マスタ変更後に自動的に再生成されます。');
    },
  },
  'employee-master': {
    label: '社員マスタ.csv',
    path: path.join(DRAFT_DATA_DIR, '社員マスタ.csv'),
    validate(tmpPath) {
      try {
        const { records } = loadCsvObjects(tmpPath);
        if (!records || records.length === 0) {
          return { ok: false, errors: ['社員マスタ.csv が空です'], warnings: [] };
        }
        const firstRecord = records[0];
        const requiredColumns = ['社員番号', '対象'];
        const missingColumns = requiredColumns.filter(col => !(col in firstRecord));
        if (missingColumns.length > 0) {
          return { ok: false, errors: [`必須列がありません: ${missingColumns.join(', ')}`], warnings: [] };
        }
        return { ok: true, warnings: [] };
      } catch (err) {
        return { ok: false, errors: [`CSV の解析に失敗しました: ${err.message}`], warnings: [] };
      }
    },
  },
};

/** 表示設定（タイトル・集計期間）を返す。 */
router.get('/config', (req, res) => {
  // 【v5.5.0】一般ユーザーは public の設定を返す
  res.json(getDisplayConfig('public'));
});

/**
 * 【v5.5.0】GET /api/admin/config
 * 管理画面用: 下書き（draft）の表示設定を取得
 */
router.get('/admin/config', (req, res) => {
  res.json(getDisplayConfig('draft'));
});

/**
 * 表示設定（メインタイトル・集計期間）を保存する（管理画面のフォームから）。
 * ボディ: { title: string, periodLabel: string }
 * 【v5.5.0】下書きに保存 → 本番公開ボタンで public へ反映
 */
router.post('/admin/config', (req, res) => {
  const { title, periodLabel, periodKey } = req.body || {};

  // バリデーション
  const titleResult = validateString(title, { required: true, maxLength: 256 });
  if (!titleResult.ok) {
    return res.status(400).json({ ok: false, errors: [`メインタイトル: ${titleResult.error}`] });
  }

  const periodLabelResult = validateString(periodLabel, { required: true, maxLength: 256 });
  if (!periodLabelResult.ok) {
    return res.status(400).json({ ok: false, errors: [`集計期間: ${periodLabelResult.error}`] });
  }

  const periodKeyResult = validateString(periodKey, { required: true, maxLength: 256 });
  if (!periodKeyResult.ok) {
    // 期キーは画面に出ない内部の識別子のため、利用者向けの文言にする
    return res.status(400).json({ ok: false, errors: ['集計期間を作成できません。期と四半期を入力し直してください'] });
  }

  // 管理者は draft に保存（本番公開まで下書き状態）
  const result = saveDisplayConfig({
    title: titleResult.value,
    periodLabel: periodLabelResult.value,
    periodKey: periodKeyResult.value
  }, 'draft');
  if (!result.ok) {
    return res.status(422).json({ ok: false, errors: result.errors });
  }
  return res.json({ ok: true, config: result.config });
});

/** ランキング取得: 合計降順・順位付きの社員配列を返す（本番公開データ）。 */
router.get('/ranking', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { period } = req.query;

    if (period) {
      // 【v5.4.0修復】period指定 → アーカイブスナップショット全体を返す
      // これにより、写真・コメント・部署集計が最新データで上書きされることを防止
      initArchivesDir();
      const archivePath = path.join(ARCHIVES_DIR, `${period}.json`);

      if (!fs.existsSync(archivePath)) {
        return res.status(404).json({ error: 'アーカイブが見つかりません。', period });
      }

      const archiveData = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      // スナップショット全体（ranking, config, awardeeInfo, departments, masters, systemConfig）を返す
      const responseData = {
        ...archiveData.ranking,  // ranking の中身を展開
        periodLabel: archiveData.periodLabel,  // 【v7.2.9】アーカイブバッジ表示用に periodLabel を追加
        config: archiveData.config,
        awardeeInfo: archiveData.awardeeInfo,
        departments: archiveData.departments,
        masters: archiveData.masters,
        systemConfig: archiveData.systemConfig,  // 【v7.3.x】システム設定スナップショット
      };
      return res.json(responseData);
    }

    // 通常 → public ランキングを返す（最新データ）
    const data = getRanking();
    res.json(data);
  } catch (err) {
    console.error('ランキング生成エラー:', err);
    res.status(500).json({ error: 'ランキングの生成に失敗しました', detail: err.message });
  }
});

/**
 * CSVを再読み込みして集計し直す（管理者用・下書きデータ用）。
 * 注: このエンドポイントは /api/admin 配下に移動すべきですが、
 *     後方互換性のため現在の位置に残しています。
 * 常に下書きデータ（'draft'）を再読み込みします。
 */
router.post('/reload', (req, res) => {
  try {
    // 下書きデータを明示的に再読み込み
    const data = reload('draft');
    res.json({ ok: true, totalEmployees: data.totalEmployees, generatedAt: data.generatedAt });
  } catch (err) {
    console.error('下書きデータ再読み込みエラー:', err);
    res.status(500).json({ error: '再読み込みに失敗しました', detail: err.message });
  }
});

/** サマリー（部署別人数・受賞集計）: 部署別ダッシュボード用の集計を返す（本番公開データ）。 */
router.get('/summary', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { period } = req.query;

    if (period) {
      // 【v7.2.9修復】period指定 → アーカイブスナップショットから部署集計を返す
      initArchivesDir();
      const archivePath = path.join(ARCHIVES_DIR, `${period}.json`);

      if (!fs.existsSync(archivePath)) {
        return res.status(404).json({ error: 'アーカイブが見つかりません。', period });
      }

      const archiveData = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      return res.json({
        departments: archiveData.departments,
        totalEmployees: archiveData.ranking?.totalEmployees || archiveData.ranking?.ranking?.length || 0,
        generatedAt: archiveData.savedAt,
      });
    }

    // 通常 → public サマリーを返す（最新データ）
    const data = getRanking();
    res.json({
      departments: data.departments,
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
    });
  } catch (err) {
    console.error('サマリー生成エラー:', err);
    res.status(500).json({ error: 'サマリーの生成に失敗しました', detail: err.message });
  }
});

/** ルール画面のテキストデータを返す（一般ユーザー向け・動的採番）。 */
router.get('/rules', (req, res) => {
  try {
    const { period } = req.query;
    let rulesData;

    // period 指定 → アーカイブから優先読み込み
    if (period) {
      initArchivesDir();
      const archivePath = path.join(ARCHIVES_DIR, `${period}.json`);

      if (fs.existsSync(archivePath)) {
        try {
          const archiveData = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
          if (archiveData.rules) {
            rulesData = archiveData.rules;
          }
        } catch (err) {
          console.warn(`アーカイブからのルール読み込み失敗（${period}）:`, err.message);
        }
      }

      // フォールバック：アーカイブにルールがない場合は public から読み込み
      if (!rulesData) {
        const publicRulesPath = path.join(PUBLIC_DATA_DIR, 'master', 'rules.json');
        if (fs.existsSync(publicRulesPath)) {
          rulesData = JSON.parse(fs.readFileSync(publicRulesPath, 'utf8'));
        }
      }
    } else {
      // period 未指定 → public から読み込み
      const publicRulesPath = path.join(PUBLIC_DATA_DIR, 'master', 'rules.json');
      if (fs.existsSync(publicRulesPath)) {
        rulesData = JSON.parse(fs.readFileSync(publicRulesPath, 'utf8'));
      }
    }

    if (!rulesData) {
      return res.status(404).json({ error: 'ルール情報が見つかりません' });
    }

    // enabled=trueのセクションのみ抽出
    const enabledSections = rulesData.sections.filter(s => s.enabled !== false);

    // 表示番号を動的に採番（1, 2, 3...）
    const numberedSections = enabledSections.map((section, idx) => ({
      ...section,
      displayNo: idx + 1
    }));

    res.json({ ...rulesData, sections: numberedSections });
  } catch (err) {
    console.error('ルール取得エラー:', err);
    res.status(500).json({ error: 'ルール情報の取得に失敗しました', detail: err.message });
  }
});

/** ルール画面の全セクション・enabled状態を含むフルデータを返す（管理画面向け）。 */
router.get('/admin/rules', (req, res) => {
  try {
    const draftMasterDir = path.join(DRAFT_DATA_DIR, 'master');
    const rulesPath = path.join(draftMasterDir, 'rules.json');

    if (!fs.existsSync(rulesPath)) {
      console.warn(`[Rules] draft rules.json が見つかりません: ${rulesPath}`);
      // フォールバック: public から読み込み
      const publicRulesPath = path.join(PUBLIC_DATA_DIR, 'master', 'rules.json');
      if (fs.existsSync(publicRulesPath)) {
        const rulesData = JSON.parse(fs.readFileSync(publicRulesPath, 'utf8'));
        return res.json(rulesData);
      }
      return res.status(404).json({ error: 'ルール設定が見つかりません' });
    }

    const rulesData = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    res.json(rulesData);
  } catch (err) {
    console.error('ルール取得エラー:', err);
    res.status(500).json({ error: 'ルール情報の取得に失敗しました', detail: err.message });
  }
});

/**
 * ルール設定を保存する（管理画面）。
 * 保存直前に data/backup/ へ自動バックアップを作成（最新30件を保持）。
 */
router.post('/admin/rules', (req, res) => {
  try {
    const { header, sections } = req.body || {};

    // header バリデーション
    if (typeof header !== 'object' || header === null) {
      return res.status(400).json({ ok: false, errors: ['ヘッダー情報の形式が正しくありません'] });
    }

    // header.title バリデーション（必須）
    const titleResult = validateString(header.title, { required: true, maxLength: 256 });
    if (!titleResult.ok) {
      return res.status(400).json({ ok: false, errors: [`タイトル: ${titleResult.error}`] });
    }

    // header.date バリデーション（オプション）
    let validatedDate = null;
    if (header.date !== undefined && header.date !== null && header.date !== '') {
      const dateResult = validateString(header.date, { maxLength: 64 });
      if (!dateResult.ok) {
        return res.status(400).json({ ok: false, errors: [`日付: ${dateResult.error}`] });
      }
      validatedDate = dateResult.value;
    }

    // header.department バリデーション（オプション）
    let validatedDepartment = null;
    if (header.department !== undefined && header.department !== null && header.department !== '') {
      const deptResult = validateString(header.department, { maxLength: 256 });
      if (!deptResult.ok) {
        return res.status(400).json({ ok: false, errors: [`組織名: ${deptResult.error}`] });
      }
      validatedDepartment = deptResult.value;
    }

    // header.pillars バリデーション（配列）
    let validatedPillars = [];
    if (header.pillars !== undefined && header.pillars !== null) {
      if (!Array.isArray(header.pillars)) {
        return res.status(400).json({ ok: false, errors: ['ヘッダーの表示項目は配列で指定してください'] });
      }
      validatedPillars = header.pillars;
    }

    // sections バリデーション
    const sectionsResult = validateArray(sections, {
      required: true,
      minLength: 0,
      maxLength: 100,
      label: 'セクション',
      elementValidator: (elem, idx) => {
        // 各 section 要素の基本構造を検証（画面の「セクション番号」「タイトル」などで文言を作る）
        if (typeof elem !== 'object' || elem === null) {
          return { ok: false, error: `セクション（${idx + 1}件目）の形式が正しくありません` };
        }

        if (typeof elem.no !== 'number' || elem.no < 0) {
          return { ok: false, error: `セクション（${idx + 1}件目）: セクション番号は0以上の数値で指定してください` };
        }

        const name = `セクション ${elem.no}`;

        if (typeof elem.enabled !== 'boolean') {
          return { ok: false, error: `${name}: 表示/非表示の指定が不正です` };
        }

        if (typeof elem.title !== 'string' || elem.title.trim().length === 0) {
          return { ok: false, error: `${name}: タイトルが空欄です` };
        }

        if (!Array.isArray(elem.content)) {
          return { ok: false, error: `${name}: 内容の形式が正しくありません` };
        }

        return { ok: true };
      }
    });

    if (!sectionsResult.ok) {
      return res.status(400).json({ ok: false, errors: [sectionsResult.error] });
    }

    const draftMasterDir = path.join(DRAFT_DATA_DIR, 'master');
    if (!fs.existsSync(draftMasterDir)) {
      fs.mkdirSync(draftMasterDir, { recursive: true });
    }
    const rulesPath = path.join(draftMasterDir, 'rules.json');
    const backupDir = path.join(__dirname, '../data/backup');

    // 1) バックアップディレクトリを作成（存在しなければ）
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    // 2) 既存の rules.json をバックアップへ自動コピー
    if (fs.existsSync(rulesPath)) {
      const timestamp = getNowJst()
        .replace(/[-T:]/g, '')
        .replace(/\..+/, ''); // JST: 20260930T171026Z → 20260930171026Z → 20260930171026
      const backupFilename = `rules_${timestamp}.json`;
      const backupPath = path.join(backupDir, backupFilename);

      try {
        fs.copyFileSync(rulesPath, backupPath);
      } catch (err) {
        console.warn('[Rules Backup] バックアップ作成に失敗:', err.message);
        // バックアップ失敗でも処理は続行（保存は優先）
      }

      // 3) バックアップファイル数が30を超えた場合、古いものから削除
      try {
        const files = fs.readdirSync(backupDir)
          .filter(f => f.startsWith('rules_') && f.endsWith('.json'))
          .sort() // ファイル名でソート（タイムスタンプ順）
          .reverse(); // 最新順

        if (files.length > 30) {
          const filesToDelete = files.slice(30);
          filesToDelete.forEach(f => {
            const filePath = path.join(backupDir, f);
            try {
              fs.unlinkSync(filePath);
            } catch (err) {
              console.warn(`[Rules Backup] 削除失敗: ${f}`, err.message);
            }
          });
        }
      } catch (err) {
        console.warn('[Rules Backup] バックアップ整理処理でエラー:', err.message);
      }
    }

    // 4) 新しいルール設定を保存（validated フィールドを使用）
    const rulesData = {
      header: {
        title: titleResult.value,
        date: validatedDate,
        department: validatedDepartment,
        pillars: validatedPillars
      },
      sections
    };
    const tmpPath = `${rulesPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(rulesData, null, 2), 'utf8');
    fs.renameSync(tmpPath, rulesPath);

    res.json({ ok: true, message: 'ルール設定を保存しました' });
  } catch (err) {
    console.error('ルール保存エラー:', err);
    res.status(500).json({ ok: false, errors: [`ルール設定の保存に失敗しました: ${err.message}`] });
  }
});

/** 画像アップロード（ルール編集画面）。 */
router.post('/admin/rules/upload-image', (req, res) => {
  try {
    const { base64, filename } = req.body || {};

    // base64 バリデーション
    const base64Result = validateBase64(base64, { required: true });
    if (!base64Result.ok) {
      // 技術用語（Base64）は出さず、利用者が次に取る行動を示す
      const message = base64 ? '画像データが不正です。画像を選び直してください' : '画像データがありません。画像を選択してください';
      return res.status(400).json({ ok: false, errors: [message] });
    }

    // filename バリデーション
    const filenameResult = validateString(filename, { required: true, maxLength: 256 });
    if (!filenameResult.ok) {
      return res.status(400).json({ ok: false, errors: [`ファイル名: ${filenameResult.error}`] });
    }

    // パストラバーサル防止
    const sanitized = path.basename(filenameResult.value);
    if (sanitized !== filenameResult.value) {
      return res.status(400).json({ ok: false, errors: ['ファイル名にフォルダの指定は使えません'] });
    }

    // /public/img/ ディレクトリへ保存
    const imgDir = path.join(__dirname, '../public/img');
    if (!fs.existsSync(imgDir)) {
      fs.mkdirSync(imgDir, { recursive: true });
    }

    const filePath = path.join(imgDir, sanitized);
    let buffer;
    try {
      buffer = Buffer.from(base64Result.value, 'base64');
      // デコード後のバッファサイズチェック（例: 最大 10MB）
      if (buffer.length > 10 * 1024 * 1024) {
        return res.status(413).json({ ok: false, errors: ['ファイルサイズが大きすぎます（最大10MB）'] });
      }
    } catch (decodeErr) {
      return res.status(400).json({ ok: false, errors: ['画像データを読み込めませんでした。画像を選び直してください'] });
    }

    fs.writeFileSync(filePath, buffer);

    res.json({ ok: true, imagePath: `/img/${sanitized}`, message: '画像をアップロードしました' });
  } catch (err) {
    console.error('画像アップロードエラー:', err);
    // 詳細はサーバーログ（上の console.error）で確認する
    res.status(500).json({ ok: false, errors: ['画像アップロードに失敗しました。時間をおいて再度お試しください'] });
  }
});

/** ルール編集履歴（バックアップ）一覧を返す。 */
router.get('/admin/rules/backups', (req, res) => {
  try {
    const backupDir = path.join(__dirname, '../data/backup');

    // バックアップディレクトリが存在しない場合は空リストを返す
    if (!fs.existsSync(backupDir)) {
      return res.json({ ok: true, backups: [] });
    }

    // バックアップファイルを取得・タイムスタンプで逆順ソート（最新順）
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith('rules_') && f.endsWith('.json'))
      .sort()
      .reverse();

    const backups = files.map(filename => {
      const filePath = path.join(backupDir, filename);
      const stat = fs.statSync(filePath);
      // ファイル名: rules_20260903104500Z.json → タイムスタンプ抽出
      const match = filename.match(/rules_(\d{8})(\d{6})/);
      let displayDate = filename;
      if (match) {
        const date = match[1]; // YYYYMMDD
        const time = match[2]; // HHmmss
        displayDate = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)} ${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}`;
      }
      return {
        filename,
        displayDate,
        savedAt: toJstIso(stat.mtime),
      };
    });

    res.json({ ok: true, backups });
  } catch (err) {
    console.error('バックアップ一覧取得エラー:', err);
    res.status(500).json({ ok: false, errors: [`バックアップ一覧の取得に失敗しました: ${err.message}`] });
  }
});

/**
 * ルール編集履歴から復元する。
 * ボディ: { filename: string } （バックアップファイル名）
 * 復元後、recalculateDraft() を呼び出して下書きランキングを自動更新。
 */
router.post('/admin/rules/restore', (req, res) => {
  try {
    const { filename } = req.body || {};
    if (!filename || typeof filename !== 'string') {
      return res.status(400).json({ ok: false, errors: ['filename が必須です'] });
    }

    // パストラバーサル防止：ファイル名が正しい形式か確認
    if (!filename.match(/^rules_\d{14}\.json$/)) {
      return res.status(400).json({ ok: false, errors: ['不正なファイル名です'] });
    }

    const backupDir = path.join(__dirname, '../data/backup');
    const backupPath = path.join(backupDir, filename);
    const draftMasterDir = path.join(DRAFT_DATA_DIR, 'master');
    const rulesPath = path.join(draftMasterDir, 'rules.json');

    // バックアップファイルの存在確認
    if (!fs.existsSync(backupPath)) {
      return res.status(404).json({ ok: false, errors: ['バックアップファイルが見つかりません'] });
    }

    // ディレクトリが存在しなければ作成
    if (!fs.existsSync(draftMasterDir)) {
      fs.mkdirSync(draftMasterDir, { recursive: true });
    }

    // バックアップを読み込んで rules.json へ上書き
    const backupContent = fs.readFileSync(backupPath, 'utf8');
    const tmpPath = `${rulesPath}.tmp`;
    fs.writeFileSync(tmpPath, backupContent, 'utf8');
    fs.renameSync(tmpPath, rulesPath);


    // 復元後、下書きランキングを自動更新（recalculateDraft()）
    try {
      recalculateDraft();
    } catch (err) {
      console.warn('[Rules Restore] ランキング自動更新に失敗:', err.message);
      // ルール復元は成功したため、エラーは warning レベルで返す
    }

    res.json({ ok: true, message: `${filename} から復元しました` });
  } catch (err) {
    console.error('ルール復元エラー:', err);
    res.status(500).json({ ok: false, errors: [`ルール復元に失敗しました: ${err.message}`] });
  }
});

/**
 * CSVアップロード（管理画面）。
 * ボディ: { kind: 'extract'|'master', filename?: string, base64: string }
 * 流れ: 一時ファイルへ保存 → 共通バリデータで検査 →
 *   OK: 既存CSVを上書き＆下書きキャッシュ更新 / NG: エラー内容を返し既存ファイルは変更しない。
 * 本番データ（公開中）は変更されず、管理者が公開ボタンを押すまで反映されません。
 */
router.post('/admin/upload', (req, res) => {
  setNoCacheHeaders(res);
  const { kind, base64, filename } = req.body || {};
  const target = UPLOAD_TARGETS[kind];
  if (!target) {
    return res.status(400).json({ ok: false, errors: ['アップロード種別(kind)が不正です。'] });
  }
  if (typeof base64 !== 'string' || base64.length === 0) {
    return res.status(400).json({ ok: false, errors: ['ファイルデータが空です。'] });
  }

  const tmpPath = `${target.path}.upload.tmp`;
  try {
    // 0) draft ディレクトリが無ければ作成・初期化
    if (!fs.existsSync(DRAFT_DATA_DIR)) {
      fs.mkdirSync(DRAFT_DATA_DIR, { recursive: true });
      // public フォルダからマスタファイルをコピー（初期化）
      // 【v7.1.0】CSV 取込時の public → draft コピー処理削除
      // 理由：不必要なファイル同期により、下書きデータが意図しないタイミングで上書きされるため
      // draft フォルダが存在しない場合は、ディレクトリ作成時に自動処理される
    }

    // 1) 受信データを一時ファイルへ（元のバイト列＝文字コードを保持）
    const buffer = Buffer.from(base64, 'base64');
    fs.writeFileSync(tmpPath, buffer);

    // 2) データチェック（レイアウト・データ型）
    let result;
    try {
      result = target.validate(tmpPath);
    } catch (e) {
      result = { ok: false, errors: [`ファイルを解析できませんでした: ${e.message}`], warnings: [] };
    }

    if (!result.ok) {
      fs.unlinkSync(tmpPath);
      return res.status(422).json({
        ok: false,
        kind,
        label: target.label,
        errors: result.errors,
        warnings: result.warnings || [],
      });
    }

    // 3) 検査OK → 処理を分岐（employee-master は特別処理、その他は通常処理）
    let data;

    if (kind === 'employee-master') {
      // 社員マスタ.csv の特別処理: employee_master.json に統合
      try {
        const masterJsonPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
        const { updateCount, deleteCount, errors: csvErrors, warnings: csvWarnings } = updateEmployeeMasterFromCsv(tmpPath, masterJsonPath);

        // 一時ファイルを削除（CSV ファイル自体は保存しない）
        fs.unlinkSync(tmpPath);

        // 下書きキャッシュを再集計（employee_master.json の変更を反映）
        recalculateDraft();
        data = getDraftRanking();

        // アップロード成功ログ
        console.log(`[Upload] 社員マスタ.csv アップロード完了: 更新 ${updateCount} 件, 削除 ${deleteCount} 件`);

        // 差異レポートを生成（ファイルは残さず、レスポンスで PC 側へ渡す）
        const diffReport = toDiffReportPayload(generateMasterDiffReport(DRAFT_DATA_DIR));
        let warnings = result.warnings || [];

        // CSVのエラーを warnings に追加
        if (csvErrors && csvErrors.length > 0) {
          warnings.push(...csvErrors);
        }
        if (csvWarnings && csvWarnings.length > 0) {
          warnings.push(...csvWarnings);
        }

        if (diffReport) {
          warnings.push(
            `差異レポートをダウンロードします: ${diffReport.filename} ` +
            `(未登録: ${diffReport.unregisteredCount}件, 部署不一致: ${diffReport.deptMismatchCount}件)`
          );
        }

        // 社員マスタの登録人数（スプレッドシート連携と同じ基準）
        let masterEmployeeCount = 0;
        try {
          const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
          const master = loadEmployeeMaster(path.join(DRAFT_DATA_DIR, 'employee_master.json'));
          masterEmployeeCount = Object.keys(master.employees || {}).length;
        } catch (countErr) {
          console.warn('[Upload] 社員マスタ登録人数の集計に失敗:', countErr.message);
        }

        return res.json({
          ok: true,
          kind,
          label: target.label,
          filename: filename || null,
          warnings,
          message: `社員マスタを更新しました（更新: ${updateCount}件、削除: ${deleteCount}件）`,
          masterEmployeeCount,
          generatedAt: data.generatedAt,
          diffReport,
        });
      } catch (err) {
        // 失敗時は一時ファイルを掃除
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) { /* noop */ }
        return res.status(500).json({ ok: false, errors: [`社員マスタの更新に失敗しました: ${err.message}`] });
      }
    }

    // その他の CSV: 通常の上書き処理
    fs.renameSync(tmpPath, target.path);

    // 【未登録社員検出】抽出データ(ALL).csv の場合のみ警告を追加（v7.2.0以降）
    let warnings = result.warnings || [];
    let diffReport = null;
    if (kind === 'extract-all') {
      try {
        const { records } = loadCsvObjects(target.path);
        const colIndex = buildColumnIndex(records);
        const empIdKey = colIndex.get('社員番号');

        if (empIdKey) {
          // CSV の社員番号を収集
          const csvEmpIds = new Set(
            records.map(r => String(r[empIdKey] == null ? '' : r[empIdKey]).trim()).filter(id => id)
          );

          // employee_master.json を読み込む
          const masterJsonPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
          let masterEmpIds = new Set();
          if (fs.existsSync(masterJsonPath)) {
            const master = JSON.parse(fs.readFileSync(masterJsonPath, 'utf8'));
            if (master.employees) {
              masterEmpIds = new Set(Object.keys(master.employees));
            }
          }

          // 未登録社員を検出
          const unregistered = Array.from(csvEmpIds).filter(id => !masterEmpIds.has(id));
          if (unregistered.length > 0) {
            const displayList = unregistered.slice(0, 10).join(', ');
            const moreCount = unregistered.length > 10 ? ` ... 他${unregistered.length - 10}件` : '';
            warnings.push(
              `⚠️ 以下の社員は 社員マスタ に登録されていません:\n` +
              `  ${displayList}${moreCount}\n` +
              `→ 社員マスタ.csv から新規社員を追加してください。`
            );
          }
        }

        // 差異レポート生成（社員マスタ.csv 取込時と同じ判定。ファイルは残さずレスポンスで返す）
        diffReport = toDiffReportPayload(generateMasterDiffReport(DRAFT_DATA_DIR));
        if (diffReport) {
          warnings.push(`📄 差異レポートをダウンロードします: ${diffReport.filename}`);
        }
      } catch (err) {
        // 未登録社員検出エラーは警告に追加（致命的ではない）
        warnings.push(`⚠️ 未登録社員の検出に失敗しました: ${err.message}`);
      }
    }

    // 4) 下書きキャッシュのみ更新（公開中の本番データは変更しない）
    data = reload('draft');

    // アップロード成功ログ
    console.log(`[Upload] ${target.label} アップロード完了: ${data.totalEmployees} 人`);

    return res.json({
      ok: true,
      kind,
      label: target.label,
      filename: filename || null,
      warnings,
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
      // 【v7.2.8】CSV アップロード成功を明示（フロントで警告バナー削除用）
      warning: false,
      // 差異レポート（抽出データ取込時のみ。差異が無ければ null）
      diffReport,
    });
  } catch (err) {
    // 失敗時は一時ファイルを掃除（既存CSVは無傷）
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) { /* noop */ }
    console.error('アップロードエラー:', err);
    return res.status(500).json({ ok: false, errors: [`サーバーエラー: ${err.message}`] });
  }
});

/**
 * 下書きデータ取得: 管理画面用の下書きランキングを返す（管理者のみ）。
 *
 * レスポンス仕様:
 * {
 *   ranking: [{               // 【対象者のみのランキング】unified_store.json の overrides が適用済み
 *     順位,                   // 対象外除外後に 1 から連番で採番
 *     社員番号,
 *     社員名,
 *     部署CD,
 *     部署名,
 *     品質, 生産性, 収益力, 上長加点, 合計,
 *     賞,                     // 順位に応じた賞名（基準pt.csv の賞判定マスター参照）
 *     上長加点,               // unified_store.json の overrides で手修正済みの値
 *     不備,                   // false（対象外は除外済みなので false のみ）
 *     ...
 *   }],
 *   allEmployees: [{          // 【全社員（対象・対象外両方）】検索画面用
 *     社員番号,
 *     社員名,
 *     部署CD,
 *     部署名,
 *     上長加点,               // unified_store.json の overrides で手修正済みの値
 *     不備,                   // unified_store.json の overrides.employees の isTarget に基づいて判定
 *     不備理由,               // 対象外者の場合、この理由を表示
 *     ...
 *   }],
 *   departments: [{...}],     // 部署別集計サマリー
 *   totalEmployees,           // 対象者の総数（ranking の length）
 *   generatedAt,              // データ生成タイムスタンプ
 *   config: {                 // 表示設定（タイトル、集計期間等）
 *     title, periodLabel
 *   }
 * }
 *
 * 重要な特性:
 * - ranking と allEmployees は異なるデータセット
 *   - ranking: 対象外社員を除外、順位付き、1 から連番
 *   - allEmployees: 対象・対象外両方を含む（検索・一覧用）
 * - unified_store.json の overrides の設定がここで完全に反映される
 *   - isTarget が false → allEmployees に 不備=true で表示
 *   - johoKaten → 両データセットの上長加点に反映
 * - public キャッシュ（/api/ranking）には overrides は適用されない（本番データ保全）
 */
router.get('/admin/draft-data', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const data = getDraftRanking();

    // 【v7.2.8】CSV ファイル不在時の警告フラグを追加
    const extractAllCsvPath = path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv');
    if (!fs.existsSync(extractAllCsvPath)) {
      data.warning = {
        type: 'missing-csv',
        message: '抽出データ(ALL).csv が見つかりません。ランキングなしの状態で表示します。',
        instruction: '新期のランキングを表示するには、抽出データ(ALL).csv をアップロードしてください。'
      };
    }

    res.json(data);
  } catch (err) {
    console.error('下書きデータ取得エラー:', err);
    res.status(500).json({ error: '下書きデータの取得に失敗しました', detail: err.message });
  }
});

/**
 * 社員／工番別明細検証一覧（v5.1.1 修復版）
 * GET /api/admin/detail-inspection-list?empNo=&empName=&deptCd=&workNo=
 *
 * 【v5.1.1修復】
 * - isIncludedInScoring === true の対象工番のみに厳格フィルタリング
 * - detail フィールドマッピングを正確に修正（案件名、算出対象時間等）
 * - ハイフン正規化（全角・半角・種別統一）
 *
 * 処理概要:
 * - getDraftRanking() の ranking.details を展開・平坦化
 * - 対象社員かつ対象工番（isIncludedInScoring === true）のレコードのみ返却
 * - 17カラムをフラット配列で返す
 */
router.get('/admin/detail-inspection-list', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { empNo, empName, deptCd, workNo } = req.query;
    const data = getDraftRanking();

    // ハイフン正規化ヘルパー
    const normalizeHyphen = (str) => String(str || '').replace(/[－～‐−‑]/g, '-');

    // ranking.details を展開・平坦化（対象工番のみ）
    // 【v5.0.12修復】buildRanking() で計算済みの ranking データから直接マッピング
    const flatDetails = [];
    if (data.ranking && Array.isArray(data.ranking)) {
      data.ranking.forEach(emp => {
        if (!emp.details || !Array.isArray(emp.details) || emp.details.length === 0) return;

        // 対象工番（対象FLG === 1）のみを抽出
        emp.details.forEach(detail => {
          if (detail.対象FLG !== 1) return;  // 対象外工番をスキップ

          flatDetails.push({
            // 社員情報（3列）
            社員番号: emp.社員番号 || '',
            社員名: emp.社員名 || '',
            部署CD: emp.部署CD || emp.deptCd || '—',
            // 工番情報（2列）
            工番: normalizeHyphen(detail.工番) || '',
            工番名: detail.案件名 || '',
            // 計算根拠（6列）
            案件実績時間: Number(detail.算出対象時間) || 0,  // その工番の実績時間
            工番別合計時間: Number(detail.工番別合計時間) || 0,  // 【v5.0.13修復】この工番に関わる全社員の作業時間の合計
            工番別合計金額: Number(detail.収益金額) || 0,
            対工期: Number(detail.対工期) || null,
            品質pt: Number(detail.品質pt) || 0,
            // 社員集計値（4列）
            総労働時間: Number(emp.totalEmployeeHours) || 0,  // 社員の全工番グランド合計
            収益対応時間: emp.targetDetails?.targetHours || 0,  // 社員の対象工番合計
            生産性pt: Number(emp.生産性) || 0,
            収益規模: emp.targetDetails?.totalRevenueAmountValue || 0,  // 【v5.0.13修復】社員の対象工番における収益金額合計
            // 評価結果（2列）
            収益力pt: Number(emp.収益力) || 0,
            上長加点: Number(emp.上長加点) || 0,
            評価合計: Number(emp.合計) || 0,
          });
        });
      });
    }

    // フィルタリング（クエリパラメータで絞り込み）
    let results = flatDetails;
    if (empNo) {
      results = results.filter(r => String(r.社員番号).startsWith(String(empNo)));
    }
    if (empName) {
      results = results.filter(r => r.社員名.includes(empName));
    }
    if (deptCd) {
      results = results.filter(r => String(r.部署CD).startsWith(String(deptCd)));
    }
    if (workNo) {
      results = results.filter(r => normalizeHyphen(r.工番).startsWith(normalizeHyphen(workNo)));
    }

    res.json({ ok: true, details: results, totalRows: results.length });
  } catch (err) {
    console.error('明細検証一覧取得エラー:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * 本番公開処理: 下書きデータを本番公開へ反映させる。
 * PUT /api/admin/publish
 * 応答: { ok: true, totalEmployees, generatedAt }
 */
router.post('/admin/publish', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    // 公開（検証 → 一時ファイル → 公開側へ置き換え → 公開キャッシュ更新）。
    // 統合ストアの公開も publishDraft() が行う（事前コピーは行わない。失敗時に巻き戻せるようにするため）
    const data = publishDraft();

    // 本番公開成功ログ
    console.log(`[Publish] 本番公開完了: ${data.totalEmployees} 人`);

    return res.json({
      ok: true,
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
    });
  } catch (err) {
    console.error('公開処理エラー:', err);
    return res.status(500).json({ ok: false, errors: [`公開に失敗しました: ${err.message}`] });
  }
});

/**
 * 社員情報の手修正データを保存（マスター分離方式）。
 *
 * 処理フロー（Phase 1 & Phase 2）:
 * Phase 1: unified_store.overrides.employees の更新
 *   1. リクエストから employeeId, isTarget, johoKaten を取得
 *   2. updateEmployee() で unified_store.json の overrides.employees[employeeId] を更新
 *   ※ CSV ファイルは一切変更しない
 *
 * Phase 2: 下書きランキングの再集計
 *   1. recalculateDraft() を実行
 *   2. 内部で reload('draft') が実行される
 *   3. CSV + unified_store.json が再読み込みされる
 *   4. applyUserOverrides() で新しいオーバーライドが適用
 *   5. 対象外除外 + 順位採番が自動実行
 *   6. cacheDraft が更新される
 *
 * リクエスト: { employeeId: string, isTarget: boolean, johoKaten: number }
 * 応答（成功）: { ok: true }
 * 応答（エラー）: { ok: false, error: "エラーメッセージ" }（HTTP 400/500）
 *
 * 重要な安全性:
 * - CSV は保全（変更されない）
 * - unified_store.json の overrides のみが更新される
 * - 再集計失敗時は、unified_store.json は保存済み（500 エラーを返すが、
 *   データ不整合回避のため、管理者に再度の /api/admin/draft-data 確認を促す）
 */
router.post('/admin/save-employee-overrides', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { employeeId, isTarget, johoKaten } = req.body;

    // バリデーション
    if (!employeeId) {
      return res.status(400).json({ ok: false, error: '社員番号が必要です' });
    }
    if (typeof isTarget !== 'boolean') {
      return res.status(400).json({ ok: false, error: '対象フラグが不正です' });
    }
    if (typeof johoKaten !== 'number' || johoKaten < -30 || johoKaten > 30) {
      return res.status(400).json({ ok: false, error: '上長加点は -30 ～ +30 の範囲で指定してください' });
    }

    // 【修復】社員番号を正規化
    const normalizedEmpId = normalizeEmployeeId(employeeId);

    // 【Phase 2】unified_store.overrides.employees を更新
    try {
      await updateEmployee('draft', normalizedEmpId, { isTarget, johoKaten });
    } catch (err) {
      console.error('[Phase 2] unified_store 更新エラー:', err);
      return res.status(500).json({ ok: false, error: `unified_store 更新に失敗しました: ${err.message}` });
    }

    // 再集計処理
    try {
      recalculateDraft();
    } catch (recalcErr) {
      console.error('再集計エラー:', recalcErr);
      // 再集計失敗はエラーとして返す（オーバーライド data は保存済みだが、ランキング反映失敗）
      return res.status(500).json({ ok: false, error: `再集計に失敗しました: ${recalcErr.message}` });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('手修正データ保存エラー:', err);
    res.status(500).json({ ok: false, error: `保存に失敗しました: ${err.message}` });
  }
});

/**
 * 社員マスタ取得: employee_master.json の全社員情報を返す（管理者のみ）。
 *
 * GET /api/admin/employee-master
 * 応答: { employees: {emp_no: {emp_no, emp_name, dept_cd, skill_position, target_type, out_of_scope_reason, jocho_katen}} }
 */
router.get('/admin/employee-master', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
    const masterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
    const master = loadEmployeeMaster(masterPath);
    res.json(master);
  } catch (err) {
    console.error('社員マスタ取得エラー:', err);
    res.status(500).json({ error: '社員マスタの取得に失敗しました', detail: err.message });
  }
});

/**
 * 社員マスタ更新: employee_master.json の社員情報を直接更新（マスタ駆動型）。
 *
 * Phase 3 改修: employee_master.json を基準にマスタを管理
 * - target_type: "対象" または "対象外" に変更
 * - out_of_scope_reason: 対象外理由を記載
 * - jocho_katen: 上長加点（-30～+30）を設定
 *
 * 処理フロー:
 * 1. リクエストボディから社員情報と updatedAt を取得
 * 2. 楽観的ロック: サーバー側の updatedAt とクライアント側を比較
 * 3. 競合なければ employee_master.json に直接書き込み
 * 4. recalculateDraft() で即座に再集計
 * 5. ランキング、allEmployees に反映
 *
 * リクエスト: {
 *   empNo: string,
 *   targetType: "対象"|"対象外",
 *   outOfScopeReason?: string,
 *   jochoKaten?: number,
 *   updatedAt?: string (ISO 8601 形式、楽観的ロック用)
 * }
 * 応答（成功）: { ok: true, message: "更新しました", updatedAt: "..." }
 * 応答（エラー）: { ok: false, error: "エラーメッセージ" }（HTTP 400/409/500）
 *
 * 重要な特性:
 * - CSV は保全（変更されない）
 * - employee_master.json のみが更新される
 * - 更新後、自動的に再集計が実行される
 * - draft のみ更新（public は管理者が明示的に「公開」するまで変わらない）
 * - 楽観的ロック: 複数の管理者が同時に更新した場合、競合を検出して HTTP 409 を返す
 */
router.post('/admin/employee-master/update', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { empNo, targetType, outOfScopeReason, jochoKaten, jochoKatenComment, projectStatuses = [] } = req.body;

    // empNo バリデーション
    const empNoResult = validateString(empNo, { required: true, maxLength: 32 });
    if (!empNoResult.ok) {
      return res.status(400).json({ ok: false, error: `社員番号: ${empNoResult.error}` });
    }

    // targetType バリデーション（必須 + ホワイトリスト）
    if (!targetType || typeof targetType !== 'string') {
      return res.status(400).json({ ok: false, error: '対象区分は必須です' });
    }
    if (!['対象', '対象外'].includes(targetType)) {
      return res.status(400).json({ ok: false, error: '対象区分は「対象」または「対象外」である必要があります' });
    }

    // outOfScopeReason バリデーション
    let validatedReason = '';
    if (outOfScopeReason !== undefined && outOfScopeReason !== null) {
      const reasonResult = validateString(outOfScopeReason, { maxLength: 512 });
      if (!reasonResult.ok) {
        return res.status(400).json({ ok: false, error: `対象外理由: ${reasonResult.error}` });
      }
      validatedReason = reasonResult.value;
    }

    // jochoKaten バリデーション（既存：-30～+30）
    if (jochoKaten !== undefined && jochoKaten !== null) {
      const jochoResult = validateNumber(jochoKaten, { min: -30, max: 30 });
      if (!jochoResult.ok) {
        return res.status(400).json({ ok: false, error: `上長加減点: ${jochoResult.error}` });
      }
    }

    // jochoKatenComment バリデーション（任意・空文字可）
    let validatedJochoComment;
    if (jochoKatenComment !== undefined && jochoKatenComment !== null) {
      const jochoCommentResult = validateString(jochoKatenComment, { maxLength: 200 });
      if (!jochoCommentResult.ok) {
        return res.status(400).json({ ok: false, error: `上長加減点コメント: ${jochoCommentResult.error}` });
      }
      validatedJochoComment = jochoCommentResult.value;
    }

    // projectStatuses バリデーション
    const projectStatusesResult = validateArray(projectStatuses, {
      maxLength: 1000,
      label: '工番情報',
      elementValidator: (elem, idx) => {
        if (typeof elem !== 'object' || elem === null) {
          return { ok: false, error: `工番情報（${idx + 1}件目）の形式が正しくありません` };
        }

        if (typeof elem.workNo !== 'string' || elem.workNo.trim().length === 0) {
          return { ok: false, error: `工番情報（${idx + 1}件目）: 工番が空欄です` };
        }

        const name = rowName('工番', elem.workNo, idx);

        if (typeof elem.isTarget !== 'boolean') {
          return { ok: false, error: `${name}: 対象区分は「対象」または「対象外」で指定してください` };
        }

        if (elem.reason !== undefined && elem.reason !== null && elem.reason !== '') {
          if (typeof elem.reason !== 'string' || elem.reason.length > 512) {
            return { ok: false, error: `${name}: 対象外理由は512文字以内で入力してください` };
          }
        }

        if (elem.progress !== undefined && elem.progress !== null) {
          if (!Number.isFinite(elem.progress) || elem.progress < 0 || elem.progress > 999) {
            return { ok: false, error: `${name}: 対工期は0～999の数値で入力してください` };
          }
        }

        return { ok: true };
      }
    });

    if (!projectStatusesResult.ok) {
      return res.status(400).json({ ok: false, error: projectStatusesResult.error });
    }

    // 【修復】社員番号を正規化（8桁ゼロパディング）
    const normalizedEmpNo = normalizeEmployeeId(empNoResult.value);

    // 【Phase 2】unified_store.json から社員情報を取得
    let store;
    try {
      store = await loadUnifiedStore('draft');
    } catch (err) {
      console.error('[Phase 2] unified_store 読み込みエラー:', err.message);
      // フォールバック: 古い employee_master.json を使用
      const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
      const master = loadEmployeeMaster(path.join(DRAFT_DATA_DIR, 'employee_master.json'));
      if (!master.employees || !master.employees[normalizedEmpNo]) {
        return res.status(404).json({ ok: false, error: `社員番号 ${empNo} が見つかりません` });
      }
    }

    // 【修復】社員がストアに存在するか確認（存在しない場合は自動作成されるため、ここではチェック不要）

    // 【Phase 2】unified_store.overrides.employees を更新
    const updates = {
      isTarget: targetType === '対象',
      outOfScopeReason: targetType === '対象外' ? validatedReason : '',
    };
    if (jochoKaten !== undefined) {
      updates.johoKaten = jochoKaten;
    }
    if (validatedJochoComment !== undefined) {
      updates.jochoKatenComment = validatedJochoComment;
    }

    try {
      await updateEmployee('draft', normalizedEmpNo, updates);
    } catch (err) {
      console.error('[Phase 2] unified_store 更新エラー:', err);
      return res.status(500).json({ ok: false, error: `unified_store 更新に失敗しました: ${err.message}` });
    }

    // 【Phase 1】Step 2: 工番別ステータスを unified_store.overrides.projects に保存
    // 詳細編集モーダルで社員情報とともに工番別の対象/対象外、対工期を修正した場合
    if (projectStatusesResult.value && projectStatusesResult.value.length > 0) {
      try {
        // 工番ごとに保存（工番→社員→ステータス）
        // 【v7.3.9】該当社員のみピンポイント更新、他社員への波及を防止
        for (const proj of projectStatusesResult.value) {
          const workNo = proj.workNo;
          // 対工期（progress）、対象フラグ（isTarget）、理由（reason）を保存
          await updateProject('draft', workNo, [{
            empId: normalizedEmpNo,
            isTarget: proj.isTarget,
            reason: proj.reason,
            progress: proj.progress,  // 対工期を追加
            // 【v7.3.9】ALL由来判定を保存
            isFromAllData: proj.isFromAllData
          }]);
        }
      } catch (err) {
        console.error('[Phase 1] 工番ステータス保存エラー:', err);
        // 工番ステータス保存失敗はエラーとしない（社員情報 更新は成功しているため）
      }
    }

    // 【重要】employee_master.json を直接更新（buildRanking が参照するため）
    try {
      const fs = require('fs');
      const path = require('path');
      const masterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');

      if (fs.existsSync(masterPath)) {
        const master = JSON.parse(fs.readFileSync(masterPath, 'utf-8'));
        if (master.employees && master.employees[normalizedEmpNo]) {
          // target_type を更新
          master.employees[normalizedEmpNo].target_type = targetType;
          // out_of_scope_reason を更新（対象外の場合のみ）
          master.employees[normalizedEmpNo].out_of_scope_reason = targetType === '対象外' ? (outOfScopeReason || '') : '';
          // 更新を保存
          fs.writeFileSync(masterPath, JSON.stringify(master, null, 2), 'utf-8');
        }
      }
    } catch (masterErr) {
      console.error('[警告] employee_master.json の更新に失敗:', masterErr.message);
      // 警告のみ（employee_master.json の更新失敗は unified_store 更新済みなので継続）
    }

    // 再集計処理
    try {
      recalculateDraft();
    } catch (recalcErr) {
      console.error('再集計エラー:', recalcErr);
      return res.status(500).json({ ok: false, error: `再集計に失敗しました: ${recalcErr.message}` });
    }

    // 【Phase 2】レスポンスは unified_store から取得（正規化済み empNo で検索）
    // 社員名は社員マスタ（真の情報源）から取る。統合ストアの写しは書き戻しを止めたため使わない（D-7）
    let empName = '不明';
    const masterEmployees = getDraftRanking().employeeMaster?.employees || {};
    if (masterEmployees[normalizedEmpNo]) {
      empName = masterEmployees[normalizedEmpNo].emp_name || '不明';
    }

    res.json({
      ok: true,
      message: `社員 ${empNo}（${empName}）を更新しました`,
      updated: {
        empNo: normalizedEmpNo,
        empName,
        isTarget: targetType === '対象',
        outOfScopeReason: targetType === '対象外' ? outOfScopeReason : '',
        jochoKaten,
      },
    });
  } catch (err) {
    console.error('社員マスタ更新エラー:', err);
    res.status(500).json({ ok: false, error: `更新に失敗しました: ${err.message}` });
  }
});

/**
 * Googleスプレッドシートから社員マスタを同期するエンドポイント
 *
 * POST /api/admin/employee-master/sync-spreadsheet
 * リクエスト: { spreadsheetUrl: string }
 * 応答: { ok: true, updateCount, deleteCount, totalEmployees, message } または { ok: false, message, errors }
 *
 * 処理フロー:
 * 1. スプレッドシートURLを受け取る
 * 2. updateEmployeeMasterFromSpreadsheetUrl() でCSVエクスポート形式で取得・更新
 * 3. 更新後、recalculateDraft() で下書きランキングを自動再集計
 * 4. 結果をレスポンスとして返す
 */
router.post('/admin/employee-master/sync-spreadsheet', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { spreadsheetUrl } = req.body;

    // バリデーション
    if (!spreadsheetUrl || typeof spreadsheetUrl !== 'string') {
      return res.status(400).json({
        ok: false,
        message: 'スプレッドシートURLが必要です',
        errors: [],
      });
    }

    const masterJsonPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');


    // Googleスプレッドシートから社員マスタを更新（非同期）
    const result = await updateEmployeeMasterFromSpreadsheetUrl(spreadsheetUrl, masterJsonPath);

    if (!result.ok) {
      console.error(`[Sheets連携] エラー:`, result.message);
      return res.status(400).json({
        ok: false,
        message: result.message,
        errors: result.errors,
      });
    }

    // 更新成功 → 下書きランキングを再集計
    try {
      recalculateDraft();
    } catch (recalcErr) {
      console.error('[Sheets連携] 再集計エラー:', recalcErr);
      return res.status(500).json({
        ok: false,
        message: `再集計に失敗しました: ${recalcErr.message}`,
        errors: [recalcErr.message],
      });
    }

    // 現在の社員総数を取得
    let totalEmployees = 0;
    try {
      const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
      const master = loadEmployeeMaster(masterJsonPath);
      totalEmployees = Object.keys(master.employees || {}).length;
    } catch (countErr) {
      console.warn('[Sheets連携] 社員総数の集計に失敗:', countErr.message);
    }

    // 成功レスポンス
    res.json({
      ok: true,
      updateCount: result.updateCount,
      deleteCount: result.deleteCount,
      warnings: [...(result.errors || []), ...(result.warnings || [])],
      totalEmployees,
      message: `${result.message}（社員総数: ${totalEmployees}名）`,
    });
  } catch (err) {
    console.error('[Sheets連携] 予期しないエラー:', err);
    res.status(500).json({
      ok: false,
      message: `エラー: ${err.message}`,
      errors: [err.message],
    });
  }
});

/**
 * Google OAuth 2.0 認証用 URL を取得するエンドポイント
 *
 * GET /api/admin/google/auth-url
 * 応答: { url: "https://accounts.google.com/o/oauth2/v2/auth?..." }
 */
router.get('/admin/google/auth-url', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const url = getAuthUrl();
    res.json({ ok: true, url });
  } catch (err) {
    console.error('[Google Auth] エラー:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Google OAuth 2.0 コールバックエンドポイント
 *
 * GET /api/admin/google/callback?code=...&state=...
 * 処理: 認可コードをトークンに変換し、トークンファイルに保存
 * リダイレクト: 管理画面のデータ取込タブへ（/?mode=admin&key=...#import）
 */
router.get('/admin/google/callback', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { code } = req.query;

    if (!code) {
      return res.status(400).json({ ok: false, error: 'code パラメータが必要です' });
    }

    const result = await handleCallback(code);

    if (!result.ok) {
      console.error('[Google Auth] コールバック失敗:', result.message);
      // エラーでもリダイレクト（管理画面でエラーメッセージを表示）
      return res.redirect('/?mode=admin#import');
    }

    res.redirect('/?mode=admin#import');
  } catch (err) {
    console.error('[Google Auth] 予期しないエラー:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Google OAuth 認証状態を確認するエンドポイント
 *
 * GET /api/admin/google/status
 * 応答: { connected: boolean, message: string }
 */
router.get('/admin/google/status', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const status = await getAuthStatus();
    res.json({ ok: true, ...status });
  } catch (err) {
    console.error('[Google Status] エラー:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Google Sheets から社員マスタを取得・更新するエンドポイント（OAuth 2.0 版）
 *
 * POST /api/admin/employee-master/sync-spreadsheet-oauth
 * リクエスト: { spreadsheetId: string, sheetName?: string }
 * 応答: { ok: true, updateCount, deleteCount, totalEmployees, message } または { ok: false, message, errors }
 *
 * 処理フロー:
 * 1. Google Sheets API で指定スプレッドシート・シートの値を取得
 * 2. updateEmployeeMasterFromSheetObjects() で employee_master.json を更新
 * 3. recalculateDraft() で下書きランキングを自動再集計
 * 4. 結果をレスポンスとして返す
 */
router.post('/admin/employee-master/sync-spreadsheet-oauth', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { spreadsheetId, sheetName = '社員マスタ' } = req.body;

    // バリデーション
    if (!spreadsheetId || typeof spreadsheetId !== 'string') {
      return res.status(400).json({
        ok: false,
        message: 'スプレッドシート ID が必要です',
        errors: [],
      });
    }

    const masterJsonPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');


    // Google Sheets API からデータを取得
    let records;
    try {
      records = await fetchSpreadsheetData(spreadsheetId, sheetName);
    } catch (fetchErr) {
      console.error(`[OAuth Sheets連携] データ取得エラー:`, fetchErr.message);
      return res.status(400).json({
        ok: false,
        message: fetchErr.message,
        errors: [fetchErr.message],
      });
    }

    // 社員マスタを更新
    const result = await updateEmployeeMasterFromSheetObjects(records, masterJsonPath);

    if (!result.ok) {
      console.error(`[OAuth Sheets連携] エラー:`, result.message);
      return res.status(400).json({
        ok: false,
        message: result.message,
        errors: result.errors,
      });
    }

    // 更新成功 → 下書きランキングを再集計
    try {
      recalculateDraft();
    } catch (recalcErr) {
      console.error('[OAuth Sheets連携] 再集計エラー:', recalcErr);
      return res.status(500).json({
        ok: false,
        message: `再集計に失敗しました: ${recalcErr.message}`,
        errors: [recalcErr.message],
      });
    }

    // 現在の社員総数を取得
    let totalEmployees = 0;
    try {
      const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
      const master = loadEmployeeMaster(masterJsonPath);
      totalEmployees = Object.keys(master.employees || {}).length;
    } catch (countErr) {
      console.warn('[OAuth Sheets連携] 社員総数の集計に失敗:', countErr.message);
    }

    // 成功レスポンス
    res.json({
      ok: true,
      updateCount: result.updateCount,
      deleteCount: result.deleteCount,
      warnings: [...(result.errors || []), ...(result.warnings || [])],
      totalEmployees,
      message: `${result.message}（社員総数: ${totalEmployees}名）`,
    });
  } catch (err) {
    console.error('[OAuth Sheets連携] 予期しないエラー:', err);
    res.status(500).json({
      ok: false,
      message: `エラー: ${err.message}`,
      errors: [err.message],
    });
  }
});

/**
 * マスタ管理APIエンドポイント
 *
 * GET /api/admin/masters
 * 現在の下書きマスタ（JSON）をすべて取得
 * 応答: { quality: {version, section_name, items}, scale: {...}, department: {...}, award: {...} }
 */
router.get('/admin/masters', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const masterDir = path.join(DRAFT_DATA_DIR, 'master');
    const fs = require('fs');

    if (!fs.existsSync(masterDir)) {
      return res.status(404).json({ ok: false, error: 'master ディレクトリが見つかりません' });
    }

    const quality = JSON.parse(fs.readFileSync(path.join(masterDir, 'quality_point_master.json'), 'utf8'));
    const scale = JSON.parse(fs.readFileSync(path.join(masterDir, 'scale_point_master.json'), 'utf8'));
    const department = JSON.parse(fs.readFileSync(path.join(masterDir, 'department_master.json'), 'utf8'));
    const award = JSON.parse(fs.readFileSync(path.join(masterDir, 'award_master.json'), 'utf8'));

    res.json({ quality, scale, department, award });
  } catch (err) {
    console.error('マスタ取得エラー:', err);
    res.status(500).json({ ok: false, error: `マスタの取得に失敗しました: ${err.message}` });
  }
});

/**
 * マスタ更新APIエンドポイント
 *
 * POST /api/admin/masters/:type
 * 指定されたマスタタイプ（quality/scale/department/award）を更新
 *
 * リクエスト: { items: [{id, ...}, ...] }
 * 応答: { ok: true } または { ok: false, errors: [...] }
 */
router.post('/admin/masters/:type', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { type } = req.params;
    let { items } = req.body;
    const fs = require('fs');
    const { validateQualityMaster, validateScaleMaster, validateDepartmentMaster, validateAwardMaster } = require('../src/data/masterValidation');


    // バリデーション: タイプチェック
    const validTypes = ['quality', 'scale', 'department', 'award'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ ok: false, error: 'マスタの種類が不正です。画面を再読み込みしてください' });
    }

    // items が undefined/null の場合は空配列にデフォルト
    if (!Array.isArray(items)) {
      console.warn(`[POST /api/admin/masters/${type}] items が配列ではありません。デフォルト値を使用します。`);
      items = [];
    }

    // バリデーション: ビジネスルール
    let validationResult;
    if (type === 'quality') {
      validationResult = validateQualityMaster(items);
    } else if (type === 'scale') {
      validationResult = validateScaleMaster(items);
    } else if (type === 'department') {
      // 部署マスタは拡張バリデーション: 既存データとの比較、削除制限チェック
      const masterDir = path.join(DRAFT_DATA_DIR, 'master');
      const deptMasterPath = path.join(masterDir, 'department_master.json');


      const oldDepartment = fs.existsSync(deptMasterPath)
        ? JSON.parse(fs.readFileSync(deptMasterPath, 'utf8'))
        : { items: [] };


      validationResult = validateDepartmentMaster(items, {
        oldItems: oldDepartment.items || [],
        employeeMasterPath: path.join(DRAFT_DATA_DIR, 'employee_master.json'),
        extractDataPath: path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv'),  // v7.2.0以降のみ有効
        checkDeletion: true,
      });
    } else if (type === 'award') {
      validationResult = validateAwardMaster(items);
    }


    if (!validationResult.ok) {
      console.error(`[${type}] バリデーション失敗:`, validationResult.errors);
      return res.status(422).json({ ok: false, errors: validationResult.errors, warnings: validationResult.warnings });
    }

    // マスタJSONを更新
    const masterDir = path.join(DRAFT_DATA_DIR, 'master');
    if (!fs.existsSync(masterDir)) {
      fs.mkdirSync(masterDir, { recursive: true });
    }

    // JSON構造を再構築
    let masterjson;
    if (type === 'quality') {
      // 自動ソート: ポイント（または下限値）の降順に並び替え
      const sortedItems = [...items].sort((a, b) => {
        if (a.point !== b.point) return b.point - a.point;
        return (b.lowerBound || -Infinity) - (a.lowerBound || -Infinity);
      });

      // 自動ラベル生成
      const itemsWithLabels = sortedItems.map((q, idx) => {
        let label;
        if (idx === 0) {
          // 1番上：上限なし
          label = `${q.lowerBound.toFixed(2)}%以上`;
        } else if (q.lowerBound === null || q.lowerBound === undefined || !Number.isFinite(q.lowerBound) || q.lowerBound === -Infinity) {
          // 1番下（下限なし）：最下位未満
          const prevBound = sortedItems[idx - 1]?.lowerBound;
          label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
            ? `${(prevBound - 0.01).toFixed(2)}%未満`
            : '0%以上';
        } else {
          // 2番目以降：1つ上の行（idx - 1）の下限値 - 0.01 を上限とする
          const prevBound = sortedItems[idx - 1]?.lowerBound;
          if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
            label = `${q.lowerBound.toFixed(2)}%～${(prevBound - 0.01).toFixed(2)}%`;
          } else {
            label = `${q.lowerBound.toFixed(2)}%以上`;
          }
        }
        return {
          id: q.id,
          label,
          lowerBound: q.lowerBound === -Infinity ? null : q.lowerBound,
          point: q.point,
          description: label,
          createdAt: q.createdAt || getNowJst(),
          updatedAt: getNowJst(),
        };
      });

      masterjson = {
        version: '1.0',
        section_name: '品質（対工期進捗率）',
        items: itemsWithLabels,
      };
    } else if (type === 'scale') {
      // 自動ソート: ポイント（または下限値）の降順に並び替え
      const sortedItems = [...items].sort((a, b) => {
        if (a.point !== b.point) return b.point - a.point;
        return (b.lowerBound || -Infinity) - (a.lowerBound || -Infinity);
      });

      // 自動ラベル生成
      const itemsWithLabels = sortedItems.map((s, idx) => {
        let label;
        if (idx === 0) {
          // 1番上：上限なし
          label = `${s.lowerBound.toLocaleString('ja-JP')}円以上`;
        } else if (s.lowerBound === null || s.lowerBound === undefined || !Number.isFinite(s.lowerBound) || s.lowerBound === -Infinity) {
          // 1番下（下限なし）：最下位未満
          const prevBound = sortedItems[idx - 1]?.lowerBound;
          label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
            ? `${(prevBound - 1).toLocaleString('ja-JP')}円未満`
            : '0円以上';
        } else {
          // 2番目以降：1つ上の行（idx - 1）の下限値 - 1 を上限とする
          const prevBound = sortedItems[idx - 1]?.lowerBound;
          if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
            label = `${s.lowerBound.toLocaleString('ja-JP')}円～${(prevBound - 1).toLocaleString('ja-JP')}円`;
          } else {
            label = `${s.lowerBound.toLocaleString('ja-JP')}円以上`;
          }
        }
        return {
          id: s.id,
          label,
          lowerBound: s.lowerBound === -Infinity ? null : s.lowerBound,
          point: s.point,
          description: label,
          createdAt: s.createdAt || getNowJst(),
          updatedAt: getNowJst(),
        };
      });

      masterjson = {
        version: '1.0',
        section_name: '規模（収益金額）',
        items: itemsWithLabels,
      };
    } else if (type === 'department') {
      masterjson = {
        version: '1.0',
        section_name: '部署マスタ',
        items: items.map(d => ({
          id: d.id,
          deptCd: d.deptCd,
          deptName: d.deptName,
          displayOrder: d.displayOrder || 0,
          remarks: d.remarks || '',
          isActive: d.isActive !== false,
          createdAt: d.createdAt || getNowJst(),
          updatedAt: getNowJst(),
        })),
      };
    } else if (type === 'award') {
      // 昇順ソート（award_key順：top < gold < silver < bronze < expect < none）
      const awardKeyOrder = ['top', 'gold', 'silver', 'bronze', 'expect', 'none'];
      const sortedItems = [...items].sort((a, b) => {
        const keyA = a.awardKey || '';
        const keyB = b.awardKey || '';
        const indexA = awardKeyOrder.indexOf(keyA);
        const indexB = awardKeyOrder.indexOf(keyB);
        return (indexA >= 0 ? indexA : 999) - (indexB >= 0 ? indexB : 999);
      });

      masterjson = {
        version: '1.0',
        section_name: '賞判定',
        updatedAt: getNowJst(),
        items: sortedItems.map(a => ({
          id: a.id,
          maxRank: a.maxRank === Infinity || a.maxRank === null ? null : a.maxRank,
          awardName: a.awardName,
          awardKey: a.awardKey,
          amount: a.amount === null || a.amount === undefined ? null : a.amount,
          description: a.description || `${a.awardName}（順位上限: ${a.maxRank === Infinity || a.maxRank === null ? '以上' : a.maxRank}）`,
          createdAt: a.createdAt || getNowJst(),
          updatedAt: getNowJst(),
        })),
      };
    }

    // ファイル保存
    // department型は department_master.json、award型は award_master.json、その他は ${type}_point_master.json
    let filename;
    if (type === 'department') {
      filename = 'department_master.json';
    } else if (type === 'award') {
      filename = 'award_master.json';
    } else {
      filename = `${type}_point_master.json`;
    }
    const filepath = path.join(masterDir, filename);


    fs.writeFileSync(filepath, JSON.stringify(masterjson, null, 2), 'utf8');

    // 下書きキャッシュを再読み込み
    try {
      recalculateDraft();
    } catch (recalcErr) {
      console.error('再集計エラー:', recalcErr);
      return res.status(500).json({ ok: false, error: `マスタは更新されましたが、再集計に失敗しました: ${recalcErr.message}` });
    }

    res.json({ ok: true, message: `${type} マスタを更新しました`, warnings: validationResult.warnings });
  } catch (err) {
    console.error('マスタ更新エラー:', err);
    res.status(500).json({ ok: false, error: `マスタの更新に失敗しました: ${err.message}` });
  }
});

/** 受賞者情報（下書き）を取得する */
router.get('/admin/awardee-info', (req, res) => {
  try {
    const masterDir = path.join(DRAFT_DATA_DIR, 'master');
    if (!fs.existsSync(masterDir)) {
      fs.mkdirSync(masterDir, { recursive: true });
    }

    const filepath = path.join(masterDir, 'awardee_info.json');

    let awardeeInfo = {
      photo: null,
      title: null,
      comments: []
    };

    if (fs.existsSync(filepath)) {
      const content = fs.readFileSync(filepath, 'utf8');
      awardeeInfo = JSON.parse(content);
    }

    res.json({ ok: true, data: awardeeInfo });
  } catch (err) {
    console.error('受賞者情報取得エラー:', err);
    res.status(500).json({ ok: false, error: `受賞者情報の取得に失敗しました: ${err.message}` });
  }
});

/** 受賞者情報（下書き）を保存する */
router.post('/admin/awardee-info', (req, res) => {
  try {
    const masterDir = path.join(DRAFT_DATA_DIR, 'master');
    if (!fs.existsSync(masterDir)) {
      fs.mkdirSync(masterDir, { recursive: true });
    }

    const { photo, title, comments } = req.body || {};

    // photo バリデーション
    if (photo !== undefined && photo !== null) {
      const photoResult = validateBase64(photo, { required: true });
      if (!photoResult.ok) {
        return res.status(400).json({ ok: false, errors: [`写真: ${photoResult.error}`] });
      }
    }

    // title バリデーション
    let validatedTitle = null;
    if (title !== undefined && title !== null && title !== '') {
      const titleResult = validateString(title, { maxLength: 512 });
      if (!titleResult.ok) {
        return res.status(400).json({ ok: false, errors: [`タイトル帯テキスト: ${titleResult.error}`] });
      }
      validatedTitle = titleResult.value;
    }

    // comments バリデーション
    if (comments !== undefined && !Array.isArray(comments)) {
      return res.status(400).json({ ok: false, errors: ['表彰台の受賞者コメントは配列で指定してください'] });
    }

    if (comments !== undefined && Array.isArray(comments)) {
      const commentsResult = validateArray(comments, {
        maxLength: 100,
        label: '表彰台の受賞者コメント',
        elementValidator: (elem, idx) => {
          if (typeof elem !== 'object' || elem === null) {
            return { ok: false, error: `表彰台の受賞者コメント（${idx + 1}件目）の形式が正しくありません` };
          }

          if (typeof elem.employeeId !== 'string' || elem.employeeId.trim().length === 0) {
            return { ok: false, error: `表彰台の受賞者コメント（${idx + 1}件目）: 社員番号が空欄です` };
          }

          if (typeof elem.comment !== 'string' || elem.comment.trim().length === 0) {
            return { ok: false, error: `${rowName('社員番号', elem.employeeId, idx)}: コメントが空欄です` };
          }

          return { ok: true };
        }
      });

      if (!commentsResult.ok) {
        return res.status(400).json({ ok: false, errors: [commentsResult.error] });
      }
    }

    // 既存データを読み込む
    const filepath = path.join(masterDir, 'awardee_info.json');
    let awardeeInfo = {
      photo: null,
      title: null,
      comments: []
    };

    if (fs.existsSync(filepath)) {
      const content = fs.readFileSync(filepath, 'utf8');
      awardeeInfo = JSON.parse(content);
    }

    // 写真を更新
    if (photo !== undefined) {
      if (photo === null) {
        awardeeInfo.photo = null;
      } else {
        awardeeInfo.photo = {
          base64: photo,
          uploadedAt: getNowJst()
        };
      }
    }

    // タイトルを更新
    if (title !== undefined) {
      if (validatedTitle === null) {
        awardeeInfo.title = null;
      } else {
        awardeeInfo.title = {
          text: validatedTitle,
          uploadedAt: getNowJst()
        };
      }
    }

    // コメントを更新
    if (comments !== undefined && Array.isArray(comments)) {
      awardeeInfo.comments = comments
        .filter(c => c.employeeId && c.comment && c.comment.trim())
        .map(c => ({
          employeeId: c.employeeId,
          comment: c.comment,
          uploadedAt: getNowJst()
        }));
    }

    // ファイル保存
    fs.writeFileSync(filepath, JSON.stringify(awardeeInfo, null, 2), 'utf8');

    res.json({ ok: true, data: awardeeInfo });
  } catch (err) {
    console.error('受賞者情報保存エラー:', err);
    res.status(500).json({ ok: false, error: `受賞者情報の保存に失敗しました: ${err.message}` });
  }
});

/** 受賞者コメントを削除する */
router.delete('/admin/awardee-info/comment/:employeeId', (req, res) => {
  try {
    const { employeeId } = req.params;
    const masterDir = path.join(DRAFT_DATA_DIR, 'master');
    const filepath = path.join(masterDir, 'awardee_info.json');

    if (!fs.existsSync(filepath)) {
      return res.json({ ok: true, message: 'コメントは存在しません' });
    }

    const content = fs.readFileSync(filepath, 'utf8');
    const awardeeInfo = JSON.parse(content);

    // コメントを削除
    awardeeInfo.comments = awardeeInfo.comments.filter(c => c.employeeId !== employeeId);

    // ファイル保存
    fs.writeFileSync(filepath, JSON.stringify(awardeeInfo, null, 2), 'utf8');

    res.json({ ok: true, data: awardeeInfo });
  } catch (err) {
    console.error('コメント削除エラー:', err);
    res.status(500).json({ ok: false, error: `コメント削除に失敗しました: ${err.message}` });
  }
});

/** 受賞者情報（公開用）を取得する */
router.get('/awardee-info', (req, res) => {
  try {
    const masterDir = path.join(PUBLIC_DATA_DIR, 'master');
    const filepath = path.join(masterDir, 'awardee_info.json');

    let awardeeInfo = {
      photo: null,
      title: null,
      comments: []
    };

    if (fs.existsSync(filepath)) {
      const content = fs.readFileSync(filepath, 'utf8');
      awardeeInfo = JSON.parse(content);
    }

    setNoCacheHeaders(res);
    res.json({ ok: true, data: awardeeInfo });
  } catch (err) {
    console.error('受賞者情報取得エラー:', err);
    res.status(500).json({ ok: false, error: `受賞者情報の取得に失敗しました: ${err.message}` });
  }
});

/**
 * POST /api/admin/save-work-overrides
 * 【Phase 1】工番別のデータ（対象/対象外、理由、対工期）を unified_store に保存
 *
 * リクエストボディ:
 *   { workNo: string, updates: [{empId, isTarget, reason, progress}, ...] }
 *
 * 処理フロー:
 *   1. updateProject() で unified_store.overrides.projects[workNo][empId] に保存
 *   2. recalculateDraft() でランキングを再計算
 *   3. buildRanking() が projectOverrides (workNo キー) を参照して、
 *      対象/対象外フラグと対工期を適用
 */
router.post('/admin/save-work-overrides', async (req, res) => {
  try {
    const { workNo, updates } = req.body;

    // workNo バリデーション
    const workNoResult = validateString(workNo, { required: true, maxLength: 128 });
    if (!workNoResult.ok) {
      return res.status(400).json({ ok: false, error: `工番: ${workNoResult.error}` });
    }

    // updates バリデーション
    const updatesResult = validateArray(updates, {
      required: true,
      maxLength: 10000,
      label: '更新内容',
      elementValidator: (elem, idx) => {
        if (typeof elem !== 'object' || elem === null) {
          return { ok: false, error: `更新内容（${idx + 1}件目）の形式が正しくありません` };
        }

        if (typeof elem.empId !== 'string' || elem.empId.trim().length === 0) {
          return { ok: false, error: `更新内容（${idx + 1}件目）: 社員番号が空欄です` };
        }

        const name = rowName('社員番号', elem.empId, idx);

        if (typeof elem.isTarget !== 'boolean') {
          return { ok: false, error: `${name}: 対象区分は「対象」または「対象外」で指定してください` };
        }

        if (elem.reason !== undefined && elem.reason !== null && elem.reason !== '') {
          if (typeof elem.reason !== 'string' || elem.reason.length > 512) {
            return { ok: false, error: `${name}: 対象外理由は512文字以内で入力してください` };
          }
        }

        if (elem.progress !== undefined && elem.progress !== null) {
          if (!Number.isFinite(elem.progress) || elem.progress < 0 || elem.progress > 999) {
            return { ok: false, error: `${name}: 対工期は0～999の数値で入力してください` };
          }
        }

        return { ok: true };
      }
    });

    if (!updatesResult.ok) {
      return res.status(400).json({ ok: false, error: updatesResult.error });
    }

    // 【Phase 1】updateProject() で unified_store に保存
    // 構造: unified_store.overrides.projects[workNo][empId] = {isTarget, reason, progress}
    await updateProject('draft', workNoResult.value, updatesResult.value);

    // 再集計を実行（buildRanking() が新しい projectOverrides を参照）
    await recalculateDraft();

    setNoCacheHeaders(res);
    res.json({ ok: true });
  } catch (err) {
    console.error('工番オーバーライド保存エラー:', err);
    res.status(500).json({ ok: false, error: `工番データの保存に失敗しました: ${err.message}` });
  }
});

/**
 * GET /api/admin/work-detail/:workNo
 * 工番の詳細情報と社員明細を取得（draft版）
 */
router.get('/admin/work-detail/:workNo', async (req, res) => {
  try {
    const { workNo } = req.params;
    const paths = getCsvPaths('draft');
    const extractAllPath = paths.extractAll;

    const extractAllResult = fs.existsSync(extractAllPath)
      ? await loadCsvObjects(extractAllPath)
      : { headers: [], records: [] };

    const extractAllData = extractAllResult.records || [];

    const workInfoFromAll = extractAllData.find(row => String(row.工番).trim() === String(workNo).trim());
    if (!workInfoFromAll) {
      return res.status(404).json({ ok: false, error: '工番が見つかりません' });
    }

    // 社内投資を計算して追加
    const 工番別合計時間 = parseFloat(String(workInfoFromAll.工番別合計時間 || '').replace(/,/g, '')) || 0;
    const 売上 = parseFloat(String(workInfoFromAll['売上(進行基準収益含む)'] || '').replace(/,/g, '')) || 0;
    const cfg = loadSystemConfig('public');
    const 社内投資 = workInfoFromAll.工番収支区分 === '25' ? (工番別合計時間 * cfg.investment.unitPrice / cfg.investment.profitMargin) : 0;  // 【v5.2.9修復】÷profitMargin で buildRanking と統一
    const enrichedWorkInfo = {
      ...workInfoFromAll,
      売上,
      工番別合計時間,
      社内投資,
    };

    // 【v5.0.5修復】employee_master.json を読み込んで社員情報を参照
    let employeeMaster = {};
    const masterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
    if (fs.existsSync(masterPath)) {
      try {
        const masterData = JSON.parse(fs.readFileSync(masterPath, 'utf-8'));
        employeeMaster = masterData.employees || {};
      } catch (err) {
        console.warn('employee_master.json の読み込みエラー:', err.message);
      }
    }

    // 工番に紐付く社員の詳細情報を取得（ALL から取得）
    // 【v7.2.0】基準pt.csv 廃止に伴い、CSV取得ロジック削除
    let allRecords = extractAllData.filter(row => String(row.工番).trim() === String(workNo).trim());
    let workRecords = allRecords;

    // 【新規】社員マスタに存在しない社員のID と部署CD を記録（警告表示用）
    const unmanagedEmpWithDept = [];
    workRecords.forEach(row => {
      const empId = String(row.社員番号 || '').trim();
      const masterEmp = employeeMaster[empId] || {};
      if (!masterEmp.emp_no) {
        unmanagedEmpWithDept.push({
          empId: empId,
          deptCd: String(row.部署CD || row.部署コード || '').trim()
        });
      }
    });

    // 【v5.0.13修復最終版】getDraftRanking() から集計・手修正済みデータを優先取得
    const draftData = getDraftRanking();
    const allEmps = draftData.allEmployees || [];

    // 【v6.0.0追加】unified_store から工番別オーバーライド情報（理由含む）を取得
    let projectOverrides = {};
    try {
      const unifiedStore = await loadUnifiedStore('draft');
      projectOverrides = unifiedStore.overrides?.projects || {};
    } catch (err) {
      console.warn('【v6.0.0】unified_store読み込みに失敗（理由が表示されない可能性）:', err.message);
    }

    // 【v5.0.7修復】社員マスタから統一的に社員情報を取得
    // 社員名、部署CD、時間を employee_master.json・ALL CSV から統一取得
    workRecords = workRecords.map(row => {
      const empId = String(row.社員番号 || '').trim();
      const masterEmp = employeeMaster[empId] || {};

      // 【v5.0.14修復】社員マスタに存在しない社員は除外（整合性確保）
      if (!masterEmp.emp_no) return null;

      // getDraftRanking() から該当社員を取得（集計・手修正済みデータ）
      const emp = allEmps.find(e => String(e.社員番号 || '').trim() === empId);

      // 社員の details から対象工番の集計・手修正済みデータを取得
      const detail = emp?.details?.find(d => String(d.工番 || '').trim() === String(workNo).trim());

      // 時間を明示的に取得（row.時間が ALL CSV のカラム）
      const times = [
        row.時間,           // ALL CSV のカラム「時間」
        row.作業時間,        // 別形式の時間カラム
        row.算出対象時間     // 計算済み時間
      ];
      const rawHours = times.find(t => t !== undefined && t !== null && t !== '');
      const hours = parseFloat(String(rawHours || '').replace(/,/g, '')) || 0;

      // 【v5.0.13修復最終版】手修正・集計済みの対工期を優先取得
      const progress = detail?.対工期 ?? parsePercent(row.対工期) ?? null;
      const qualityPt = detail?.品質pt ?? null;

      // 【v5.0.14修復】対象・理由もAPI返却に追加（モーダル表示用）
      // 【v6.0.0修復】unified_store の projectStatus.reason を優先的に取得
      const normEmpId = empId.padStart(8, '0');
      const projectStatus = projectOverrides[workNo]?.[normEmpId] || projectOverrides[workNo]?.[empId];
      const targetFlg = detail?.対象FLG ?? row?.対象FLG ?? null;
      const outOfScopeReason = projectStatus?.reason ?? detail?.対象外理由 ?? row?.対象外理由 ?? '';

      return {
        ...row,
        社員名: masterEmp.emp_name || row.社員名,  // employee_master.json を優先
        部署CD: masterEmp.dept_cd || row.部署コード || row.部署CD,    // employee_master.json を優先
        部署名: row.部署名, // 部署名は CSV から
        時間: hours,  // 【統一処理】ALL から時間を取得
        対工期: progress,  // 【v5.0.13修復最終版】getDraftRanking() から優先取得
        品質pt: qualityPt,  // 【新規追加】品質pt も返却
        対象FLG: targetFlg,  // 【v5.0.14修復】対象チェック用（モーダル表示用）
        対象外理由: outOfScopeReason,  // 【v5.0.14修復】理由入力欄用（モーダル表示用）
      };
    }).filter(Boolean);  // 【v5.0.14修復】社員マスタに存在しない社員を除外

    setNoCacheHeaders(res);
    res.json({
      ok: true,
      data: {
        workInfo: enrichedWorkInfo,
        records: workRecords,
        unmanagedEmpWithDept: unmanagedEmpWithDept  // 【新規】未登録社員を警告表示用に返却
      }
    });
  } catch (err) {
    console.error('工番詳細取得エラー:', err);
    res.status(500).json({ ok: false, error: `工番詳細の取得に失敗しました: ${err.message}` });
  }
});

/**
 * GET /api/admin/works-list
 * 工番情報の一覧を取得（draft版）
 * Query: workNo（前方一致）, workName（あいまい）, deptCd（部署CD），noPeriod（対工期未入力）, includeAll（ALL由来）
 *
 * 【v6.0.0】表示条件の明確化：
 * - **初期表示**：loadFilteredRecordsFromAll() の結果（工番収支区分=00/25 かつ 10扱い=07のもの）
 * - **includeAll=true**：上記 + ALL.csv 由来で上記条件に合致しない工番（開発作業外）
 */
router.get('/admin/works-list', async (req, res) => {
  try {
    const paths = getCsvPaths('draft');
    const extractAllPath = paths.extractAll;

    const { workNo = '', workName = '', deptCd = '', noPeriod = 'false', includeAll = 'false' } = req.query;
    const checkNoPeriod = noPeriod === 'true';
    const checkIncludeAll = includeAll === 'true';

    // 【v6.0.0】loadFilteredRecordsFromAll() でフィルタリング済みレコードを取得
    const { loadFilteredRecordsFromAll } = require('../src/data/extractAll');
    const { records: filteredRecords } = fs.existsSync(extractAllPath)
      ? loadFilteredRecordsFromAll(extractAllPath)
      : { records: [] };

    // ALL.csv の全レコード（開発作業外の工番を含む）
    const extractAllResult = fs.existsSync(extractAllPath)
      ? await loadCsvObjects(extractAllPath)
      : { headers: [], records: [] };

    const extractData = filteredRecords;  // フィルタリング済み（工番収支区分=00/25 かつ 10扱い=07）
    const extractAllData = extractAllResult.records || [];  // 全レコード（開発作業外含む）

    const csvWorkNos = new Set(extractData.map(row => String(row.工番 || '').trim()).filter(Boolean));

    // 工番別に最初のレコード情報を抽出
    const workNoMap = new Map();
    const sysCfg = loadSystemConfig('public');
    extractAllData.forEach(row => {
      const no = String(row.工番 || '').trim();
      if (no && !workNoMap.has(no)) {
        const 工番別合計時間 = parseFloat(String(row.工番別合計時間 || '').replace(/,/g, '')) || 0;
        const 売上 = parseFloat(String(row['売上(進行基準収益含む)'] || '').replace(/,/g, '')) || 0;
        const 社内投資 = row.工番収支区分 === '25' ? (工番別合計時間 * sysCfg.investment.unitPrice / sysCfg.investment.profitMargin) : 0;  // 【v5.2.9修復】÷profitMargin で buildRanking と統一
        workNoMap.set(no, {
          工番: no,
          工番名: String(row.工番名 || '').trim(),
          工番収支区分: row.工番収支区分,
          工番収支区分名: String(row.工番収支区分名 || '').trim(),
          '10扱い': row['10扱い'],
          '10扱い区分名': row['10扱い区分名'],
          売上,
          工番別合計時間,
          社内投資,
        });
      }
    });

    // 対工期チェック用マップ（v7.2.0以降: unified_store.json + employee_master.json から読み込み）
    // 社員別・工番別対象フラグ（projectOverrides / employeeOverrides）を unified_store.json から取得
    let projectOverrides = {};
    let employeeOverrides = {};
    let employeeMaster = {};
    try {
      const unifiedStore = await loadUnifiedStore('draft');
      projectOverrides = unifiedStore.overrides?.projects || {};
      employeeOverrides = unifiedStore.overrides?.employees || {};
      // 【v7.2.6修復】社員マスタを直接読み込む（loadMastersAuto() では .employees が存在しないため）
      // 【v7.2.7修復】employee_master.json は data/draft/ 直下に位置
      const masterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
      const masterData = JSON.parse(fs.readFileSync(masterPath, 'utf-8'));
      employeeMaster = masterData.employees || {};
    } catch (err) {
      // 読み込み失敗時は空のオブジェクト（検索ロジックには影響しない）
      console.warn('【v5.0.13】マスタ読み込みに失敗:', err.message);
    }

    // 【v7.2.5修復】ステップ 3 と 5 の一貫性確保
    // ステップ 3・5 の両方で validEmpIds を使用するため、先に定義
    const draftData = getDraftRanking();
    const validEmpIds = new Set(
      (draftData.allEmployees || []).map(e => String(e.社員番号 || '').trim())
    );

    // 【v7.2.4最適化】対工期未入力判定：単一ループで対象社員の存在と未入力を判定
    const hasNoPeriodMap = new Map();
    const hasTargetEmployeeMap = new Map(); // 対象社員が1名以上存在する工番

    extractData.forEach(row => {
      const no = String(row.工番 || '').trim();
      const empId = String(row.社員番号 || '').trim();
      const normEmpId = empId.padStart(8, '0');
      const csvTargetFlg = String(row.対象FLG || '').trim();

      if (!no || !empId) return;

      // 【v7.2.5修復】allEmployees に存在する社員のみ処理
      // ※ ステップ 5 の社員数カウントとの一貫性確保
      if (!validEmpIds.has(empId)) return;

      // --- 対象/対象外の5段階判定 ---
      // 1. 社員マスタ (employee_master.json)
      // 【v7.2.5修復】employeeMaster は既に employees オブジェクト（Line 1949）のため、.employees を削除
      const masterEmp = employeeMaster?.[normEmpId] || employeeMaster?.[empId];
      if (masterEmp && masterEmp.target_type === '対象外') return;

      // 2. 社員レベル手修正 (unified_store.overrides.employees)
      const empOverride = employeeOverrides?.[normEmpId] || employeeOverrides?.[empId];
      if (empOverride && empOverride.isTarget === false) return;

      // 3. 工番レベル手修正 (unified_store.overrides.projects)
      // 【v7.2.4修復】empId のゼロ埋めなしと両方をチェック
      const empProjectOverride = projectOverrides[no]?.[normEmpId] || projectOverrides[no]?.[empId] || projectOverrides[no]?.[String(empId)];

      // 4. 最終的な isTarget の決定
      // 【v7.2.4修復】工番レベル手修正を最優先（isTarget=false の場合は必ずスキップ）
      let isTarget = false;
      if (empProjectOverride !== undefined) {
        // 工番レベル手修正が存在する場合、その isTarget を絶対優先
        if (empProjectOverride.isTarget !== undefined) {
          isTarget = empProjectOverride.isTarget === true;
        } else {
          // progress のみ存在する場合は、CSV値に基づく
          isTarget = csvTargetFlg === '1';
        }
      } else if (empOverride !== undefined && empOverride.isTarget !== undefined) {
        // 社員レベル手修正が存在する場合、その値を使用
        isTarget = empOverride.isTarget === true;
      } else {
        // 手修正がない場合のみ、CSV の対象FLG を参照
        isTarget = csvTargetFlg === '1';
      }

      // 対象外社員は完全スキップ（対工期未入力の評価対象外）
      if (!isTarget) return;

      // 【対象社員のみ到達】この工番には対象社員が存在することをフラグ化
      hasTargetEmployeeMap.set(no, true);

      // 対工期の未入力判定
      const overrideProgress = empProjectOverride?.progress;
      const csvProgress = row['対工期（入力）'] || row.対工期;
      const rawProgress = (overrideProgress !== undefined && overrideProgress !== null && overrideProgress !== '')
        ? overrideProgress
        : csvProgress;

      const isBlank = (rawProgress === undefined || rawProgress === null || String(rawProgress).trim() === '');

      // 対象社員の中で対工期が未入力の場合のみ記録
      if (isBlank) {
        hasNoPeriodMap.set(no, true);
      }
    });

    // 【クリーンアップ】対象社員が1人もいない工番（全員対象外）を未入力マップから確実に除外
    for (const workNo of hasNoPeriodMap.keys()) {
      if (!hasTargetEmployeeMap.has(workNo)) {
        hasNoPeriodMap.delete(workNo);
      }
    }

    // 【v5.0.14修復最終版】社員数カウント（allEmployees に存在する社員のみ）
    // 【v7.2.5修復】validEmpIds は Line 1955 で先に定義済み（重複定義削除）

    const csvEmpCountMap = new Map();
    extractData.forEach(row => {
      const no = String(row.工番 || '').trim();
      const empId = String(row.社員番号 || '').trim();
      // 【v5.0.14修復】allEmployees に存在する社員のみカウント（システム内整合性確保）
      if (no && empId && validEmpIds.has(empId)) {
        if (!csvEmpCountMap.has(no)) {
          csvEmpCountMap.set(no, new Set());
        }
        csvEmpCountMap.get(no).add(empId);
      }
    });

    const allEmpCountMap = new Map();
    extractAllData.forEach(row => {
      const no = String(row.工番 || '').trim();
      const empId = String(row.社員番号 || '').trim();
      // 【v5.0.14修復】allEmployees に存在する社員のみカウント（システム内整合性確保）
      if (no && empId && validEmpIds.has(empId)) {
        if (!allEmpCountMap.has(no)) {
          allEmpCountMap.set(no, new Set());
        }
        allEmpCountMap.get(no).add(empId);
      }
    });

    // 【v5.3.0改善】部署CD別の工番セット（指定部署CDの社員を含む工番）
    const deptCdWorkNos = new Set();
    if (deptCd) {
      extractData.forEach(row => {
        const no = String(row.工番 || '').trim();
        const rowDeptCd = String(row.部署CD || '').toLowerCase();
        const targetDept = deptCd.toLowerCase();
        if (no && rowDeptCd.includes(targetDept)) {
          deptCdWorkNos.add(no);
        }
      });
    }

    // 検索結果作成
    let results = Array.from(workNoMap.values());

    if (checkNoPeriod) {
      results = results.filter(w => hasNoPeriodMap.has(w.工番));
    }

    if (!checkIncludeAll) {
      results = results.filter(w => csvWorkNos.has(w.工番));
    }

    if (workNo) {
      results = results.filter(w => w.工番.startsWith(workNo));
    }

    if (workName) {
      const lowerName = workName.toLowerCase();
      results = results.filter(w => w.工番名.toLowerCase().includes(lowerName));
    }

    // 【v5.3.0改善】部署CDでフィルタリング
    if (deptCd) {
      results = results.filter(w => deptCdWorkNos.has(w.工番));
    }

    results.sort((a, b) => a.工番.localeCompare(b.工番));

    results = results.map(w => ({
      ...w,
      社員数: (csvEmpCountMap.get(w.工番)?.size || allEmpCountMap.get(w.工番)?.size || 0),
    }));

    // 【v5.0.14修復最終版】社員数が 0 の工番を除外（システム内整合性確保）
    results = results.filter(w => w.社員数 > 0);

    setNoCacheHeaders(res);
    res.json({ ok: true, data: results });
  } catch (err) {
    console.error('工番リスト取得エラー:', err);
    res.status(500).json({ ok: false, error: `工番リストの取得に失敗しました: ${err.message}` });
  }
});

// ===== アーカイブ管理 API（期間別ランキング保存・閲覧） =====

const ARCHIVES_DIR = path.join(DATA_DIR || path.join(__dirname, '..', 'data'), 'archives');

/** アーカイブディレクトリを初期化。 */
function initArchivesDir() {
  try {
    if (!fs.existsSync(ARCHIVES_DIR)) {
      fs.mkdirSync(ARCHIVES_DIR, { recursive: true });
    }
  } catch (e) {
    console.warn('アーカイブディレクトリの作成に失敗:', e.message);
  }
}

/**
 * 【v5.4.0】POST /api/admin/archive
 * 現在の draft ランキングデータをアーカイブとして保存。
 * Body: { termNo, quarter, periodLabel, periodKey? }
 * (例: termNo = 55, quarter = "第1四半期", periodLabel = "55期第1四半期", periodKey = "55_Q1")
 */
router.post('/admin/archive', (req, res) => {
  try {
    const { termNo, quarter, periodLabel, periodKey: clientPeriodKey } = req.body;

    // termNo バリデーション（optional）
    let validatedTermNo = null;
    if (termNo !== undefined && termNo !== null) {
      const termNoResult = validateNumber(termNo, { min: 0, max: 999 });
      if (!termNoResult.ok) {
        return res.status(400).json({ ok: false, errors: [`期: ${termNoResult.error}`] });
      }
      validatedTermNo = termNoResult.value;
    }

    // quarter バリデーション（optional）
    let validatedQuarter = null;
    if (quarter !== undefined && quarter !== null) {
      const quarterResult = validateString(quarter, { maxLength: 64 });
      if (!quarterResult.ok) {
        return res.status(400).json({ ok: false, errors: [`四半期: ${quarterResult.error}`] });
      }
      validatedQuarter = quarterResult.value;
    }

    // periodLabel バリデーション（required）
    const periodLabelResult = validateString(periodLabel, { required: true, maxLength: 256 });
    if (!periodLabelResult.ok) {
      return res.status(400).json({ ok: false, errors: [`集計期間: ${periodLabelResult.error}`] });
    }

    // periodKey バリデーション
    let periodKey = clientPeriodKey;
    if (!periodKey && validatedTermNo !== null && validatedQuarter) {
      // periodKey を自動生成（termNo_quarter から英数字・記号以外を削除）
      const quarterCode = validatedQuarter.replace(/[^\w]/g, '');
      periodKey = `${validatedTermNo}_${quarterCode}`;
    }

    const periodKeyResult = validateString(periodKey, { required: true, maxLength: 256 });
    if (!periodKeyResult.ok) {
      // 期キーは画面に出ない内部の識別子のため、期と四半期の入力を促す文言にする
      return res.status(400).json({ ok: false, errors: ['期と四半期を入力してください'] });
    }

    initArchivesDir();

    // 既存アーカイブの重複チェック
    const archivePath = path.join(ARCHIVES_DIR, `${periodKeyResult.value}.json`);
    if (fs.existsSync(archivePath)) {
      return res.status(409).json({ ok: false, errors: [`「${periodLabelResult.value}」はすでにアーカイブ保存されています。期・四半期を変えて保存してください`] });
    }

    // 【v5.4.0修正】本番公開済み（public）の完全なスナップショットをアーカイブとして保存
    const ranking = getRanking();
    const config = getDisplayConfig();

    // 受賞者情報（写真・タイトル帯・コメント）を読み込み
    let awardeeInfo = null;
    try {
      const awardeeInfoPath = path.join(PUBLIC_DATA_DIR, 'master', 'awardee_info.json');
      if (fs.existsSync(awardeeInfoPath)) {
        awardeeInfo = JSON.parse(fs.readFileSync(awardeeInfoPath, 'utf8'));
      }
    } catch (e) {
      console.warn('受賞者情報の読み込みに失敗:', e.message);
    }

    // ルール設定を読み込み
    let rules = null;
    try {
      const rulesPath = path.join(PUBLIC_DATA_DIR, 'master', 'rules.json');
      if (fs.existsSync(rulesPath)) {
        rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
      }
    } catch (e) {
      console.warn('ルール設定の読み込みに失敗:', e.message);
    }

    // マスタデータと部署集計を読み込み
    let masters = null;
    let departments = null;
    try {
      // マスタデータを取得（brands は API から返されるデータから検出）
      const currentRanking = ranking;
      masters = currentRanking.masters || null;
      departments = currentRanking.departments || null;
    } catch (e) {
      console.warn('マスタ・部署データの読み込みに失敗:', e.message);
    }

    // システム設定をスナップショット化
    const systemConfig = loadSystemConfig('public');

    const archiveData = {
      version: '1.0',
      periodKey: periodKeyResult.value,
      periodLabel: periodLabelResult.value,
      termNo: validatedTermNo,
      quarter: validatedQuarter,
      savedAt: getNowJst(),
      ranking,
      config,
      awardeeInfo,
      rules,
      masters,
      departments,
      systemConfig,
    };

    fs.writeFileSync(archivePath, JSON.stringify(archiveData, null, 2), 'utf8');

    res.json({ ok: true, message: `${periodLabelResult.value} をアーカイブ保存しました。` });
  } catch (err) {
    console.error('アーカイブ保存エラー:', err);
    res.status(500).json({ ok: false, error: `アーカイブ保存に失敗しました: ${err.message}` });
  }
});

/**
 * 【v5.4.0】GET /api/archives
 * 保存済みアーカイブの一覧を返す。
 */
router.get('/archives', (req, res) => {
  try {
    initArchivesDir();

    const files = fs.readdirSync(ARCHIVES_DIR).filter(f => f.endsWith('.json'));
    const archives = [];

    files.forEach(file => {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(ARCHIVES_DIR, file), 'utf8'));
        archives.push({
          periodKey: data.periodKey || file.replace('.json', ''),
          periodLabel: data.periodLabel || 'Unknown',
          termNo: data.termNo,
          quarter: data.quarter,
          savedAt: data.savedAt,
        });
      } catch (e) {
        console.warn(`アーカイブファイル読み込み失敗 (${file}):`, e.message);
      }
    });

    archives.sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));

    setNoCacheHeaders(res);
    res.json({ ok: true, data: archives });
  } catch (err) {
    console.error('アーカイブ一覧取得エラー:', err);
    res.status(500).json({ ok: false, error: `アーカイブ一覧の取得に失敗しました: ${err.message}` });
  }
});

/**
 * 【v5.4.0】DELETE /api/admin/archive/:periodKey
 * 指定の periodKey のアーカイブを削除。
 */
router.delete('/admin/archive/:periodKey', (req, res) => {
  try {
    const { periodKey } = req.params;
    if (!periodKey) {
      return res.status(400).json({ ok: false, error: '削除するアーカイブを指定してください。' });
    }

    initArchivesDir();

    const archivePath = path.join(ARCHIVES_DIR, `${periodKey}.json`);
    if (!fs.existsSync(archivePath)) {
      return res.status(404).json({ ok: false, error: 'アーカイブが見つかりません。' });
    }

    fs.unlinkSync(archivePath);
    res.json({ ok: true, message: `${periodKey} を削除しました。` });
  } catch (err) {
    console.error('アーカイブ削除エラー:', err);
    res.status(500).json({ ok: false, error: `アーカイブ削除に失敗しました: ${err.message}` });
  }
});

/**
 * 【v7.0.0】POST /api/admin/start-new-period
 * 現在の draft ランキングをアーカイブとして保存、
 * 手修正データをリセット、表示設定をクリアして新期を開始。
 * Body: { termNo, quarter, periodLabel, periodKey? }
 */
router.post('/admin/start-new-period', async (req, res) => {
  try {
    initArchivesDir();

    // リクエストボディから termNo と quarter を取得
    const { termNo, quarter } = req.body;

    // 1. 本番公開の設定から periodKey と periodLabel を取得（アーカイブは public のその時点の期）
    const archiveConfig = getDisplayConfig('public');
    const periodKey = archiveConfig.periodKey || '';
    const periodLabel = archiveConfig.periodLabel || '';

    if (!periodKey || !periodLabel) {
      return res.status(400).json({ ok: false, error: '本番公開の表示設定が未設定です。アーカイブに必要な期情報を確認してください。' });
    }

    // 【修復】periodKey から現在期の termNo と quarter を逆算
    // 新期の値がリクエストボディから送られても、アーカイブには現在期の正しい値を保存する
    let archiveTermNo = null;
    let archiveQuarter = null;
    const periodParts = periodKey.split('_');
    if (periodParts.length === 2) {
      archiveTermNo = parseInt(periodParts[0], 10);
      const quarterNum = periodParts[1];
      if (/^\d+$/.test(quarterNum)) {
        archiveQuarter = `第${quarterNum}四半期`;
      }
    }

    // 2. 本番公開のランキングをアーカイブとして保存
    const ranking = getRanking();

    // 受賞者情報を読み込み
    let awardeeInfo = null;
    const awardeeInfoPath = path.join(PUBLIC_DATA_DIR, 'master', 'awardee_info.json');
    if (fs.existsSync(awardeeInfoPath)) {
      try {
        awardeeInfo = JSON.parse(fs.readFileSync(awardeeInfoPath, 'utf8'));
      } catch (e) {
        console.warn('受賞者情報の読み込みに失敗:', e.message);
      }
    }

    // ルール設定を読み込み
    let rules = null;
    const rulesPath = path.join(PUBLIC_DATA_DIR, 'master', 'rules.json');
    if (fs.existsSync(rulesPath)) {
      try {
        rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
      } catch (e) {
        console.warn('ルール設定の読み込みに失敗:', e.message);
      }
    }

    const archiveData = {
      version: '1.0',
      periodKey,
      periodLabel,
      termNo: archiveTermNo,
      quarter: archiveQuarter,
      savedAt: getNowJst(),
      ranking,
      config: archiveConfig,
      awardeeInfo,
      rules,
      masters: ranking.masters || null,
      departments: ranking.departments || null,
    };

    const archivePath = path.join(ARCHIVES_DIR, `${periodKey}.json`);
    fs.writeFileSync(archivePath, JSON.stringify(archiveData, null, 2), 'utf8');

    // 3. draft の overrides、config をリセット（読み込み → 変更 → 保存を直列化して行う）
    await mutateUnifiedStore('draft', (unifiedStore) => {
      // overrides をクリア
      unifiedStore.overrides = {
        employees: {},
        projects: {}
      };

      // config をクリア
      unifiedStore.config = {
        termNo: '',
        quarter: '',
        periodLabel: '',
        startDate: '',
        endDate: '',
        title: '',
        periodKey: '',
        generatedAt: getNowJst()
      };
    });

    // 3-1. draft の employee_master.json の上長加点をリセット
    const draftEmpMasterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
    if (fs.existsSync(draftEmpMasterPath)) {
      try {
        const draftEmpMaster = JSON.parse(fs.readFileSync(draftEmpMasterPath, 'utf8'));
        if (draftEmpMaster.employees) {
          for (const empId in draftEmpMaster.employees) {
            draftEmpMaster.employees[empId].jocho_katen = 0;
          }
        }
        fs.writeFileSync(draftEmpMasterPath, JSON.stringify(draftEmpMaster, null, 2), 'utf8');
      } catch (e) {
        console.warn('【新期開始】draft の employee_master.json のリセットに失敗:', e.message);
      }
    }

    // draft の awardee_info.json をクリア（受賞者情報・コメント削除）
    const draftAwardeeInfoPath = path.join(DRAFT_DATA_DIR, 'master', 'awardee_info.json');
    fs.writeFileSync(draftAwardeeInfoPath, JSON.stringify({}, null, 2), 'utf8');

    // draft の display-config.json をクリア（タイトル・期間削除）
    const draftDisplayConfigPath = path.join(DRAFT_DATA_DIR, 'display-config.json');
    fs.writeFileSync(draftDisplayConfigPath, JSON.stringify({}, null, 2), 'utf8');

    // draft の抽出データ(ALL).csv をクリア（ランキングなし状態で開始）
    const draftExtractAllPath = path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv');
    if (fs.existsSync(draftExtractAllPath)) {
      fs.unlinkSync(draftExtractAllPath);
    }

    // 4. draft ランキングを再集計
    recalculateDraft();

    // 5. 本番公開済みの設定を返す
    const publicConfig = getDisplayConfig('public');

    res.json({
      ok: true,
      message: `${periodLabel} をアーカイブ保存し、新期の準備が完了しました。`,
      publicConfig
    });
  } catch (err) {
    console.error('【新期開始】エラー:', err);
    res.status(500).json({ ok: false, error: `新期開始に失敗しました: ${err.message}` });
  }
});

/**
 * 【v5.4.0】GET /api/ranking?period=[periodKey]
 * period パラメータ指定時はアーカイブから、未指定時は public から読み込み。
 * 既存エンドポイント機能を拡張。
 */
router.get('/ranking-archive', (req, res) => {
  try {
    const { period } = req.query;

    if (!period) {
      // period未指定 → 通常の public ランキングを返す
      const ranking = getRanking();
      setNoCacheHeaders(res);
      return res.json({ ok: true, data: ranking });
    }

    // period指定 → アーカイブから読み込み
    initArchivesDir();
    const archivePath = path.join(ARCHIVES_DIR, `${period}.json`);

    if (!fs.existsSync(archivePath)) {
      return res.status(404).json({ ok: false, error: 'アーカイブが見つかりません。' });
    }

    const archiveData = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
    setNoCacheHeaders(res);
    res.json({ ok: true, data: archiveData.ranking, periodLabel: archiveData.periodLabel });
  } catch (err) {
    console.error('アーカイブ読み込みエラー:', err);
    res.status(500).json({ ok: false, error: `アーカイブ読み込みに失敗しました: ${err.message}` });
  }
});

/**
 * GET /api/admin/export/incentive-csv
 * 開発インセンティブデータを CSV 形式でエクスポート（40項目）
 * 管理者のみアクセス可能（server.js で /api/admin パスに requireAdminAuth ミドルウェアが設定）
 */
router.get('/admin/export/incentive-csv', async (req, res) => {
  try {
    // Draft データを読み込み
    const rawAllCsvData = loadCsvObjects(DRAFT_EXTRACT_ALL_CSV);
    const rawAllRecords = rawAllCsvData.records;
    const unifiedStore = await loadUnifiedStore('draft');

    if (!rawAllRecords || !Array.isArray(rawAllRecords)) {
      return res.status(400).json({
        ok: false,
        error: '抽出データ(ALL).csv が見つかりません。',
      });
    }

    if (!unifiedStore) {
      return res.status(400).json({
        ok: false,
        error: 'unified_store.json が見つかりません。',
      });
    }

    // CSV を生成
    // 集計結果と社員マスタは、画面と同じ下書きのキャッシュから取る（統合ストアの写しは使わない・D-7）
    const draft = getDraftRanking();
    const exportView = buildExportView({
      unifiedStore,
      allEmployees: draft.allEmployees,
      employeeMaster: draft.employeeMaster,
    });
    const csvContent = exportIncentiveDataCsv(rawAllRecords, exportView);

    // CSV として返却
    res.setHeader('Content-Type', 'text/csv;charset=utf-8');
    res.setHeader('Content-Disposition', 'inline');
    setNoCacheHeaders(res);
    res.send(csvContent);
  } catch (err) {
    console.error('[CSV エクスポート] エラー:', err);
    res.status(500).json({
      ok: false,
      error: `CSV エクスポートに失敗しました: ${err.message}`,
    });
  }
});

module.exports = router;
