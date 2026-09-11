'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { getRanking, getDraftRanking, publishDraft, reload, recalculateDraft, getCsvPaths, DRAFT_DATA_DIR, PUBLIC_DATA_DIR } = require('../src/rankingService');
const { loadCsvObjects, loadCsvRows } = require('../src/data/csvLoader');
const {
  validateIncentiveData,
  validateShuukeiLayout,
  validateAllExtractLayout,
} = require('../src/data/validation');
const { getDisplayConfig, saveDisplayConfig } = require('../src/config');
const { updateEmployeeMasterFromCsv } = require('../src/data/employeeMasterBuilder');

const { generateMasterDiffReport } = require('../src/data/employeeMasterBuilder');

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
  // 注: v2.17.0 以降、集計.csv は自動生成キャッシュのため、手動アップロード機能は廃止
  // アップロード要求があった場合はエラーを返す
  shuukei: {
    label: '集計.csv',
    path: path.join(DRAFT_DATA_DIR, '集計.csv'),
    validate(tmpPath) {
      // 集計.csv の手動アップロードは禁止（自動生成のみ）
      throw new Error('集計.csv は自動生成キャッシュです。手動アップロードはできません。マスタ変更後に自動的に再生成されます。');
    },
  },
  // 社員マスタ.csv: 社員情報の更新・削除用（v2.18.0 以降）
  'employee-master': {
    label: '社員マスタ.csv',
    path: path.join(DRAFT_DATA_DIR, '社員マスタ.csv'),
    validate(tmpPath) {
      // 基本的な CSV 読み込み可否をチェック
      try {
        const { records } = loadCsvObjects(tmpPath);
        if (!records || records.length === 0) {
          return { ok: false, errors: ['社員マスタ.csv が空です'], warnings: [] };
        }
        // 必須列の存在確認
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
  // 注: v3.0以降、基準pt.csvはJSONマスタで管理。CSVアップロードは廃止予定（v4.0で完全削除予定）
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

/** ルール画面のテキストデータを返す（一般ユーザー向け・動的採番）。 */
router.get('/rules', (req, res) => {
  try {
    const rulesPath = require('path').join(__dirname, '../src/data/rules.json');
    const rulesData = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));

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
    const rulesPath = require('path').join(__dirname, '../src/data/rules.json');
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
    if (!header || !sections) {
      return res.status(400).json({ ok: false, errors: ['header と sections が必須です'] });
    }

    const rulesPath = require('path').join(__dirname, '../src/data/rules.json');
    const backupDir = path.join(__dirname, '../data/backup');

    // 1) バックアップディレクトリを作成（存在しなければ）
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    // 2) 既存の rules.json をバックアップへ自動コピー
    if (fs.existsSync(rulesPath)) {
      const now = new Date();
      const timestamp = now.toISOString()
        .replace(/[-T:]/g, '')
        .replace(/\..+/, ''); // 20260903T104500Z → 20260903104500Z → 20260903104500
      const backupFilename = `rules_${timestamp}.json`;
      const backupPath = path.join(backupDir, backupFilename);

      try {
        fs.copyFileSync(rulesPath, backupPath);
        console.log(`[Rules Backup] ${backupFilename} へバックアップを作成しました`);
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
              console.log(`[Rules Backup] 古いバックアップを削除: ${f}`);
            } catch (err) {
              console.warn(`[Rules Backup] 削除失敗: ${f}`, err.message);
            }
          });
        }
      } catch (err) {
        console.warn('[Rules Backup] バックアップ整理処理でエラー:', err.message);
      }
    }

    // 4) 新しいルール設定を保存
    const rulesData = { header, sections };
    const tmpPath = `${rulesPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(rulesData, null, 2), 'utf8');
    fs.renameSync(tmpPath, rulesPath);

    console.log('[Rules] ルール設定を保存しました');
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
    if (!base64 || !filename) {
      return res.status(400).json({ ok: false, errors: ['base64 と filename が必須です'] });
    }

    // ファイル名の安全性チェック（パストラバーサル防止）
    const sanitized = path.basename(filename);
    if (sanitized !== filename) {
      return res.status(400).json({ ok: false, errors: ['不正なファイル名です'] });
    }

    // /public/img/ ディレクトリへ保存
    const imgDir = path.join(__dirname, '../public/img');
    if (!fs.existsSync(imgDir)) {
      fs.mkdirSync(imgDir, { recursive: true });
    }

    const filePath = path.join(imgDir, sanitized);
    const buffer = Buffer.from(base64, 'base64');
    fs.writeFileSync(filePath, buffer);

    console.log('[Rules] 画像をアップロードしました:', sanitized);
    res.json({ ok: true, imagePath: `/img/${sanitized}`, message: '画像をアップロードしました' });
  } catch (err) {
    console.error('画像アップロードエラー:', err);
    res.status(500).json({ ok: false, errors: [`画像アップロードに失敗しました: ${err.message}`] });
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
        savedAt: stat.mtime.toISOString(),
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
    const rulesPath = path.join(__dirname, '../src/data/rules.json');

    // バックアップファイルの存在確認
    if (!fs.existsSync(backupPath)) {
      return res.status(404).json({ ok: false, errors: ['バックアップファイルが見つかりません'] });
    }

    // バックアップを読み込んで rules.json へ上書き
    const backupContent = fs.readFileSync(backupPath, 'utf8');
    const tmpPath = `${rulesPath}.tmp`;
    fs.writeFileSync(tmpPath, backupContent, 'utf8');
    fs.renameSync(tmpPath, rulesPath);

    console.log(`[Rules Restore] ${filename} から復元しました`);

    // 復元後、下書きランキングを自動更新（recalculateDraft()）
    try {
      recalculateDraft();
      console.log('[Rules Restore] 下書きランキングを自動更新しました');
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
  console.log('[DEBUG] /admin/upload called with kind:', kind, 'available kinds:', Object.keys(UPLOAD_TARGETS));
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

    // 3) 検査OK → 処理を分岐（employee-master は特別処理、その他は通常処理）
    let data;

    if (kind === 'employee-master') {
      // 社員マスタ.csv の特別処理: employee_master.json に統合
      try {
        const masterJsonPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
        const { updateCount, deleteCount, errors: csvErrors } = updateEmployeeMasterFromCsv(tmpPath, masterJsonPath);

        // 一時ファイルを削除（CSV ファイル自体は保存しない）
        fs.unlinkSync(tmpPath);

        // 下書きキャッシュを再集計（employee_master.json の変更を反映）
        recalculateDraft();
        data = getDraftRanking();

        // 差異レポートを生成
        const diffReport = generateMasterDiffReport(DRAFT_DATA_DIR);
        let warnings = result.warnings || [];
        if (diffReport.ok && diffReport.diffReportPath) {
          warnings.push(
            `差異レポート: ${path.basename(diffReport.diffReportPath)} を生成しました ` +
            `(未登録: ${diffReport.unregisteredCount}件, 部署不一致: ${diffReport.deptMismatchCount}件)`
          );
        }

        return res.json({
          ok: true,
          kind,
          label: target.label,
          filename: filename || null,
          warnings,
          message: `社員マスタを更新しました（更新: ${updateCount}件、削除: ${deleteCount}件）`,
          totalEmployees: data.totalEmployees,
          generatedAt: data.generatedAt,
        });
      } catch (err) {
        // 失敗時は一時ファイルを掃除
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) { /* noop */ }
        return res.status(500).json({ ok: false, errors: [`社員マスタの更新に失敗しました: ${err.message}`] });
      }
    }

    // その他の CSV: 通常の上書き処理
    fs.renameSync(tmpPath, target.path);

    // 4) 下書きキャッシュのみ更新（公開中の本番データは変更しない）
    data = reload('draft');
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
router.post('/admin/employee-master/update', (req, res) => {
  setNoCacheHeaders(res);
  try {
    const { empNo, targetType, outOfScopeReason, jochoKaten, projectStatuses = [], updatedAt: clientUpdatedAt } = req.body;

    // バリデーション
    if (!empNo) {
      return res.status(400).json({ ok: false, error: '社員番号が必要です' });
    }
    if (!['対象', '対象外'].includes(targetType)) {
      return res.status(400).json({ ok: false, error: '対象区分は「対象」または「対象外」である必要があります' });
    }
    if (jochoKaten !== undefined && (typeof jochoKaten !== 'number' || jochoKaten < -30 || jochoKaten > 30)) {
      return res.status(400).json({ ok: false, error: '上長加点は -30 ～ +30 の範囲で指定してください' });
    }

    // employee_master.json を読み込む
    const { loadEmployeeMaster } = require('../src/data/employeeMasterBuilder');
    const masterPath = path.join(DRAFT_DATA_DIR, 'employee_master.json');
    const master = loadEmployeeMaster(masterPath);

    // 楽観的ロック: クライアント側の updatedAt とサーバー側を比較
    if (clientUpdatedAt && master.updatedAt && master.updatedAt !== clientUpdatedAt) {
      console.warn(`[楽観的ロック] 競合検出: クライアント側 updatedAt (${clientUpdatedAt}) != サーバー側 (${master.updatedAt})`);
      return res.status(409).json({
        ok: false,
        error: '他の管理者が社員マスタを更新しました。最新の画面を読み直してください。',
        serverUpdatedAt: master.updatedAt,
      });
    }

    // 社員が存在するか確認
    if (!master.employees || !master.employees[empNo]) {
      return res.status(404).json({ ok: false, error: `社員番号 ${empNo} が見つかりません` });
    }

    // 社員情報を更新
    const emp = master.employees[empNo];
    const beforeTargetType = emp.target_type;

    emp.target_type = targetType;
    emp.out_of_scope_reason = targetType === '対象外' ? (outOfScopeReason || '') : '';
    if (jochoKaten !== undefined) {
      emp.jocho_katen = jochoKaten;
    }

    // employee_master のタイムスタンプを更新
    master.updatedAt = new Date().toISOString();

    // 一時ファイルに書き込み（原子性を確保）
    const tempPath = `${masterPath}.tmp`;
    try {
      fs.writeFileSync(tempPath, JSON.stringify(master, null, 2), 'utf-8');
      // 原子的に置換
      if (fs.existsSync(masterPath)) {
        fs.unlinkSync(masterPath);
      }
      fs.renameSync(tempPath, masterPath);
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
      throw new Error(`employee_master.json の保存に失敗: ${err.message}`);
    }

    console.log(`社員 ${empNo}（${emp.emp_name}）を更新: ${beforeTargetType} → ${targetType}`);

    // Step 2: 工番別ステータスを user_overrides.json に保存
    if (projectStatuses && projectStatuses.length > 0) {
      try {
        const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');
        let overrides = {};

        // 既存ファイルを読み込む
        if (fs.existsSync(overridesPath)) {
          try {
            const content = fs.readFileSync(overridesPath, 'utf-8');
            overrides = JSON.parse(content);
          } catch (err) {
            console.warn(`user_overrides.json の読み込みに失敗、新規作成します: ${err.message}`);
            overrides = {};
          }
        }

        // 社員の工番ステータスを初期化または更新
        if (!overrides[empNo]) {
          overrides[empNo] = {};
        }
        if (!overrides[empNo].projects) {
          overrides[empNo].projects = {};
        }

        // 各工番のステータスを保存
        projectStatuses.forEach((proj) => {
          overrides[empNo].projects[proj.workNo] = {
            isTarget: proj.isTarget,
            reason: proj.reason,
            updatedAt: new Date().toISOString(),
          };
        });

        // user_overrides.json を保存
        const tempOverridesPath = `${overridesPath}.tmp`;
        fs.writeFileSync(tempOverridesPath, JSON.stringify(overrides, null, 2), 'utf-8');
        if (fs.existsSync(overridesPath)) {
          fs.unlinkSync(overridesPath);
        }
        fs.renameSync(tempOverridesPath, overridesPath);

        console.log(`社員 ${empNo} の工番ステータス ${projectStatuses.length} 件を user_overrides.json に保存しました`);
      } catch (err) {
        console.error('工番ステータス保存エラー:', err);
        // 工番ステータス保存失敗はエラーとしない（employee_master 更新は成功しているため）
      }
    }

    // 再集計処理
    try {
      recalculateDraft();
      console.log(`下書きランキングを再集計しました`);
    } catch (recalcErr) {
      console.error('再集計エラー:', recalcErr);
      return res.status(500).json({ ok: false, error: `再集計に失敗しました: ${recalcErr.message}` });
    }

    res.json({
      ok: true,
      message: `社員 ${empNo}（${emp.emp_name}）を更新しました`,
      updatedAt: master.updatedAt,
      updated: {
        empNo,
        empName: emp.emp_name,
        targetType: emp.target_type,
        outOfScopeReason: emp.out_of_scope_reason,
        jochoKaten: emp.jocho_katen,
      },
    });
  } catch (err) {
    console.error('社員マスタ更新エラー:', err);
    res.status(500).json({ ok: false, error: `更新に失敗しました: ${err.message}` });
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

    console.log(`[POST /api/admin/masters/${type}] リクエストボディ:`, req.body);
    console.log(`[POST /api/admin/masters/${type}] items の型:`, typeof items, 'Array:', Array.isArray(items));

    // バリデーション: タイプチェック
    const validTypes = ['quality', 'scale', 'department', 'award'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ ok: false, error: `無効なマスタタイプです: ${type}` });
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

      console.log(`[部署マスタ保存] deptMasterPath: ${deptMasterPath}`);
      console.log(`[部署マスタ保存] ファイル存在: ${fs.existsSync(deptMasterPath)}`);

      const oldDepartment = fs.existsSync(deptMasterPath)
        ? JSON.parse(fs.readFileSync(deptMasterPath, 'utf8'))
        : { items: [] };

      console.log(`[部署マスタ保存] 既存部署数: ${oldDepartment.items ? oldDepartment.items.length : 0}`);
      console.log(`[部署マスタ保存] 新規部署数: ${items.length}`);

      validationResult = validateDepartmentMaster(items, {
        oldItems: oldDepartment.items || [],
        employeeMasterPath: path.join(DRAFT_DATA_DIR, 'employee_master.json'),
        extractDataPath: path.join(DRAFT_DATA_DIR, '抽出データ.csv'),
        checkDeletion: true,
      });
    } else if (type === 'award') {
      validationResult = validateAwardMaster(items);
    }

    console.log(`[${type}] バリデーション結果: ok=${validationResult.ok}, errors=${validationResult.errors.length}`);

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
          createdAt: q.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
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
          createdAt: s.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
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
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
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
        updatedAt: new Date().toISOString(),
        items: sortedItems.map(a => ({
          id: a.id,
          maxRank: a.maxRank === Infinity || a.maxRank === null ? null : a.maxRank,
          awardName: a.awardName,
          awardKey: a.awardKey,
          description: a.description || `${a.awardName}（順位上限: ${a.maxRank === Infinity || a.maxRank === null ? '以上' : a.maxRank}）`,
          createdAt: a.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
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

    console.log(`[${type}] ファイル保存先: ${filepath}`);
    console.log(`[${type}] 保存するJSON: ${JSON.stringify(masterjson).substring(0, 200)}...`);

    fs.writeFileSync(filepath, JSON.stringify(masterjson, null, 2), 'utf8');
    console.log(`✅ マスタ更新成功: ${filepath}`);

    // 下書きキャッシュを再読み込み
    try {
      recalculateDraft();
      console.log(`下書きランキングを再集計しました（マスタ変更: ${type}）`);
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

    // デバッグログ
    console.log('💾 POST /api/admin/awardee-info 受信:', {
      hasPhoto: !!photo,
      hasTitle: !!title,
      hasComments: !!comments,
      commentsArray: comments,
      commentsLength: comments?.length || 0
    });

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
          uploadedAt: new Date().toISOString()
        };
      }
    }

    // タイトルを更新
    if (title !== undefined) {
      if (title === null || title.trim() === '') {
        awardeeInfo.title = null;
      } else {
        awardeeInfo.title = {
          text: title,
          uploadedAt: new Date().toISOString()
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
          uploadedAt: new Date().toISOString()
        }));
    }

    // ファイル保存
    fs.writeFileSync(filepath, JSON.stringify(awardeeInfo, null, 2), 'utf8');
    console.log('✅ 受賞者情報を保存しました');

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
    console.log(`✅ 社員番号 ${employeeId} のコメントを削除しました`);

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
 * 工番別のデータ（対象/対象外、理由）を user_overrides.json に保存
 */
router.post('/admin/save-work-overrides', async (req, res) => {
  try {
    const { workNo, updates } = req.body;

    if (!workNo || !Array.isArray(updates)) {
      return res.status(400).json({ ok: false, error: '無効なリクエスト' });
    }

    const overridesPath = path.join(DRAFT_DATA_DIR, 'user_overrides.json');
    let overrides = {};

    if (fs.existsSync(overridesPath)) {
      const content = fs.readFileSync(overridesPath, 'utf-8');
      overrides = JSON.parse(content);
    }

    updates.forEach(({ empId, isTarget, reason }) => {
      if (!overrides[empId]) {
        overrides[empId] = { projectStatuses: [] };
      }
      if (!overrides[empId].projectStatuses) {
        overrides[empId].projectStatuses = [];
      }

      const existing = overrides[empId].projectStatuses.find(p => p.workNo === workNo);
      if (existing) {
        existing.isTarget = isTarget;
        existing.reason = reason;
      } else {
        overrides[empId].projectStatuses.push({ workNo, isTarget, reason });
      }
    });

    fs.writeFileSync(overridesPath, JSON.stringify(overrides, null, 2));
    console.log(`[draft] 工番 ${workNo} のオーバーライドを保存しました`);

    // 再集計を実行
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
    const extractPath = paths.data;
    const extractAllPath = paths.extractAll;

    const extractResult = fs.existsSync(extractPath)
      ? await loadCsvObjects(extractPath)
      : { headers: [], records: [] };
    const extractAllResult = fs.existsSync(extractAllPath)
      ? await loadCsvObjects(extractAllPath)
      : { headers: [], records: [] };

    const extractData = extractResult.records || [];
    const extractAllData = extractAllResult.records || [];

    const workInfoFromAll = extractAllData.find(row => String(row.工番).trim() === String(workNo).trim());
    if (!workInfoFromAll) {
      return res.status(404).json({ ok: false, error: '工番が見つかりません' });
    }

    // 社内投資を計算して追加
    const 工番別合計時間 = parseFloat(String(workInfoFromAll.工番別合計時間 || '').replace(/,/g, '')) || 0;
    const 売上 = parseFloat(String(workInfoFromAll['売上(進行基準収益含む)'] || '').replace(/,/g, '')) || 0;
    const 社内投資 = workInfoFromAll.工番収支区分 === '25' ? (工番別合計時間 * 3600) : 0;
    const enrichedWorkInfo = {
      ...workInfoFromAll,
      売上,
      工番別合計時間,
      社内投資,
    };

    const workRecords = extractData.filter(row => String(row.工番).trim() === String(workNo).trim());

    setNoCacheHeaders(res);
    res.json({ ok: true, data: { workInfo: enrichedWorkInfo, records: workRecords } });
  } catch (err) {
    console.error('工番詳細取得エラー:', err);
    res.status(500).json({ ok: false, error: `工番詳細の取得に失敗しました: ${err.message}` });
  }
});

/**
 * GET /api/admin/works-list
 * 工番情報の一覧を取得（draft版）
 * Query: workNo（前方一致）, workName（あいまい）, noPeriod（対工期未入力）, includeAll（ALL由来）
 */
router.get('/admin/works-list', async (req, res) => {
  try {
    const paths = getCsvPaths('draft');
    const extractPath = paths.data;
    const extractAllPath = paths.extractAll;

    const { workNo = '', workName = '', noPeriod = 'false', includeAll = 'false' } = req.query;
    const checkNoPeriod = noPeriod === 'true';
    const checkIncludeAll = includeAll === 'true';

    const extractResult = fs.existsSync(extractPath)
      ? await loadCsvObjects(extractPath)
      : { headers: [], records: [] };
    const extractAllResult = fs.existsSync(extractAllPath)
      ? await loadCsvObjects(extractAllPath)
      : { headers: [], records: [] };

    const extractData = extractResult.records || [];
    const extractAllData = extractAllResult.records || [];

    const csvWorkNos = new Set(extractData.map(row => String(row.工番 || '').trim()).filter(Boolean));

    // 工番別に最初のレコード情報を抽出
    const workNoMap = new Map();
    extractAllData.forEach(row => {
      const no = String(row.工番 || '').trim();
      if (no && !workNoMap.has(no)) {
        const 工番別合計時間 = parseFloat(String(row.工番別合計時間 || '').replace(/,/g, '')) || 0;
        const 売上 = parseFloat(String(row['売上(進行基準収益含む)'] || '').replace(/,/g, '')) || 0;
        const 社内投資 = row.工番収支区分 === '25' ? (工番別合計時間 * 3600) : 0;
        workNoMap.set(no, {
          工番: no,
          工番名: String(row.工番名 || '').trim(),
          工番収支区分: row.工番収支区分,
          工番収支区分名: String(row.工番収支区分名 || '').trim(),
          売上,
          工番別合計時間,
          社内投資,
        });
      }
    });

    // 対工期チェック用マップ（抽出データ.csv）
    const hasNoPeriodMap = new Map();
    extractData.forEach(row => {
      const no = String(row.工番 || '').trim();
      const 対工期 = String(row.対工期 || '').trim();
      const 対象FLG = String(row.対象FLG || '').trim();
      if (no && 対象FLG === '1' && !対工期) {
        if (!hasNoPeriodMap.has(no)) {
          hasNoPeriodMap.set(no, true);
        }
      }
    });

    // 社員数カウント
    const empCountMap = new Map();
    extractData.forEach(row => {
      const no = String(row.工番 || '').trim();
      const empId = String(row.社員番号 || '').trim();
      if (no && empId) {
        if (!empCountMap.has(no)) {
          empCountMap.set(no, new Set());
        }
        empCountMap.get(no).add(empId);
      }
    });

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

    results.sort((a, b) => a.工番.localeCompare(b.工番));

    results = results.map(w => ({
      ...w,
      社員数: empCountMap.get(w.工番)?.size || 0,
    }));

    setNoCacheHeaders(res);
    res.json({ ok: true, data: results });
  } catch (err) {
    console.error('工番リスト取得エラー:', err);
    res.status(500).json({ ok: false, error: `工番リストの取得に失敗しました: ${err.message}` });
  }
});

module.exports = router;
