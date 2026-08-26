'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { getRanking, getDraftRanking, publishDraft, reload, recalculateDraft, getCsvPaths, DRAFT_DATA_DIR, PUBLIC_DATA_DIR } = require('../src/rankingService');
const { loadCsvObjects, loadCsvRows } = require('../src/data/csvLoader');
const {
  validateIncentiveData,
  validateMasterLayout,
  validateShuukeiLayout,
  validateAllExtractLayout,
} = require('../src/data/validation');
const { getDisplayConfig, saveDisplayConfig } = require('../src/config');

const router = express.Router();

/** キャッシュ無効化ヘッダーを設定する。 */
function setNoCacheHeaders(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

// アップロード対象の定義（種別 → 保存先パス・表示名・バリデータ）
// 注: すべてのアップロードを draft フォルダに保存（本番公開処理で public へコピーされるまで隔離）
// validate は「読込済みデータ配列」を検査する共通関数に委譲する。
// 一時ファイル経由で読むことで、既存ローダーの文字コード判定をそのまま再利用する。
const UPLOAD_TARGETS = {
  extract: {
    label: '抽出データ.csv',
    path: path.join(DRAFT_DATA_DIR, '抽出データ.csv'),
    validate(tmpPath) {
      const { records } = loadCsvObjects(tmpPath);
      return validateIncentiveData(records, { kind: 'extract', label: '抽出データ.csv' });
    },
  },
  'extract-all': {
    label: '抽出データ(ALL).csv',
    path: path.join(DRAFT_DATA_DIR, '抽出データ(ALL).csv'),
    validate(tmpPath) {
      const { records } = loadCsvObjects(tmpPath);
      return validateAllExtractLayout(records, { label: '抽出データ(ALL).csv' });
    },
  },
  shuukei: {
    label: '集計.csv',
    path: path.join(DRAFT_DATA_DIR, '集計.csv'),
    validate(tmpPath) {
      const rows = loadCsvRows(tmpPath);
      return validateShuukeiLayout(rows, { label: '集計.csv' });
    },
  },
  master: {
    label: '基準pt.csv',
    path: path.join(DRAFT_DATA_DIR, '基準pt.csv'),
    validate(tmpPath) {
      const rows = loadCsvRows(tmpPath);
      return validateMasterLayout(rows, { label: '基準pt.csv' });
    },
  },
};

/** 表示設定（タイトル・集計期間）を返す。 */
router.get('/config', (req, res) => {
  res.json(getDisplayConfig());
});

/**
 * 表示設定（メインタイトル・集計期間）を保存する（管理画面のフォームから）。
 * ボディ: { title: string, periodLabel: string }
 */
router.post('/admin/config', (req, res) => {
  const { title, periodLabel } = req.body || {};
  const result = saveDisplayConfig({ title, periodLabel });
  if (!result.ok) {
    return res.status(422).json({ ok: false, errors: result.errors });
  }
  return res.json({ ok: true, config: result.config });
});

/** ランキング取得: 合計降順・順位付きの社員配列を返す（本番公開データ）。 */
router.get('/ranking', (req, res) => {
  setNoCacheHeaders(res);
  try {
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

/** ルール画面のテキストデータを返す。 */
router.get('/rules', (req, res) => {
  try {
    const rulesPath = require('path').join(__dirname, '../src/data/rules.json');
    const rulesData = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    res.json(rulesData);
  } catch (err) {
    console.error('ルール取得エラー:', err);
    res.status(500).json({ error: 'ルール情報の取得に失敗しました', detail: err.message });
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
      const csvNames = ['基準pt.csv', '集計.csv', '抽出データ(ALL).csv'];
      for (const csvName of csvNames) {
        const publicPath = path.join(PUBLIC_DATA_DIR, csvName);
        const draftPath = path.join(DRAFT_DATA_DIR, csvName);
        if (fs.existsSync(publicPath) && !fs.existsSync(draftPath)) {
          fs.copyFileSync(publicPath, draftPath);
        }
      }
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

    // 3) 検査OK → draft フォルダ内のCSVを上書き（一時ファイルをリネーム）
    // 既存の本番データ（public フォルダ）は変更されない
    fs.renameSync(tmpPath, target.path);

    // 4) 下書きキャッシュのみ更新（公開中の本番データは変更しない）
    const data = reload('draft');
    return res.json({
      ok: true,
      kind,
      label: target.label,
      filename: filename || null,
      warnings: result.warnings || [],
      totalEmployees: data.totalEmployees,
      generatedAt: data.generatedAt,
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
 *   ranking: [{               // 【対象者のみのランキング】user_overrides.json が適用済み
 *     順位,                   // 対象外除外後に 1 から連番で採番
 *     社員番号,
 *     社員名,
 *     部署CD,
 *     部署名,
 *     品質, 生産性, 収益力, 上長加点, 合計,
 *     賞,                     // 順位に応じた賞名（基準pt.csv の賞判定マスター参照）
 *     上長加点,               // user_overrides.json で手修正済みの値
 *     不備,                   // false（対象外は除外済みなので false のみ）
 *     ...
 *   }],
 *   allEmployees: [{          // 【全社員（対象・対象外両方）】検索画面用
 *     社員番号,
 *     社員名,
 *     部署CD,
 *     部署名,
 *     上長加点,               // user_overrides.json で手修正済みの値
 *     不備,                   // user_overrides.json の isTarget に基づいて判定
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
 * - user_overrides.json の設定がここで完全に反映される
 *   - isTarget が false → allEmployees に 不備=true で表示
 *   - johoKaten → 両データセットの上長加点に反映
 * - public キャッシュ（/api/ranking）には user_overrides は適用されない（本番データ保全）
 */
router.get('/admin/draft-data', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const data = getDraftRanking();
    res.json(data);
  } catch (err) {
    console.error('下書きデータ取得エラー:', err);
    res.status(500).json({ error: '下書きデータの取得に失敗しました', detail: err.message });
  }
});

/**
 * 本番公開処理: 下書きデータを本番公開へ反映させる。
 * PUT /api/admin/publish
 * 応答: { ok: true, totalEmployees, generatedAt }
 */
router.post('/admin/publish', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const data = publishDraft();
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
 * user_overrides.json を取得
 * GET /api/admin/user-overrides
 * 応答: { employees: {...} } または {}
 */
router.get('/admin/user-overrides', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');

    if (!fs.existsSync(overridesPath)) {
      return res.json({ employees: {} });
    }

    const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
    res.json(overrides || { employees: {} });
  } catch (err) {
    console.warn('user_overrides.json の読み込みに失敗:', err);
    res.json({ employees: {} });
  }
});

/**
 * 社員情報の手修正データを保存（マスター分離方式）。
 *
 * 処理フロー（Phase 1 & Phase 2）:
 * Phase 1: user_overrides.json の読み込みと更新
 *   1. リクエストから employeeId, isTarget, johoKaten を取得
 *   2. user_overrides.json を読み込む（なければ作成）
 *   3. overrides.employees[employeeId] = { isTarget, johoKaten } で更新
 *   4. fs.writeFileSync() で user_overrides.json に保存
 *   ※ CSV ファイルは一切変更しない
 *
 * Phase 2: 下書きランキングの再集計
 *   1. recalculateDraft() を実行
 *   2. 内部で reload('draft') が実行される
 *   3. CSV + user_overrides.json が再読み込みされる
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
 * - user_overrides.json のみが更新される
 * - 再集計失敗時は、user_overrides は保存済み（500 エラーを返すが、
 *   データ不整合回避のため、管理者に再度の /api/admin/draft-data 確認を促す）
 */
router.post('/admin/save-employee-overrides', (req, res) => {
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

    // user_overrides.json を読み込む（なければ作成）
    const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');
    let overrides = { employees: {}, works: {} };

    if (fs.existsSync(overridesPath)) {
      try {
        overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
      } catch (err) {
        console.warn('user_overrides.json の読み込みに失敗:', err);
      }
    }

    // 社員情報を更新
    if (!overrides.employees) overrides.employees = {};
    overrides.employees[employeeId] = { isTarget, johoKaten };

    // ファイルに保存
    fs.writeFileSync(overridesPath, JSON.stringify(overrides, null, 2), 'utf-8');

    console.log(`社員 ${employeeId} の手修正データを保存しました`);

    // Phase 2: 再集計処理
    try {
      recalculateDraft();
      console.log(`下書きランキングを再集計しました`);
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

module.exports = router;
