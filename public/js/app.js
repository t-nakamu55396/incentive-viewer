'use strict';

/**
 * 開発インセンティブ ランキング画面 フロント
 * /api/ranking を取得し、表彰台（トップ3）＋全ランキング表を描画する。
 * 各指標（品質/生産性/収益力/合計）にマウスオーバーで、マスタ基準を交えた
 * 算出理由のツールチップを表示する。
 */

// 【v7.2.9修復】アーカイブ表示時の period パラメータを保持（タブ切り替え後も period を維持）
let currentPeriodKey = null;

// メダルごとの見た目設定（1〜3位）
const MEDALS = {
  1: { grad: 'bg-grad-gold', label: '1st', glow: '' },
  2: { grad: 'bg-grad-silver', label: '2nd', glow: '' },
  3: { grad: 'bg-grad-bronze', label: '3rd', glow: '' },
};

// 賞キーごとの見た目（クラスはinput.cssの.award-*に対応 / アイコンは絵文字）
const AWARDS = {
  top: { cls: 'award-top', icon: '👑', label: 'トップ賞' },
  gold: { cls: 'award-gold', icon: '🥇', label: '金賞' },
  silver: { cls: 'award-silver', icon: '🥈', label: '銀賞' },
  bronze: { cls: 'award-bronze', icon: '🥉', label: '銅賞' },
  expect: { cls: 'award-expect', icon: '✨', label: '期待賞' },
  none: { cls: 'award-none', icon: '', label: '支給無し' },
};

/** 賞バッジのHTMLを返す。large=表彰台用 / xl=1位用のさらに大きめサイズ。 */
function awardBadge(row, large = false, xl = false) {
  const a = AWARDS[row.賞キー] || AWARDS.none;
  const label = row.賞 || a.label;
  const icon = a.icon ? `<span aria-hidden="true">${a.icon}</span>` : '';
  const size = xl ? ' award-badge-xl' : large ? ' award-badge-lg' : '';
  return `<span class="award-badge ${a.cls}${size}">${icon}${escapeHtml(label)}</span>`;
}

// ===== JST 時刻ヘルパー =====
// 保存・送信する時刻は日本時間（+09:00）で作る（src/utils/jst.js の getNowJst と同じ表記）
function getNowJstIso() {
  const jst = new Date(Date.now() + 9 * 3600000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${jst.getUTCFullYear()}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())}` +
    `T${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}:${pad(jst.getUTCSeconds())}` +
    `.${pad(jst.getUTCMilliseconds(), 3)}+09:00`
  );
}

// ===== 整形ヘルパー =====
const fmt2 =(n) => {
  if (n == null) return '—';
  const num = Number(n);
  return Number.isNaN(num) ? '—' : num.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const fmtPt = (n) => {
  if (n == null) return '—';
  const num = Number(n);
  return Number.isNaN(num) ? '—' : num.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
};
const fmtPct = (n) => {
  if (n == null) return '—';
  const num = Number(n);
  return Number.isNaN(num) ? '—' : `${num.toFixed(2)}%`;
};
const fmtYen = (n) => {
  if (n == null) return '—';
  const num = Number(n);
  return Number.isNaN(num) ? '—' : `${num.toLocaleString('ja-JP')}円`;
};
const fmtHours = (n) => {
  if (n == null) return '—';
  const num = Number(n);
  return Number.isNaN(num) ? '—' : `${num.toLocaleString('ja-JP', { maximumFractionDigits: 2 })}`;
};

document.addEventListener('DOMContentLoaded', async () => {
  await initAdminMode();
  init();
});

// 現在の対象者総数（タイトル下メタの再描画に使う）
let currentTotal = 0;

// ===== テーブルソート状態管理 =====
const tableSort = {
  employee: { key: null, ascending: true },      // 社員情報検索
  work: { key: null, ascending: true },          // 工番情報検索
  inspection: { key: null, ascending: true },    // 明細検証一覧
};

// ===== アクセス制御・管理者モード =====
let isAdminMode = false;

/**
 * 管理者キーをサーバーで検証する。
 * @param {string} key - 入力された管理者キー
 * @returns {Promise<boolean>} 一致すれば true（ネットワークエラーは false）
 */
async function verifyAdminKey(key) {
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    return res.ok;
  } catch (err) {
    console.error('[Admin Auth] 検証エラー:', err);
    return false;
  }
}

/**
 * 管理者モードを初期化する（起動時に一度だけ await する）。
 * 管理者キーはブラウザに配らず、判定はすべてサーバーの /api/auth/verify で行う。
 * 1) URL の ?mode=admin&key=<キー> があれば検証し、一致すれば管理者モードにする
 * 2) なければ、セッションに保存されたキーを検証し、一致すれば管理者モードを継続する
 * 3) どちらにも該当しなければ一般モードにする
 * URL の key は、検証の前に必ず URL から消す（履歴に残さない）。
 */
async function initAdminMode() {
  const params = new URLSearchParams(window.location.search);
  const urlKey = params.get('key');
  const mode = params.get('mode');

  // URL から key を消去する（セキュリティ・履歴対策）
  if (params.has('key')) {
    params.delete('key');
    const search = params.toString();
    window.history.replaceState({}, document.title, search ? `${window.location.pathname}?${search}` : window.location.pathname);
  }

  let verified = false;
  if (mode === 'admin' && urlKey) {
    verified = await verifyAdminKey(urlKey);
    if (verified) sessionStorage.setItem('adminToken', urlKey);
  } else if (sessionStorage.getItem('adminMode') === 'true') {
    const storedToken = sessionStorage.getItem('adminToken');
    verified = !!storedToken && await verifyAdminKey(storedToken);
  }

  isAdminMode = verified;
  if (isAdminMode) {
    sessionStorage.setItem('adminMode', 'true');
  } else {
    sessionStorage.removeItem('adminMode');
    sessionStorage.removeItem('adminToken');
  }

}

/**
 * 管理者API呼び出し用 fetch wrapper
 * 自動的に x-admin-token ヘッダーを付与
 * POSTリクエストの場合は Content-Type: application/json を自動設定
 */
async function adminFetch(url, options = {}) {
  const token = sessionStorage.getItem('adminToken');
  const headers = options.headers || {};

  // 管理者トークンをヘッダーに付与
  if (token) {
    headers['x-admin-token'] = token;
  }

  // POST/PUT リクエストの場合は Content-Type を自動設定（明示的に設定されていない場合）
  if ((options.method === 'POST' || options.method === 'PUT') && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  // リトライは冪等な GET/HEAD のみ（最大3回、指数バックオフ）
  // POST/PUT（取込・公開・期の締め等）は、通信が切れても処理が完了している可能性があるため再送しない
  const method = (options.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const maxRetries = isIdempotent ? 3 : 1;
  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, { ...options, headers });
      return response;
    } catch (error) {
      lastError = error;
      // ネットワークエラー（接続リセット等）のみリトライ
      const isNetworkError = error.message.includes('Failed to fetch') ||
                             error.message.includes('ERR_CONNECTION_RESET') ||
                             error.message.includes('ERR_NETWORK');
      if (!isNetworkError || attempt === maxRetries) {
        throw error;
      }
      // 指数バックオフで待機（1秒 → 2秒 → 4秒）
      const waitMs = Math.pow(2, attempt - 1) * 1000;
      console.warn(`[adminFetch] リトライ ${attempt}/${maxRetries}、${waitMs}ms 後に再試行...`, error);
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

async function init() {
  initTooltip();
  initSidebar();
  initAdmin();
  initConfigForm();
  initAdminSubNav();
  initDataSearch();
  initEditModal();
  initPrintButton();
  initPublishButton();
  try {
    // 【v5.4.0】URL パラメータ ?period=... をチェック
    const urlParams = new URLSearchParams(window.location.search);
    const periodKey = urlParams.get('period');

    // 【v7.2.9修復】グローバル変数に保存（タブ切り替え後も period を維持）
    currentPeriodKey = periodKey;

    // 【v7.3.x修復】currentPeriodKey を設定してから renderRules() を呼ぶ（アーカイブ対応）
    await renderRules(); // API からルール定義を取得して描画

    // 管理者モードと一般モード＋アーカイブ表示の分岐
    let apiUrl;
    if (isAdminMode) {
      apiUrl = '/api/admin/draft-data';
    } else if (periodKey) {
      apiUrl = `/api/ranking?period=${encodeURIComponent(periodKey)}`;
    } else {
      apiUrl = '/api/ranking';
    }

    const res = isAdminMode ? await adminFetch(apiUrl) : await fetch(apiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    // アーカイブ表示時にバッジを表示
    if (periodKey && data.periodLabel) {
      showArchiveViewBadge(data.periodLabel, periodKey);
    }

    await render(data);
  } catch (err) {
    document.getElementById('meta').textContent = 'データの取得に失敗しました: ' + err.message;
  }

  // ウィンドウリサイズ時にテーブルに合わせてサマリー幅を再調整
  window.addEventListener('resize', () => {
    requestAnimationFrame(alignSummaryToTableColumns);
  });

  // 【v6.0.0】sessionStorage からタブ情報を復元（保存後のタブ切り替え）
  const savedTab = sessionStorage.getItem('activeTab');
  if (savedTab) {
    switchView(savedTab);
    sessionStorage.removeItem('activeTab'); // 一度だけ使用

    // 管理タブであれば、保存された検索条件で検索結果を再表示
    if (savedTab === 'admin') {
      // 【v7.2.9】サブタブも復元（新期処理完了後のCSV取込タブ切り替え等）
      const savedSubTab = sessionStorage.getItem('activeSubTab');
      if (savedSubTab) {
        activateAdminSubTab(savedSubTab);
        sessionStorage.removeItem('activeSubTab'); // 一度だけ使用
      }

      const savedSearchConditions = sessionStorage.getItem('searchConditions');
      if (savedSearchConditions) {
        try {
          const conditions = JSON.parse(savedSearchConditions);
          // 検索フォームに条件を入力
          if (conditions.deptCd) document.getElementById('search-dept-cd').value = conditions.deptCd;
          if (conditions.empId) document.getElementById('search-emp-id').value = conditions.empId;
          if (conditions.empName) document.getElementById('search-emp-name').value = conditions.empName;
          if (conditions.targetType) document.getElementById('search-target-type').value = conditions.targetType;

          // 検索実行
          performSearch();
          sessionStorage.removeItem('searchConditions'); // 一度だけ使用
        } catch (err) {
          console.warn('検索条件の復元に失敗:', err);
        }
      }
    }
  }
}

/** 保存済みの表示設定（タイトル・集計期間）を画面最上部に反映する。 */
function applyDisplayConfig(cfg) {
  cfg = cfg || {};
  if (cfg.title) document.getElementById('page-title').textContent = cfg.title;
  const meta = document.getElementById('meta');
  const period = cfg.periodLabel ? `集計期間：${cfg.periodLabel}` : '';
  meta.textContent = [period, `対象 ${currentTotal} 名`].filter(Boolean).join('　|　');
}

async function render(data) {
  // 【修復】「読み込み中...」表示を非表示にする
  const metaEl = document.getElementById('meta');
  if (metaEl) metaEl.textContent = '';

  // 【v7.2.8】CSV 不在時の警告バナーを表示
  if (data.warning && isAdminMode) {
    const adminViewImport = document.getElementById('admin-view-import');
    if (adminViewImport) {
      // 既存の警告バナーを削除
      const existingBanner = adminViewImport.querySelector('.csv-missing-warning-banner');
      if (existingBanner) existingBanner.remove();

      // 新しい警告バナーを作成
      const banner = document.createElement('div');
      banner.className = 'csv-missing-warning-banner bg-amber-50 border-2 border-amber-400 rounded-lg p-4 mb-4 flex items-start gap-3';
      banner.innerHTML = `
        <span class="text-2xl">⚠️</span>
        <div class="flex-1">
          <p class="font-semibold text-amber-900">${data.warning.message}</p>
          <p class="text-sm text-amber-800 mt-2">${data.warning.instruction}</p>
        </div>
        <button class="text-amber-600 hover:text-amber-900 font-bold" onclick="this.parentElement.remove()">✕</button>
      `;
      adminViewImport.insertBefore(banner, adminViewImport.firstChild);
    }
  } else if (isAdminMode && !data.warning) {
    // 【v7.2.8】警告がない場合、既存バナーを削除（CSV アップロード成功時）
    const adminViewImport = document.getElementById('admin-view-import');
    if (adminViewImport) {
      const existingBanner = adminViewImport.querySelector('.csv-missing-warning-banner');
      if (existingBanner) {
        existingBanner.remove();
      }
    }
  }

  const ranking = data.ranking || [];
  // 一覧表示される有効な対象者の総数（対象外者は除外済み・FLG0表示者も算入）
  currentTotal = data.totalEmployees ?? ranking.length;

  // タイトル・集計期間（管理画面から保存された設定を動的に表示）
  applyDisplayConfig(data.config || {});

  // top3 を固定参照（受賞者情報コメント設定用）
  const top3 = ranking.slice(0, 3);

  // 【修復2/2】過去分アーカイブ表示時は最新APIを呼び出さず、スナップショットデータを優先表示
  if (data.awardeeInfo) {
    // スナップショット内の受賞者情報（写真・タイトル帯・コメント）を直接使用
    applyAwardeeInfoToDisplay(data.awardeeInfo, top3);
  } else {
    // 通常時は最新の受賞者情報APIから取得
    await renderAwardeeInfoDisplay(top3);
  }

  // コメント設定完了後に表彰台を描画
  renderPodium(top3);
  renderTable(ranking);
  renderRankingSummary(ranking, data.excludedEmployeesCount || 0);
  renderDepartments(data.departments || [], currentTotal);
  renderCriteria((data.masters || {}).quality || [], (data.masters || {}).scale || []);
}

/**
 * 【修復2/2】受賞者情報をスナップショットから直接画面に反映。
 * アーカイブ表示時に最新APIの呼び出しを回避する。
 */
function applyAwardeeInfoToDisplay(awardeeInfo, top3) {
  const heroBanner = document.getElementById('hero-banner');
  const heroDefault = document.getElementById('hero-default');
  const heroCustom = document.getElementById('hero-custom');
  const heroPhoto = document.getElementById('hero-photo');
  const heroTextContainer = document.getElementById('hero-text-container');

  // 写真またはタイトルのいずれかがある場合のみ hero-banner を表示
  if (awardeeInfo.photo || awardeeInfo.title) {
    if (awardeeInfo.photo) {
      if (heroPhoto) {
        // 純粋な Base64 を Data URL 形式に変換
        heroPhoto.src = 'data:image/png;base64,' + awardeeInfo.photo.base64;
        heroPhoto.classList.remove('hidden');
      }
      // 写真がある場合は負のマージンを適用
      if (heroTextContainer) heroTextContainer.style.marginTop = '-2.25rem';
    } else {
      // 写真がない場合は画像要素を非表示に、マージンをリセット
      if (heroPhoto) heroPhoto.classList.add('hidden');
      if (heroTextContainer) heroTextContainer.style.marginTop = '0';
    }
    if (awardeeInfo.title && awardeeInfo.title.text) {
      const titleEl = document.getElementById('hero-text');
      if (titleEl) {
        // 改行を <br> に変換
        const textWithBreaks = awardeeInfo.title.text.replace(/\r\n|\n/g, '<br>');
        titleEl.innerHTML = textWithBreaks;
        // タイトルテキストがある場合のみコンテナを表示
        if (heroTextContainer) heroTextContainer.classList.remove('hidden');
      }
    } else {
      // タイトルテキストがない場合はコンテナを非表示に
      if (heroTextContainer) heroTextContainer.classList.add('hidden');
    }

    // デフォルトを非表示、カスタムを表示、hero-banner 全体を表示
    if (heroDefault) heroDefault.classList.add('hidden');
    if (heroCustom) heroCustom.classList.remove('hidden');
    if (heroBanner) heroBanner.classList.remove('hidden');
  } else {
    // 未設定時は hero-banner 全体を非表示にする
    if (heroBanner) heroBanner.classList.add('hidden');
  }

  // 表彰台にコメントを反映（top3 の受賞者コメント）
  if (awardeeInfo.comments && awardeeInfo.comments.length > 0 && top3 && top3.length > 0) {
    top3.forEach(emp => {
      // 社員番号フィールド（両方対応）
      const empId = emp.employeeId || emp['社員番号'];
      if (empId) {
        const comment = awardeeInfo.comments.find(c => c.employeeId === empId);
        if (comment) {
          emp.awardeeComment = comment.comment;
        }
      }
    });
  }
}

// ===== サイドメニュー / ビュー切替 =====
function initSidebar() {
  const aside = document.getElementById('side-index');

  // 管理タブの表示/非表示を制御（デフォルトは hidden ）
  const adminTabBtn = document.querySelector('[data-view="admin"]');
  if (adminTabBtn && isAdminMode) {
    adminTabBtn.classList.remove('hidden');
  }

  document.querySelectorAll('.index-tab[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  // タブ選択後はボタンにフォーカスが残り focus-within で開いたままになるため、
  // メニューからマウスが外れた（mouseleave）時点で内部のフォーカスを解除し、即座に縮小する。
  if (aside) {
    aside.addEventListener('mouseleave', () => {
      const active = document.activeElement;
      if (active && aside.contains(active) && typeof active.blur === 'function') {
        active.blur();
      }
    });
  }
}

/** PDF出力ボタンの初期化 */
function initPrintButton() {
  const printBtn = document.getElementById('print-ranking-btn');
  if (printBtn) {
    printBtn.addEventListener('click', () => {
      window.print();
    });
  }
}

/** 本番公開ボタンの初期化 */
function initPublishButton() {
  // 【統一実装】統一の公開ボタン（データ管理タイトル右端）
  const publishBtn = document.getElementById('unified-publish-btn');
  if (!publishBtn) return;

  publishBtn.addEventListener('click', async () => {
    // 確認ダイアログ
    const confirmed = confirm(
      '現在一般公開中のデータが上書きされます。\nよろしいですか？'
    );
    if (!confirmed) return;

    publishBtn.disabled = true;
    try {
      const res = await adminFetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        alert('❌ 公開に失敗しました: ' + (data.error || '不明なエラー'));
        return;
      }

      alert('✅ 本番公開が完了しました！\n公開対象社員数: ' + data.totalEmployees + ' 名');

      // 一般ユーザーの画面を最新化
      await refreshData();

      // 管理画面の「現在本番公開中の設定」を更新
      try {
        const cfg = await adminFetch('/api/admin/config').then(res => res.ok ? res.json() : null);
        if (cfg) {
          const titleText = String(cfg.title || '').trim();
          const termMatch = titleText.match(/(\d+)期/);
          const quarterMatch = titleText.match(/(第[1-4]四半期|上期|下期|通期)/);

          const termEl = document.getElementById('public-cfg-term');
          const quarterEl = document.getElementById('public-cfg-quarter');
          if (termMatch && termEl) termEl.textContent = `${termMatch[1]}期`;
          if (quarterMatch && quarterEl) quarterEl.textContent = quarterMatch[1];

          const titleEl = document.getElementById('public-cfg-title');
          if (titleEl) titleEl.textContent = titleText || '-';

          const periodText = String(cfg.periodLabel || '').trim();
          const periodEl = document.getElementById('public-cfg-period');
          if (periodEl) periodEl.textContent = periodText || '-';

          const updatedEl = document.getElementById('public-cfg-updated');
          if (updatedEl) {
            const updatedAt = cfg.updatedAt || getNowJstIso();
            const date = new Date(updatedAt);
            updatedEl.textContent = date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
          }
        }
      } catch (e) {
        console.warn('本番設定の更新に失敗:', e.message);
      }
    } catch (err) {
      const cfgAlert = document.getElementById('cfg-alert');
      showAlert(cfgAlert, 'error', '<b>公開処理中にエラーが発生しました。</b>', [escapeHtml(err.message)]);
    } finally {
      publishBtn.disabled = false;
    }
  });
}

// 切替可能なビュー（data-view → 要素ID）
const VIEW_IDS = {
  ranking: 'view-ranking',
  departments: 'view-departments',
  rules: 'view-rules',
  admin: 'view-admin',
};

/** メインコンテンツのビューを切り替える（フェード/スライドイン付き）。 */
function switchView(view) {
  const target = document.getElementById(VIEW_IDS[view] || 'view-ranking');
  if (!target) return;
  document.querySelectorAll('.view').forEach((el) => {
    if (el !== target) el.classList.add('hidden');
  });
  target.classList.remove('hidden');
  // アニメーションを再生（クラス付け直し）
  target.classList.remove('animate-fade-in-up');
  void target.offsetWidth; // reflow
  target.classList.add('animate-fade-in-up');

  // アクティブなタブを強調
  document.querySelectorAll('.index-tab').forEach((btn) =>
    btn.classList.toggle('index-tab-active', btn.dataset.view === view)
  );

  // 画面切り替え時のスクロール位置をトップにリセット
  window.scrollTo(0, 0);

  // 管理者モード時は常に下書きデータを表示
  // ランキング、部署集計タブでも下書きデータを取得
  if (isAdminMode && (view === 'admin' || view === 'ranking' || view === 'departments')) {
    refreshDraftData().catch(err => console.error('下書きデータ読み込みエラー:', err));
  }
  // 一般モード時はルール以外では本番データを表示
  else if (!isAdminMode && (view === 'ranking' || view === 'departments')) {
    refreshData().catch(err => console.error('本番データ読み込みエラー:', err));
  }
}

// ===== 部署別ダッシュボード =====
const fmtInt = (n) => Number(n || 0).toLocaleString('ja-JP');
const fmtRatio = (n) => `${Number(n || 0).toFixed(1)}%`;

/**
 * SVG バーチャート（横棒グラフ）を生成する。
 * @param {string} title グラフのタイトル
 * @param {Array<{name: string, value: number}>} data 棒グラフのデータ
 * @param {string} barColor 棒の色（Tailwind の bg-* クラスから変換したカラーコード）
 * @param {string} unit 単位（"人" または "%"）
 * @param {string} chartId 一意なチャート識別子（ツールチップ分離用）
 */
function generateBarChart(title, data, barColor, unit, chartId) {
  if (!data || !data.length) return '';

  // ゼロ除算ガード：maxValue が 0 の場合は 1 に設定
  const maxValue = Math.max(...data.map(d => d.value)) || 1;
  const barHeight = 36;
  const margin = { top: 40, right: 80, bottom: 30, left: 150 };
  const height = data.length * barHeight + margin.top + margin.bottom;
  const width = 700;
  const chartWidth = width - margin.left - margin.right;

  // グリッドライン
  let gridLines = '';
  const gridSteps = 5;
  for (let i = 0; i <= gridSteps; i++) {
    const x = margin.left + (i / gridSteps) * chartWidth;
    const value = (i / gridSteps) * maxValue;
    gridLines += `
      <line x1="${x}" y1="${margin.top}" x2="${x}" y2="${height - margin.bottom}" stroke="#e2e8f0" stroke-width="1" />
      <text x="${x}" y="${height - margin.bottom + 18}" font-size="11" text-anchor="middle" fill="#94a3b8">${fmtInt(Math.round(value))}</text>`;
  }

  // 棒グラフ（一意のクラスで分離）
  const bars = data
    .map((d, i) => {
      const barWidth = (d.value / maxValue) * chartWidth;
      const y = margin.top + i * barHeight + 10;
      const labelX = margin.left - 12;
      const valueX = margin.left + barWidth + 8;

      return `
        <g class="dept-bar-group dept-bar-group-${chartId}" data-dept="${escapeHtml(d.name)}" data-value="${d.value}">
          <rect x="${margin.left}" y="${y}" width="${barWidth}" height="26" fill="${barColor}" rx="4"
            class="transition-all hover:brightness-110 cursor-pointer" style="filter: drop-shadow(0 2px 4px rgba(245,197,24,0.1));" />
          <text x="${labelX}" y="${y + 16}" font-size="13" font-weight="500" text-anchor="end" fill="#475569">${escapeHtml(d.name.substring(0, 10))}</text>
          <text x="${margin.left + barWidth + 10}" y="${y + 16}" font-size="13" font-weight="bold" fill="#1e293b">${fmtInt(d.value)}${unit}</text>
        </g>`;
    })
    .join('');

  return `
    <div class="relative glass-card p-6 animate-fade-in-up" data-chart-id="${chartId}">
      <h3 class="mb-1 text-base font-bold text-slate-900">${escapeHtml(title)}</h3>
      <p class="mb-4 text-xs text-slate-500">部署ごとの状況を比較できます</p>
      <svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" class="w-full" style="max-width: 100%; height: auto; overflow: visible;">
        <!-- グリッドライン背景 -->
        ${gridLines}
        <!-- 軸ライン -->
        <line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${height - margin.bottom}" stroke="#cbd5e1" stroke-width="2" />
        <line x1="${margin.left}" y1="${height - margin.bottom}" x2="${width - margin.right}" y2="${height - margin.bottom}" stroke="#cbd5e1" stroke-width="2" />
        <!-- 棒グラフ -->
        ${bars}
      </svg>
    </div>`;
}

/**
 * 部署別集計を表形式で描画する。
 */
function renderDepartments(departments, total) {
  const chartsContainer = document.getElementById('dept-charts');
  const tableBody = document.getElementById('dept-table-body');
  const awardDetailBody = document.getElementById('award-detail-table-body');

  if (!chartsContainer || !tableBody) return;

  chartsContainer.innerHTML = '';
  tableBody.innerHTML = '';
  if (awardDetailBody) awardDetailBody.innerHTML = '';

  if (!departments || !departments.length) {
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-slate-500">データがありません</td></tr>';
    if (awardDetailBody) awardDetailBody.innerHTML = '<tr><td colspan="8" class="px-6 py-4 text-center text-slate-500">データがありません</td></tr>';
    return;
  }

  // グラフ用データ準備
  const chartData1 = departments.map(d => ({
    name: d.部署名,
    value: d.受賞者数,
  }));

  const chartData2 = departments.map(d => ({
    name: d.部署名,
    value: d.受賞者比率,
  }));

  // グラフを描画（chartId を一意に指定）
  const chart1Html = generateBarChart('部署別 受賞者数の比較', chartData1, '#10b981', '人', 'awards');
  const chart2Html = generateBarChart('部署別 受賞比率（%）の比較', chartData2, '#f59e0b', '%', 'ratio');
  chartsContainer.innerHTML = chart1Html + chart2Html;

  // グラフのツールチップ機能を有効化（クリック時に表示）
  attachChartTooltips(departments, 'awards');
  attachChartTooltips(departments, 'ratio');

  // 表形式でデータを描画
  departments.forEach((d, i) => {
    const tr = document.createElement('tr');
    tr.className = 'animate-fade-in-up transition-all hover:bg-gradient-to-r hover:from-amber-50/50 hover:to-transparent';
    tr.style.animationDelay = `${Math.min(i * 0.05, 0.5)}s`;

    tr.innerHTML = `
      <td class="px-6 py-4 font-medium text-slate-900">
        <span class="inline-block rounded-md bg-slate-200/60 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-700 mr-2">${escapeHtml(d.部署CD)}</span>
        <span class="font-semibold">${escapeHtml(d.部署名)}</span>
      </td>
      <td class="px-6 py-4 text-right tabular-nums font-semibold text-slate-700">${fmtInt(d.対象人数)}</td>
      <td class="px-6 py-4 text-right tabular-nums font-bold text-emerald-600">${fmtInt(d.受賞者数)}</td>
      <td class="px-6 py-4 text-center tabular-nums text-slate-700 font-medium">${fmtInt(d.受賞者数)}<span class="text-slate-400 font-normal"> / </span>${fmtInt(d.対象人数)}</td>
      <td class="px-6 py-4 text-right tabular-nums">
        <span class="inline-block rounded-lg bg-sky-100 text-sky-700 px-3 py-1 font-bold text-sm">${fmtRatio(d.受賞者比率)}</span>
      </td>
      <td class="px-6 py-4 text-right tabular-nums">
        <span class="inline-block rounded-lg bg-amber-100 text-amber-700 px-3 py-1 font-bold text-sm">${fmtRatio(d.部署全体比率)}</span>
      </td>
    `;
    tableBody.appendChild(tr);
  });

  // 合計行を追加
  const totalRow = createTotalRow(departments);
  tableBody.appendChild(totalRow);

  // 賞別・部署内訳詳細テーブルを描画
  if (awardDetailBody) {
    renderAwardDetailTable(departments, awardDetailBody);
  }
}

/**
 * セルの人数に応じて背景色クラスを返す。
 * @param {*} count 人数（文字列・数値混在の可能性を考慮）
 * @param {boolean} isNoneColumn 支給無し列かどうか
 * @returns {string} Tailwindのクラス名文字列
 */
function getCellBgClass(count, isNoneColumn) {
  // 数値への厳格なキャスト（型変換）
  const numCount = Number(count) || 0;

  // 支給無し列はヒートマップを適用しない
  if (isNoneColumn) {
    return numCount === 0 ? 'text-slate-200' : 'text-slate-700';
  }

  // 受賞者セルのヒートマップ（0 → 1-3 → 4-9 → 10+）
  if (numCount === 0) {
    return 'text-slate-200';
  } else if (numCount >= 10) {
    return 'bg-blue-100/70 text-slate-900 font-semibold';
  } else if (numCount >= 4) {
    return 'bg-blue-50 text-slate-800 font-semibold';
  } else if (numCount >= 1) {
    return 'bg-blue-50/50 text-slate-700 font-semibold';
  }
  return '';
}

/**
 * 賞別・部署内訳詳細テーブルを描画する。
 * @param {Array<Object>} departments 部署別データの配列
 * @param {HTMLTableSectionElement} tbody テーブルボディ要素
 */
function renderAwardDetailTable(departments, tbody) {
  if (!departments || !departments.length) return;

  // 支給無し（'none'）を除外
  const AWARD_KEYS = ['top', 'gold', 'silver', 'bronze', 'expect'];

  // 部署ごとに行を生成
  departments.forEach((d, i) => {
    const tr = document.createElement('tr');
    // ゼブラ柄（奇数・偶数で背景色を明示的に指定）+ ホバー効果
    const isEven = i % 2 === 0;
    const bgColor = isEven ? 'bg-slate-50/40' : 'bg-white';
    tr.className = `animate-fade-in-up transition-colors ${bgColor} hover:bg-blue-50/30`;
    tr.style.animationDelay = `${Math.min(i * 0.05, 0.5)}s`;

    // 部署名セル
    let html = `
      <td class="px-6 py-4 font-medium text-slate-900">
        <span class="inline-block rounded-md bg-slate-200/60 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-700 mr-2">${escapeHtml(d.部署CD)}</span>
        <span class="font-semibold">${escapeHtml(d.部署名)}</span>
      </td>`;

    // 各賞ごとのカウントセル（受賞者（トップ〜期待賞）のみ）
    let deptTotal = 0;
    for (let keyIdx = 0; keyIdx < AWARD_KEYS.length; keyIdx++) {
      const key = AWARD_KEYS[keyIdx];
      const count = Number(d.賞 && d.賞[key] ? d.賞[key] : 0);
      deptTotal += count;

      const bgClass = getCellBgClass(count, false);
      const cellClass = `px-6 py-4 text-center tabular-nums ${bgClass}`;

      html += `<td class="${cellClass}">${fmtInt(count)}</td>`;
    }

    // 合計セル（部署内の全賞合計）
    html += `<td class="px-6 py-4 text-center tabular-nums font-bold text-emerald-600">${fmtInt(deptTotal)}</td>`;
    html += '</tr>';

    tr.innerHTML = html;
    tbody.appendChild(tr);
  });

  // 合計行を追加
  const totalRow = createAwardDetailTotalRow(departments);
  tbody.appendChild(totalRow);
}

/**
 * 賞別内訳テーブル用の合計行を生成する。
 * @param {Array<Object>} departments 部署別データの配列
 * @returns {HTMLTableRowElement} 合計行
 */
function createAwardDetailTotalRow(departments) {
  const tr = document.createElement('tr');
  // 合計行は固定スタイル（ゼブラ柄・ホバーは適用しない）
  tr.className = 'border-t-2 border-slate-300 bg-slate-100 font-bold transition-colors';

  // 支給無し（'none'）を除外
  const AWARD_KEYS = ['top', 'gold', 'silver', 'bronze', 'expect'];

  // 合計値を計算（型変換を厳格に）
  const totals = {};
  let grandTotal = 0;
  for (const key of AWARD_KEYS) {
    totals[key] = 0;
    for (const dept of departments) {
      const count = Number(dept.賞 && dept.賞[key] ? dept.賞[key] : 0);
      totals[key] += count;
      grandTotal += count;
    }
  }

  let html = `<td class="px-6 py-4 text-slate-900"><span class="text-base">合計</span></td>`;

  // 各賞の合計（ヒートマップを適用）
  for (let keyIdx = 0; keyIdx < AWARD_KEYS.length; keyIdx++) {
    const key = AWARD_KEYS[keyIdx];
    const count = totals[key];

    const bgClass = getCellBgClass(count, false);
    const cellClass = `px-6 py-4 text-center tabular-nums font-bold ${bgClass}`;

    html += `<td class="${cellClass}">${fmtInt(count)}</td>`;
  }

  // 全体合計
  html += `<td class="px-6 py-4 text-center tabular-nums font-bold text-emerald-700">${fmtInt(grandTotal)}</td>`;
  html += '</tr>';

  tr.innerHTML = html;
  return tr;
}

/**
 * 合計行を生成する。
 * @param {Array<Object>} departments 部署別データの配列
 * @returns {HTMLTableRowElement} 合計行
 */
function createTotalRow(departments) {
  const tr = document.createElement('tr');
  tr.className = 'border-t-2 border-slate-300 bg-gradient-to-r from-slate-100/80 to-slate-50/50 hover:bg-gradient-to-r hover:from-slate-100 hover:to-slate-50';

  // 全体の合計値を計算
  const totalTargets = departments.reduce((sum, d) => sum + d.対象人数, 0);
  const totalAwards = departments.reduce((sum, d) => sum + d.受賞者数, 0);
  const overallRatio = totalTargets > 0 ? (totalAwards / totalTargets) * 100 : 0;

  tr.innerHTML = `
    <td class="px-6 py-4 font-bold text-slate-900">
      <span class="text-base">合計</span>
    </td>
    <td class="px-6 py-4 text-right tabular-nums font-bold text-slate-900">${fmtInt(totalTargets)}</td>
    <td class="px-6 py-4 text-right tabular-nums font-bold text-emerald-700">${fmtInt(totalAwards)}</td>
    <td class="px-6 py-4 text-center tabular-nums font-bold text-slate-900">${fmtInt(totalAwards)}<span class="text-slate-400"> / </span>${fmtInt(totalTargets)}</td>
    <td class="px-6 py-4 text-right tabular-nums">
      <span class="inline-block rounded-lg bg-sky-200 text-sky-800 px-3 py-1 font-bold text-sm">${fmtRatio(overallRatio)}</span>
    </td>
    <td class="px-6 py-4 text-right tabular-nums font-semibold text-slate-700">
      <span class="text-slate-400">—</span>
    </td>
  `;

  return tr;
}

/**
 * グラフのツールチップ機能を付与する（ホバー表示）。
 * @param {Array<Object>} departments 部署別データの配列
 * @param {string} chartId グラフの一意識別子（ツールチップ分離用）
 */
function attachChartTooltips(departments, chartId) {
  const deptMap = new Map(departments.map(d => [d.部署名, d]));
  // 特定のグラフのみを対象に（クラスセレクタで分離）
  const selector = `.dept-bar-group-${chartId}`;
  document.querySelectorAll(selector).forEach(group => {
    const deptName = group.dataset.dept;
    const dept = deptMap.get(deptName);
    if (!dept) return;

    const rect = group.querySelector('rect');
    rect.addEventListener('mouseenter', (e) => {
      const tooltip = document.createElement('div');
      // w-auto + max-w-3xl で自動拡張 + 十分な幅を確保、position: fixed で絶対配置
      tooltip.className = 'fixed z-50 bg-slate-900 text-slate-50 px-3 py-2 rounded-lg text-xs shadow-lg pointer-events-auto w-auto max-w-3xl break-words leading-relaxed';
      tooltip.textContent = `${escapeHtml(dept.部署名)}: 受賞者 ${dept.受賞者数} 名（${dept.対象人数} 名中）`;
      document.body.appendChild(tooltip);

      // ツールチップの位置を計算（ビューポート座標を基準に）
      const rect_pos = group.getBoundingClientRect();
      let left = rect_pos.left + rect_pos.width / 2;
      let top = rect_pos.top - 40;

      // 次フレームで幅を取得して位置を調整（レイアウト完了後）
      requestAnimationFrame(() => {
        const tooltipRect = tooltip.getBoundingClientRect();
        const padding = 8;

        // 左端でのはみ出し防止
        if (left - tooltipRect.width / 2 < padding) {
          left = tooltipRect.width / 2 + padding;
        }
        // 右端でのはみ出し防止
        if (left + tooltipRect.width / 2 > window.innerWidth - padding) {
          left = window.innerWidth - tooltipRect.width / 2 - padding;
        }
        // 上端でのはみ出し防止（上に表示できない場合は下に移動）
        if (top < padding) {
          top = rect_pos.bottom + padding;
        }

        tooltip.style.left = (left - tooltipRect.width / 2) + 'px';
        tooltip.style.top = top + 'px';
      });

      rect.dataset.tooltip = tooltip.id = 'chart-tip-' + Math.random();
      rect.addEventListener('mouseleave', () => {
        tooltip.remove();
        delete rect.dataset.tooltip;
      });
    });
  });
}

// ===== 評価基準の常時固定表示（品質の基準・収益力の基準） =====

/** 1基準カード（タイトル＋区分の一覧）を生成する。 */
function criteriaCard(title, accent, rows) {
  const body = rows
    .map(
      (r) => `
      <li class="flex items-center justify-between gap-1 py-1">
        <span class="min-w-0 truncate text-slate-600">${escapeHtml(r.label)}</span>
        <span class="shrink-0 rounded ${accent} px-1 py-0.5 text-[10px] font-bold tabular-nums text-white">${fmtPt(r.pt)}pt</span>
      </li>`
    )
    .join('');
  return `
    <section class="glass-card overflow-hidden">
      <div class="border-b border-slate-200 px-2 py-2">
        <h3 class="text-xs font-bold text-slate-900">${escapeHtml(title)}</h3>
      </div>
      <ul class="divide-y divide-slate-100 px-2 py-1.5 text-[11px]">${body}</ul>
    </section>`;
}

/** 基準pt.csv 由来の品質・収益力の基準を右サイドパネルへ描画する（基準テーブルのみ）。 */
function renderCriteria(quality, scale) {
  const panel = document.getElementById('criteria-panel');
  if (!panel) return;
  const q = criteriaCard('品質の基準', 'bg-emerald-500', quality);
  const s = criteriaCard('収益力の基準', 'bg-amber-500', scale);
  panel.innerHTML = q + s;
}

// ===== 表彰台コメント表示（テーマカラー適用） =====
function renderPodiumComment(row, position = 1) {
  const comment = row.awardeeComment || '';

  const styleDefinitions = {
    1: {
      rankStyle: 'background: linear-gradient(135deg, rgba(254, 243, 199, 0.85), rgba(255, 251, 235, 0.5)); border: 1px solid rgba(245, 158, 11, 0.5); border-left: 4px solid #f59e0b;',
      labelColor: '#78350f',
    },
    2: {
      rankStyle: 'background: linear-gradient(135deg, rgba(241, 245, 249, 0.9), rgba(248, 250, 252, 0.6)); border: 1px solid rgba(148, 163, 184, 0.5); border-left: 4px solid #64748b;',
      labelColor: '#334155',
    },
    3: {
      rankStyle: 'background: linear-gradient(135deg, rgba(255, 237, 213, 0.85), rgba(255, 247, 237, 0.5)); border: 1px solid rgba(249, 115, 22, 0.5); border-left: 4px solid #d97706;',
      labelColor: '#7c2d12',
    },
  };

  const styles = styleDefinitions[position] || styleDefinitions[1];

  if (!comment || comment.trim() === '') {
    return `
      <div class="mt-4 rounded-xl p-3 shadow-sm relative text-left" style="${styles.rankStyle}">
        <div class="flex items-center gap-1.5 mb-0">
          <span style="font-size: 0.85rem;">💬</span>
          <span class="text-[11px] font-bold tracking-wider uppercase" style="color: ${styles.labelColor};">VOICE / 受賞者コメント</span>
        </div>
        <p class="m-0 pt-0.5 text-base sm:text-lg text-slate-400 leading-snug italic">🔜 Coming Soon...</p>
      </div>`;
  }

  const safeComment = escapeHtml(comment).replace(/\r\n|\n/g, '<br>');

  return `
    <div class="mt-4 rounded-xl p-3 shadow-sm relative text-left" style="${styles.rankStyle}">
      <div class="flex items-center gap-1.5 mb-0">
        <span style="font-size: 0.85rem;">💬</span>
        <span class="text-[11px] font-bold tracking-wider uppercase" style="color: ${styles.labelColor};">VOICE / 受賞者コメント</span>
      </div>
      <p class="m-0 pt-0.5 text-base sm:text-lg text-slate-800 leading-snug whitespace-pre-line">${safeComment}</p>
    </div>`;
}

// ===== 表彰台 =====
function renderPodium(top3) {
  const podium = document.getElementById('podium');
  podium.innerHTML = '';
  // 視覚的に 2位・1位・3位 の並びにする
  const order = [top3[1], top3[0], top3[2]].filter(Boolean);
  order.forEach((row, idx) => {
    const m = MEDALS[row.順位] || MEDALS[idx + 1];
    const isFirst = row.順位 === 1;
    const card = document.createElement('article');
    // 1位は一回り大きく・中央で主役に
    card.className =
      `glass-card relative overflow-hidden text-center ${m.glow} ` +
      (isFirst
        ? 'z-10 p-8 shadow-2xl shadow-gold/40 ring-2 ring-gold/60 scale-110'
        : 'p-6 opacity-95 animate-fade-in-up');
    card.style.animationDelay = `${idx * 0.12}s`;

    const circle = isFirst ? 'h-16 w-16 text-2xl' : 'h-14 w-14 text-xl';
    const nameSize = isFirst ? 'text-2xl' : 'text-xl';
    const totalSize = isFirst ? 'text-5xl' : 'text-4xl';
    const crown = isFirst
      ? '<div class="mb-1 animate-float text-4xl leading-none drop-shadow-[0_2px_12px_rgba(245,197,24,0.75)]">👑</div>'
      : '';

    card.innerHTML = `
      <div class="absolute inset-x-0 top-0 ${isFirst ? 'h-2' : 'h-1.5'} ${m.grad}"></div>
      ${crown}
      <div class="mx-auto mb-3 flex ${circle} items-center justify-center rounded-full ${m.grad} font-extrabold text-ink-900 shadow-glow">
        ${row.順位}
      </div>
      <p class="${m.grad} medal-text ${isFirst ? 'text-sm' : 'text-xs'} font-bold uppercase tracking-widest">${m.label}</p>
      <h3 class="mt-1 ${nameSize} font-bold text-slate-900">${escapeHtml(row.社員名)}</h3>
      <p class="text-xs text-slate-500">${escapeHtml(row.部署名)} · ${escapeHtml(row.スキルポジション)}</p>
      <div class="mt-2 flex justify-center">${awardBadge(row, true, isFirst)}</div>
      <p class="mt-4 cursor-help ${totalSize} font-extrabold ${m.grad} medal-text" data-count="${row.合計}" data-tip="合計">0.00</p>
      <p class="text-[11px] uppercase tracking-widest text-slate-400">評価ポイント合計</p>
      <div class="mt-4 grid grid-cols-4 gap-2 text-xs">
        ${miniStat('品質', row.品質)}
        ${miniStat('生産性', row.生産性)}
        ${miniStat('収益力', row.収益力)}
        ${miniStat('上長加減点', row.上長加点)}
      </div>
      ${renderPodiumComment(row, row.順位)}
    `; 

    // ツールチップを各指標に紐付け
    const tips = buildTips(row);
    card.querySelectorAll('[data-tip]').forEach((el) => attachTip(el, tips[el.dataset.tip], row));
    podium.appendChild(card);
  });

  // 合計値のカウントアップ
  podium.querySelectorAll('[data-count]').forEach((el) => {
    countUp(el, Number(el.dataset.count));
  });
}

function miniStat(label, value) {
  return `
    <div class="cursor-help rounded-lg bg-slate-100 py-2 transition-colors hover:bg-slate-200" data-tip="${label}">
      <p class="text-[10px] text-slate-500">${label}</p>
      <p class="font-bold text-slate-900">${fmt2(value)}</p>
    </div>`;
}

// ===== ランキング表のサマリー（タイトル右側） =====
function renderRankingSummary(ranking, excludedCount) {
  const summaryEl = document.getElementById('ranking-summary');
  if (!summaryEl) return;

  // ランキングから各賞の人数をカウント
  const awardCounts = {
    top: 0,
    gold: 0,
    silver: 0,
    bronze: 0,
    expect: 0,
    none: 0,
  };

  ranking.forEach((row) => {
    const key = row.賞キー || 'none';
    if (awardCounts.hasOwnProperty(key)) {
      awardCounts[key]++;
    }
  });

  // 集計値
  const incentiveTotal = awardCounts.top + awardCounts.gold + awardCounts.silver + awardCounts.bronze + awardCounts.expect + awardCounts.none;
  const overallTotal = incentiveTotal + excludedCount;

  // 【上段】全体サマリー
  const overviewHtml = `
    <div class="flex gap-4 text-xs text-slate-600 font-medium">
      <span>インセンティブ対象者：<span class="font-semibold text-slate-900">${incentiveTotal}</span>名</span>
    </div>
  `;

  // 【下段】賞別内訳（バッジ形式）
  const awardBadges = [
    { key: 'top', label: 'トップ賞', emoji: '👑', bgClass: 'bg-amber-50', textClass: 'text-amber-700', borderClass: 'border-amber-200' },
    { key: 'gold', label: '金賞', emoji: '🥇', bgClass: 'bg-amber-50', textClass: 'text-amber-700', borderClass: 'border-amber-200' },
    { key: 'silver', label: '銀賞', emoji: '🥈', bgClass: 'bg-slate-50', textClass: 'text-slate-600', borderClass: 'border-slate-200' },
    { key: 'bronze', label: '銅賞', emoji: '🥉', bgClass: 'bg-orange-50', textClass: 'text-orange-700', borderClass: 'border-orange-200' },
    { key: 'expect', label: '期待賞', emoji: '✨', bgClass: 'bg-blue-50', textClass: 'text-blue-600', borderClass: 'border-blue-200' },
    { key: 'none', label: '支給無し', bgClass: 'bg-gray-50', textClass: 'text-gray-500', borderClass: 'border-gray-200' },
  ];

  const badgesHtml = awardBadges.map(award => {
    const count = awardCounts[award.key];
    const emojiStr = award.emoji ? `<span aria-hidden="true">${award.emoji}</span> ` : '';
    return `
      <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${award.bgClass} ${award.textClass} ${award.borderClass}">
        ${emojiStr}${award.label}: <span class="font-bold text-slate-900 mx-0.5">${count}</span>名
      </span>
    `;
  }).join('');

  const badgesContainerHtml = `<div class="flex gap-2 flex-wrap justify-end">${badgesHtml}</div>`;

  // DOM更新
  summaryEl.innerHTML = overviewHtml + badgesContainerHtml;
}

// ===== ランキング表 =====
function renderTable(ranking) {
  const body = document.getElementById('ranking-body');
  body.innerHTML = '';
  ranking.forEach((row, i) => {
    const tr = document.createElement('tr');
    // 対象外（不備）社員は控えめに表示。
    tr.className =
      'animate-fade-in-up transition-colors hover:bg-slate-50' + (row.不備 ? ' bg-slate-50/60' : '');
    tr.style.animationDelay = `${Math.min(i * 0.04, 0.6)}s`;

    const nameCls = row.不備 ? 'text-slate-500' : 'text-slate-900';
    const totalCls = row.不備
      ? 'text-slate-400'
      : 'text-gold-dark hover:brightness-110';

    // 【v5.0.x】部署マスタ未登録時の色分け表示のみ
    // 社員マスタ未登録の社員はランキング対象外（v2.18.1 以降）のため削除
    const isDeptNotRegistered = row.部署名 === '部署マスタ未登録';
    const isUnknownDeptCd = row.部署CD === '？';

    const deptNameCls = isDeptNotRegistered ? 'bg-red-50 text-red-600 font-semibold' : (row.不備 ? 'text-slate-500' : 'text-slate-800');
    const deptCdCls = isUnknownDeptCd ? 'text-red-600 font-semibold' : 'text-slate-400';
    const empNameCls = nameCls;

    tr.innerHTML = `
      <td class="px-4 py-3">${rankBadge(row.順位)}</td>
      <td class="px-4 py-3">
        <div class="font-medium px-2 py-1 rounded ${deptNameCls}">${escapeHtml(row.部署名)}</div>
        <div class="text-xs px-2 py-1 ${deptCdCls}">${escapeHtml(row.部署CD)}</div>
      </td>
      <td class="px-4 py-3 font-mono text-slate-600">${escapeHtml(row.社員番号)}</td>
      <td class="px-4 py-3 font-medium px-2 py-1 rounded ${empNameCls}">${escapeHtml(row.社員名)}</td>
      <td class="px-4 py-3">${awardBadge(row)}</td>
      <td class="px-4 py-3 text-slate-600">${escapeHtml(row.スキルポジション)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="品質">${fmt2(row.品質)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="生産性">${fmt2(row.生産性)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="収益力">${fmt2(row.収益力)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="上長加減点">${fmt2(row.上長加点)}</td>
      <td class="cursor-help px-4 py-3 text-right text-base font-bold tabular-nums ${totalCls}" data-tip="合計">${fmt2(row.合計)}</td>`;

    // 不備社員は全指標のホバーで「不備理由」を表示。それ以外は指標ごとの内訳を表示。
    if (row.不備) {
      const reasonTip = tipDeficiency(row);
      tr.querySelectorAll('[data-tip]').forEach((el) => attachTip(el, reasonTip, row));
    } else {
      const tips = buildTips(row);
      tr.querySelectorAll('[data-tip]').forEach((el) => attachTip(el, tips[el.dataset.tip], row));
    }
    body.appendChild(tr);
  });

  // テーブル列幅に合わせてサマリーテキストの幅を制限（次フレームで実行・レイアウト完了後）
  requestAnimationFrame(alignSummaryToTableColumns);
}

/** テーブルの「スキルポジション」列から「評価ポイント合計」列までの幅に合わせてサマリーテキストを制限。 */
function alignSummaryToTableColumns() {
  const table = document.querySelector('table');
  const summaryEl = document.getElementById('ranking-summary');
  if (!table || !summaryEl) return;

  const thead = table.querySelector('thead tr');
  if (!thead) return;

  const ths = thead.querySelectorAll('th');
  // スキルポジション列は7番目（インデックス6: 順位,部署,社員番号,社員名,賞,スキルポジション）
  // 評価ポイント合計列は11番目（インデックス10）
  if (ths.length < 11) return;

  const skillPositionTh = ths[5]; // スキルポジション
  const totalPtTh = ths[10]; // 評価ポイント合計

  const rect1 = skillPositionTh.getBoundingClientRect();
  const rect2 = totalPtTh.getBoundingClientRect();

  if (rect1.width === 0 || rect2.width === 0) return; // レイアウト未確定

  // スキルポジション左端から評価ポイント合計右端までの幅
  const targetWidth = rect2.right - rect1.left;

  if (targetWidth > 0) {
    summaryEl.style.maxWidth = targetWidth + 'px';
  }
}

function rankBadge(rank) {
  const cls = { 1: 'bg-grad-gold', 2: 'bg-grad-silver', 3: 'bg-grad-bronze' }[rank];
  if (cls) return `<span class="rank-badge ${cls} shadow-glow">${rank}</span>`;
  return `<span class="rank-badge bg-slate-200 text-slate-700">${rank}</span>`;
}

// ===== ツールチップ内容の組み立て =====
function buildTips(row) {
  return {
    品質: tipQuality(row),
    生産性: tipProductivity(row),
    収益力: tipRevenue(row),
    上長加減点: tipManagerBonus(row),
    合計: tipTotal(row),
  };
}

/** 共通のツールチップ枠（タイトル＋本文HTML）。 */
function tipShell(title, accent, bodyHtml) {
  return `
    <div class="mb-2 flex items-center gap-2">
      <span class="inline-block h-2.5 w-2.5 rounded-full ${accent}"></span>
      <span class="text-sm font-bold text-slate-50">${title}</span>
    </div>
    ${bodyHtml}`;
}

/**
 * 工番リストのセクション（薄い境界線で区切った見出し＋スクロール可能な箇条書き）。
 * 件数が多くてもツールチップが画面を突き抜けないよう max-h-56 + overflow-y-auto を付与。
 * ホイールでスクロールできるよう .tip-scroll を付与（attachTip の wheel ハンドラが参照）。
 */
function workSection(label, items) {
  if (!items.length) return '';
  const lis = items.map((t) => `<li class="leading-relaxed">${t}</li>`).join('');
  return `
    <p class="mt-3 border-t border-white/10 pt-2 font-bold text-slate-100">${label}</p>
    <ul class="tip-scroll mt-1.5 max-h-56 space-y-1 overflow-y-auto overscroll-contain pr-1 text-slate-300">${lis}</ul>`;
}

/**
 * 【v5.0.2修復】対象外案件の箇条書きセクション（無ければ空文字）。
 * details から 対象FLG === 0（対象外工番）を抽出して表示。
 */
function outOfScopeBlock(row) {
  // 【v5.0.12修復】API から返された targetDetails を使用（再計算廃止）
  const stats = row.targetDetails || {};
  const outOfScopeItems = (stats.outOfScopeItems || []);

  if (!Array.isArray(outOfScopeItems) || !outOfScopeItems.length) return '';

  const items = outOfScopeItems.map(
    (w) => {
      const reason = w.reason ? ` (${escapeHtml(w.reason)})` : '';
      return `・${escapeHtml(w.workNo)} / ${escapeHtml(w.projectName)} / 時間：${fmtHours(w.totalHours)}${reason}`;
    }
  );
  const lis = items.map((t) => `<li class="leading-relaxed">${t}</li>`).join('');
  return `
    <p class="mt-3 border-t border-slate-700 pt-2 text-xs font-bold text-slate-100">[対象外案件・開発作業以外]</p>
    <ul class="tip-scroll mt-1.5 max-h-56 space-y-1 overflow-y-auto overscroll-contain pr-1 text-xs text-slate-300">${lis}</ul>`;
}

function tipQuality(row) {
  const lead =
    `【品質】対工期進捗率の平均<b class="text-gold">${fmtPct(row.平均対工期)}</b>⇒<b class="text-gold">${fmtPt(row.品質)}</b>pt`;
  // 【v5.0.12修復】API から返された targetDetails を使用（再計算廃止）
  const stats = row.targetDetails || {};
  const items = (stats.items || []).map(
    (d) =>
      `・${escapeHtml(d.workNo)} / ${escapeHtml(d.projectName)} / 対工期：${fmtPct(d.progress)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items) +
    outOfScopeBlock(row);
  return tipShell('品質ポイント', 'bg-emerald-400', body);
}

function tipProductivity(row) {
  // 【v5.0.12修復】API から返された targetDetails を使用（再計算廃止）
  // buildRanking() で計算された正確な値を表示
  const stats = row.targetDetails || {};
  const targetHours = stats.targetHours || 0;
  const allHours = stats.allHours || 0;

  const lead =
    `【生産性】「収益対応時間<span class="text-sky-300 font-semibold">${fmtHours(targetHours)}</span>時間÷総労働時間<span class="text-sky-300 font-semibold">${fmtHours(allHours)}</span>時間」 ⇒<span class="text-sky-300 font-semibold">${fmt2(row.生産性)}</span> pt`;

  const items = (stats.items || []).map(
    (d) =>
      `・${escapeHtml(d.workNo)} / ${escapeHtml(d.projectName)} / 対応時間：${fmtHours(d.calcHours)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items);
  return tipShell('生産性ポイント', 'bg-sky-400', body);
}

function tipRevenue(row) {
  // 【v5.0.12修復】API から返された targetDetails を使用（再計算廃止）
  // buildRanking() で計算された正確な値を表示
  const stats = row.targetDetails || {};
  const totalRevenue = stats.totalRevenueAmountValue || 0;  // 【v7.2.8修復】金額値を参照（ポイント値ではなく）

  const lead =
    `【収益力】収益金額合計<span class="text-amber-300 font-semibold">${fmtYen(totalRevenue)}</span>⇒<span class="text-amber-300 font-semibold">${fmtPt(row.収益力)}</span>pt`;

  const items = (stats.revenueDetails || []).map(
    (d) =>
      `・${escapeHtml(d.workNo)} / ${escapeHtml(d.projectName)} / 収益金額：${fmtYen(d.amount)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items);
  return tipShell('収益力ポイント', 'bg-amber-400', body);
}

function tipManagerBonus(row) {
  const bonus = row.上長加点 || 0;
  let body = `<div class="text-slate-100">${escapeHtml(row.社員名)} さんの上長加減点は <b class="text-emerald-300 font-semibold">${fmtPt(bonus)}pt</b> です。</div>`;
  if (bonus === 0) {
    body += `<div class="text-slate-400 text-xs mt-2">加点が設定されていません</div>`;
  } else if (bonus > 0) {
    body += `<div class="text-emerald-300 text-xs mt-2">${fmtPt(bonus)}pt の加点が適用されています</div>`;
  } else {
    body += `<div class="text-rose-300 text-xs mt-2">${fmtPt(bonus)}pt の減点が適用されています</div>`;
  }
  return tipShell('上長加減点', 'bg-emerald-400', body);
}

function tipTotal(row) {
  // サブタイトル
  const lead = `<b class="text-amber-300">${escapeHtml(row.社員名)}</b> さんの合計 <b class="text-amber-300">${fmtPt(row.合計)}pt</b> の内訳です。`;

  // 【v5.0.12修復】API から返された targetDetails を使用（再計算廃止）
  const stats = row.targetDetails || {};

  // ========== 品質 ==========
  const qualityText =
    `・【品質】対工期進捗率の平均<span class="text-amber-300 font-semibold">${fmtPct(row.平均対工期)}</span>⇒<span class="text-amber-300 font-semibold">${fmtPt(row.品質)}</span>pt`;

  // ========== 生産性 ==========
  const targetHours = stats.targetHours || 0;
  const allHours = stats.allHours || 0;
  const productivityText =
    `・【生産性】「収益対応時間<span class="text-amber-300 font-semibold">${fmtHours(targetHours)}</span>時間÷総労働時間<span class="text-amber-300 font-semibold">${fmtHours(allHours)}</span>時間」 ⇒<span class="text-amber-300 font-semibold">${fmt2(row.生産性)}</span> pt`;

  // ========== 収益力 ==========
  const totalRevenue = stats.totalRevenueAmountValue || 0;  // 【v7.2.8修復】金額値を参照（ポイント値ではなく）
  const revenueText =
    `・【収益力】収益金額合計<span class="text-amber-300 font-semibold">${fmtYen(totalRevenue)}</span>⇒<span class="text-amber-300 font-semibold">${fmtPt(row.収益力)}</span>pt`;

  // ========== 上長加減点 ==========
  const managerBonusValue = row.上長加点 || 0;
  const managerBonusSign = managerBonusValue > 0 ? '+' : '';
  const managerBonusText =
    `・【上長加減点】調整加減点 ⇒<span class="text-amber-300 font-semibold">${managerBonusSign}${fmtPt(managerBonusValue)}</span>pt`;

  // 根拠説明エリア（4つの弾丸リスト）
  const rationale = `
    <div class="mt-3 space-y-2 border-t border-slate-700 pt-3">
      <p class="text-xs leading-relaxed text-slate-200">${qualityText}</p>
      <p class="text-xs leading-relaxed text-slate-200">${productivityText}</p>
      <p class="text-xs leading-relaxed text-slate-200">${revenueText}</p>
      <p class="text-xs leading-relaxed text-slate-200">${managerBonusText}</p>
    </div>`;

  // ========== 案件明細リストの統合表示 ==========
  // [対象案件]セクション
  const targetItems = (stats.items || []).map(
    (d) =>
      `・${escapeHtml(d.workNo)} / ${escapeHtml(d.projectName)} / 対工期：${fmtPct(d.progress)} / 対応時間：${fmtHours(d.calcHours)} / 収益金額：${fmtYen(d.revenue || 0)}`
  );

  // 案件明細セクションの組み立て
  const targetSection = targetItems.length
    ? `<p class="mt-3 border-t border-slate-700 pt-2 text-xs font-bold text-slate-100">[対象案件]</p>
       <ul class="tip-scroll mt-1.5 max-h-56 space-y-1 overflow-y-auto overscroll-contain pr-1 text-xs text-slate-300">
         ${targetItems.map((t) => `<li class="leading-relaxed">${t}</li>`).join('')}
       </ul>`
    : '';

  // [対象外案件・開発作業以外]セクション（共通関数で処理）
  const outOfScopeSection = outOfScopeBlock(row);

  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    rationale +
    targetSection +
    outOfScopeSection;

  return tipShell('合計ポイントの内訳', 'bg-amber-400', body);
}

/**
 * 対象外社員のツールチップ。
 * 対象外案件ごとの「対象外理由」を表示する。
 */
function tipDeficiency(row) {
  // 【v5.0.2修復】details から 対象FLG === 0 の対象外案件を抽出
  let outOfScopeItemsHtml = '';
  const outOfScopeItems = (row.details || []).filter(d => d.対象FLG === 0);
  if (Array.isArray(outOfScopeItems) && outOfScopeItems.length > 0) {
    const items = outOfScopeItems.map((w) => {
      // 【修復】対象外理由があれば括弧内に表示（v3.4.0の「20時間未満のため」等）
      const reason = w.対象外理由 ? ` (${escapeHtml(w.対象外理由)})` : '';
      return `・${escapeHtml(w.工番)} / ${escapeHtml(w.案件名)}${reason}`;
    });
    outOfScopeItemsHtml = workSection('[対象外案件・開発作業以外]', items);
  }

  // 【v5.0.4修復】employee_master.json から対象外理由を取得
  let reasonText = '';
  const emp = allEmployeesData ? allEmployeesData.find(e => e.社員番号 === row.社員番号) : null;
  if (emp && emp.out_of_scope_reason) {
    // 改行を HTML <br> タグに変換
    const reasonWithBreaks = escapeHtml(emp.out_of_scope_reason).replace(/\r\n|\n/g, '<br>');
    reasonText = `<p class="leading-relaxed text-slate-300 mt-2">
      <span class="text-amber-200">対象外理由:</span> ${reasonWithBreaks}
    </p>`;
  }

  const body =
    `<p class="leading-relaxed text-slate-200"><b class="text-amber-300">${escapeHtml(row.社員名)}</b> さんはインセンティブ支給無しです。</p>` +
    reasonText +
    outOfScopeItemsHtml;
  return tipShell('インセンティブ支給無し', 'bg-amber-400', body);
}

// ===== インセンティブルールについて（ドキュメントビューワー） =====

/** 見出し付きセクションカード。 */
function ruleSection(no, title, innerHtml) {
  return `
    <section class="glass-card mb-5 animate-fade-in-up">
      <div class="flex items-center gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 rounded-t-2xl">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-grad-gold text-sm font-extrabold text-ink-900 shadow-glow">${no}</span>
        <h2 class="text-base font-bold text-slate-900 sm:text-lg">${title}</h2>
      </div>
      <div class="space-y-3 px-5 py-4 text-sm leading-relaxed text-slate-700 h-auto">${innerHtml}</div>
    </section>`;
}

/** 箇条書き（ディスク）。 */
function ruleList(items) {
  return `<ul class="ml-5 list-disc space-y-1.5 marker:text-gold-dark">${items
    .map((t) => `<li>${t}</li>`)
    .join('')}</ul>`;
}

/** 計算例・補足を強調するボックス。 */
function calcBox(title, html, fitWidth = false) {
  const widthClass = fitWidth ? 'block w-fit' : 'w-full';
  return `
    <div class="${widthClass} rounded-xl border border-gold-dark/25 bg-gold/10 px-4 py-3">
      ${title ? `<p class="mb-1 text-xs font-bold uppercase tracking-widest text-gold-dark">${title}</p>` : ''}
      <div class="font-mono text-[13px] leading-relaxed text-slate-700">${html}</div>
    </div>`;
}

/** シンプルな2〜3列テーブル。 */
function ruleTable(headers, rows, accentFirst = true, aligns = []) {
  // ヘッダーをすべて中央揃え
  const head = headers
    .map((h) => `<th class="px-4 py-3 text-center font-semibold border border-slate-300 whitespace-nowrap">${h}</th>`)
    .join('');

  // セルの文字揃え判定関数
  const getAlignClass = (cell, colIndex) => {
    const align = (typeof cell === 'object' && cell !== null && cell.align)
      || aligns[colIndex]
      || (colIndex === 0 ? 'left' : 'right');
    return align === 'center' ? 'text-center' : align === 'left' ? 'text-left' : 'text-right';
  };

  const body = rows
    .filter(r => r !== null)  // null 行をスキップ
    .map(
      (r) => `<tr class="border-b border-slate-300">${r
        .map((c, i) => {
          const alignClass = getAlignClass(c, i);
          // セルがオブジェクトの場合（rowspan対応）
          if (typeof c === 'object' && c !== null) {
            const text = c.text || '';
            const rowspan = c.rowspan ? ` rowspan="${c.rowspan}"` : '';
            const colspan = c.colspan ? ` colspan="${c.colspan}"` : '';
            const isFirst = i === 0;
            const baseClass = isFirst
              ? `${accentFirst ? 'font-bold text-gold-dark' : 'text-slate-700'}`
              : 'text-slate-700';
            return `<td class="px-4 py-3 border border-slate-300 whitespace-nowrap ${baseClass} ${alignClass}"${rowspan}${colspan}>${text}</td>`;
          }
          // セルが文字列の場合（従来の処理）
          const isFirst = i === 0;
          const baseClass = isFirst && accentFirst ? 'font-bold text-gold-dark' : 'text-slate-700';
          return `<td class="px-4 py-3 border border-slate-300 whitespace-nowrap ${baseClass} ${alignClass}">${c}</td>`;
        })
        .join('')}</tr>`
    )
    .join('');
  return `
    <div class="overflow-x-auto rounded-lg border-2 border-slate-300" style="transform: translateZ(0); contain: paint; display: block; width: fit-content;">
      <table class="text-sm border-collapse">
        <thead class="bg-slate-100 text-xs uppercase tracking-wider text-slate-600 border-b-2 border-slate-300">
          <tr>${head}</tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

/** 算出例イメージ（PNG）を、キャプション付きの図として表示する。 */
function ruleImage(src, caption) {
  return `
    <figure class="mt-1">
      <img src="${src}" alt="${escapeHtml(caption)}" loading="lazy"
           class="w-full max-w-3xl rounded-lg border border-slate-200 shadow-sm" />
      <figcaption class="mt-1.5 text-xs text-slate-400">${escapeHtml(caption)}</figcaption>
    </figure>`;
}

/** ルール画面（システム開発 インセンティブルールについて）を描画する。 */
async function renderRules() {
  const root = document.getElementById('rules-content');
  if (!root) return;

  try {
    // 管理者モード時は draft データを、一般ユーザーモード時は public データを取得
    let res;
    if (isAdminMode) {
      res = await adminFetch('/api/admin/rules');
    } else {
      const periodParam = currentPeriodKey ? `?period=${currentPeriodKey}` : '';
      res = await fetch(`/api/rules${periodParam}`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rulesData = await res.json();

    // ヘッダー生成
    const hdr = rulesData.header || {};
    const pillarsHtml = (hdr.pillars || [])
      .map((p, i) => `<span>${escapeHtml(p.text)}</span>${p.separator ? `<span class="text-gold-dark">${p.separator}</span>` : ''}`)
      .join('');

    const header = `
      <div class="mb-6 rounded-2xl border border-gold-dark/20 px-6 py-7 text-center shadow-card"
           style="background:linear-gradient(135deg,rgba(255,226,122,0.18),rgba(245,197,24,0.10));">
        <p class="text-xs font-semibold uppercase tracking-[0.3em] text-gold-dark">${escapeHtml(hdr.label || 'Incentive Rule')}</p>
        <h1 class="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">${escapeHtml(hdr.title || '')}</h1>
        <p class="mt-2 text-xs text-slate-500">${escapeHtml(hdr.date || '')} ｜ ${escapeHtml(hdr.department || '')}</p>
        <p class="mt-4 inline-flex flex-wrap items-center justify-center gap-2 text-base font-bold text-slate-800">
          ${pillarsHtml}
        </p>
      </div>`;

    // セクション生成
    const sections = (rulesData.sections || [])
      .map(sec => renderRuleSection(sec))
      .join('');

    root.innerHTML = header + sections;
  } catch (err) {
    console.error('ルール画面の読み込みエラー:', err);
    root.innerHTML = `<p class="text-red-600">ルール情報の読み込みに失敗しました: ${escapeHtml(err.message)}</p>`;
  }
}

/**
 * JSONのセクション定義を HTML へ変換する。
 */
function renderRuleSection(sec) {
  const no = String(sec.no || '');
  const displayNo = String(sec.displayNo || sec.no || '');
  const title = String(sec.title || '');

  // すべてのセクションで標準処理：content 配列の順のまま描画
  const content = (sec.content || [])
    .map(item => renderRuleContent(item))
    .join('');

  return ruleSection(displayNo, title, content);
}

/**
 * JSONの content 要素を HTML へ変換する。
 */
function renderRuleContent(item) {
  const type = item.type || '';

  switch (type) {
    case 'text':
      // テキスト内の既存の HTML タグ（<br>など）を保持
      return `<p>${item.text || ''}</p>`;

    case 'list':
      return ruleList(item.items || []);

    case 'calcBox':
      return calcBox(item.title || '', item.html || '', !!item.fitWidth);

    case 'table':
      return ruleTable(item.headers || [], item.rows || [], item.accentFirst !== false, item.aligns || []);

    case 'image':
      return ruleImage(item.src || '', item.caption || '');

    case 'subheading':
      const cls = item.class ? ` ${item.class}` : '';
      return `<p class="mt-3 font-bold text-slate-900${cls}">${item.text || ''}</p>`;

    default:
      return '';
  }
}

// ===== ツールチップ表示エンジン（マルチウィンドウ化） =====
// 複数のツールチップを同時表示するための状態管理
const tooltips = {}; // キー: tipId, 値: { html, element, isDragging, dragStart, dragOffset, zIndex }
let nextZIndex = 1000;
let tipHideTimers = {}; // ホバー時の hide タイマーの管理（キー: tipId）
let currentDraggingTipId = null; // 現在ドラッグ中のツールチップID

function initTooltip() {
  // ツールチップコンテナを作成（複数のツールチップを配置）
  const container = document.createElement('div');
  container.id = 'js-tips-container';
  container.className = 'fixed inset-0 pointer-events-none';
  // インラインスタイルで z-index を高い値に設定（表彰台や他の要素より前面に）
  container.style.zIndex = '9999';
  document.body.appendChild(container);

  // ドラッグ移動（document レベル）
  document.addEventListener('mousemove', onDragMove);
  // ドラッグ終了（document レベル）
  document.addEventListener('mouseup', stopDrag);

  // アウトサイドクリックで全ツールチップを閉じない（複数表示なので、個別のクローズボタンに委譲）
  // ただし、セルをクリックしたときは新しいツールチップを追加する
}

/**
 * セルにツールチップ機能を付与。
 * - クリック時：固定ウィンドウとして表示（マルチウィンドウ化）
 * 【v2.14.0】ホバーツールチップを廃止し、クリックのみへ統一
 * @param {HTMLElement} el - ツールチップ対象のセル要素
 * @param {string} html - ツールチップのコンテンツ
 * @param {Object} rowData - 社員データオブジェクト（オプション、社員番号と名前抽出用）
 */
function attachTip(el, html, rowData) {
  if (!html) return;

  // クリックで固定ウィンドウを表示（またはトグル）
  el.addEventListener('click', (e) => toggleWindowTip(el, html, e, rowData));
}

/**
 * セル要素から社員情報を抽出。
 * rowData が提供されている場合はそれを優先。
 */
function extractEmployeeInfo(el, rowData) {
  // rowData が提供されている場合はそれを使用（表彰台や行データから直接取得）
  if (rowData && rowData.社員番号 && rowData.社員名) {
    return {
      employeeId: rowData.社員番号,
      employeeName: rowData.社員名,
    };
  }

  // rowData がない場合、セル要素から抽出（テーブルの場合）
  const row = el.closest('tr');
  if (!row) return { employeeId: '', employeeName: '' };

  const tds = row.querySelectorAll('td');
  const employeeId = tds[2]?.textContent?.trim() || '';
  const employeeName = tds[3]?.textContent?.trim() || '';

  return { employeeId, employeeName };
}


/**
 * クリックによるツールチップウィンドウのトグル（マルチウィンドウ対応）。
 * - 同じセルを再クリック → ウィンドウを閉じる（トグル）
 * - 別のセルをクリック → 新しいウィンドウを追加
 */
function toggleWindowTip(el, html, e, rowData) {
  if (!html) return;
  e.stopPropagation();

  // セルから識別子を生成（社員情報と項目タイプから）
  const tipId = generateTipId(el, rowData);
  const empInfo = extractEmployeeInfo(el, rowData);

  if (tooltips[tipId]) {
    // 既に開いている場合は閉じる（トグル）
    closeTooltipWindow(tipId);
  } else {
    // 新しいウィンドウを作成
    createTooltipWindow(tipId, html, e.clientX, e.clientY, empInfo.employeeId, empInfo.employeeName);
  }
}

/**
 * セルから一意なツールチップIDを生成。
 * rowData が提供されている場合はそれを使用（表彰台対応）。
 */
function generateTipId(el, rowData) {
  let employeeId = '';

  // rowData が提供されている場合はそれから取得
  if (rowData && rowData.社員番号) {
    employeeId = rowData.社員番号;
  } else {
    // rowData がない場合、セル要素から抽出（テーブルの場合）
    const row = el.closest('tr');
    if (row) {
      const tds = row.querySelectorAll('td');
      employeeId = tds[2]?.textContent?.trim() || '';
    }
  }

  // 社員番号がない場合はランダムIDを使用
  if (!employeeId) {
    return `tip_${Math.random().toString(36).substring(7)}`;
  }

  const tipType = el.dataset.tip || 'unknown';
  return `${employeeId}_${tipType}`;
}

/**
 * 新しいツールチップウィンドウを作成して表示。
 * @param {string} tipId - ツールチップの一意なID
 * @param {string} html - ツールチップのコンテンツ（HTML）
 * @param {number} clientX - クリック時のX座標
 * @param {number} clientY - クリック時のY座標
 * @param {string} employeeId - 社員番号
 * @param {string} employeeName - 社員名
 */
function createTooltipWindow(tipId, html, clientX, clientY, employeeId = '', employeeName = '') {
  const container = document.getElementById('js-tips-container');
  if (!container) return;

  // ウィンドウ要素を作成
  const windowEl = document.createElement('div');
  windowEl.id = `tooltip-${tipId}`;
  windowEl.className = 'fixed w-[850px] max-w-3xl rounded-xl border border-white/10 bg-ink-800/90 text-xs leading-relaxed text-slate-200 shadow-card backdrop-blur pointer-events-auto';
  windowEl.style.zIndex = nextZIndex++;

  // ヘッダーに社員情報を表示
  const empInfo = employeeId || employeeName
    ? `<span class="text-slate-300">${escapeHtml(employeeId)} · ${escapeHtml(employeeName)}</span>`
    : '<span class="text-slate-400">情報</span>';

  windowEl.innerHTML = `
    <div class="js-tip-header flex items-center justify-between border-b border-white/10 px-4 py-3 cursor-move select-none hover:bg-white/5 bg-white/10">
      <span class="flex-1 font-semibold text-slate-100">${empInfo}</span>
      <button class="js-tip-close ml-2 inline-flex items-center justify-center h-5 w-5 rounded hover:bg-white/10 text-slate-300 hover:text-slate-100 transition-colors" aria-label="閉じる">✕</button>
    </div>
    <div class="js-tip-content p-4 overflow-y-auto max-h-[80vh]"></div>
  `;
  container.appendChild(windowEl);

  // コンテンツをセット
  const contentEl = windowEl.querySelector('.js-tip-content');
  if (contentEl) contentEl.innerHTML = html;

  // ヘッダーをドラッグ可能に
  const header = windowEl.querySelector('.js-tip-header');
  if (header) {
    header.addEventListener('mousedown', (e) => startDrag(e, tipId, windowEl));
  }

  // クローズボタン
  const closeBtn = windowEl.querySelector('.js-tip-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeTooltipWindow(tipId));
  }

  // ホイールスクロール対応
  windowEl.addEventListener('wheel', (e) => onWindowTipWheel(e, windowEl), { passive: false });

  // ウィンドウをクリックしたら最前面に
  windowEl.addEventListener('mousedown', () => bringToFront(tipId));

  // ツールチップの位置を計算
  const rect = windowEl.getBoundingClientRect();
  const pad = 16;
  let x = clientX + pad;
  let y = clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = clientY - rect.height - pad;
  windowEl.style.left = `${Math.max(8, x)}px`;
  windowEl.style.top = `${Math.max(8, y)}px`;

  // 状態を保存
  tooltips[tipId] = {
    html,
    element: windowEl,
    isDragging: false,
    dragStart: { x: 0, y: 0 },
    dragOffset: { x: 0, y: 0 },
    zIndex: windowEl.style.zIndex,
  };
}

/**
 * ツールチップウィンドウを閉じる。
 */
function closeTooltipWindow(tipId) {
  const tooltip = tooltips[tipId];
  if (!tooltip) return;

  tooltip.element.remove();
  delete tooltips[tipId];
}

/**
 * ツールチップウィンドウを最前面に表示。
 */
function bringToFront(tipId) {
  const tooltip = tooltips[tipId];
  if (!tooltip) return;

  tooltip.element.style.zIndex = nextZIndex++;
  tooltip.zIndex = tooltip.element.style.zIndex;
}


/**
 * ウィンドウ上でのホイール操作（内部スクロール対応）。
 */
function onWindowTipWheel(e, windowEl) {
  const scrollers = windowEl.querySelectorAll('.tip-scroll');
  if (!scrollers.length) return;
  const delta = e.deltaY;
  for (const sc of scrollers) {
    if (sc.scrollHeight <= sc.clientHeight) continue;
    const atTop = sc.scrollTop <= 0;
    const atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
    if ((delta > 0 && !atBottom) || (delta < 0 && !atTop)) {
      sc.scrollTop += delta;
      e.preventDefault();
      return;
    }
  }
}

/**
 * ドラッグ開始（ヘッダーマウスダウン時）。
 * マルチウィンドウ対応版。
 */
function startDrag(e, tipId, windowEl) {
  if (!tipId || !windowEl) return;
  e.preventDefault();

  const tooltip = tooltips[tipId];
  if (!tooltip) return;

  currentDraggingTipId = tipId;
  tooltip.isDragging = true;
  tooltip.dragStart = { x: e.clientX, y: e.clientY };
  const rect = windowEl.getBoundingClientRect();
  tooltip.dragOffset = { x: rect.left, y: rect.top };

  // 最前面に
  bringToFront(tipId);

  // ドラッグ中の視覚的フィードバック
  windowEl.style.opacity = '0.9';
  document.body.style.cursor = 'grabbing';
}

/**
 * ドラッグ移動（document mousemove 時）。
 * 現在ドラッグ中のツールチップのみ移動。
 */
function onDragMove(e) {
  if (!currentDraggingTipId) return;

  const tooltip = tooltips[currentDraggingTipId];
  if (!tooltip || !tooltip.isDragging) return;

  e.preventDefault();
  const deltaX = e.clientX - tooltip.dragStart.x;
  const deltaY = e.clientY - tooltip.dragStart.y;
  const newX = tooltip.dragOffset.x + deltaX;
  const newY = tooltip.dragOffset.y + deltaY;

  tooltip.element.style.left = `${Math.max(8, Math.min(newX, window.innerWidth - 16))}px`;
  tooltip.element.style.top = `${Math.max(8, Math.min(newY, window.innerHeight - 16))}px`;
}

/**
 * ドラッグ終了（document mouseup 時）。
 */
function stopDrag(e) {
  if (!currentDraggingTipId) return;

  const tooltip = tooltips[currentDraggingTipId];
  if (!tooltip) return;

  tooltip.isDragging = false;
  tooltip.element.style.opacity = '1';
  document.body.style.cursor = 'default';
  currentDraggingTipId = null;
}

/** 数値をふわっとカウントアップする。 */
function countUp(el, target) {
  const duration = 1000;
  const start = performance.now();
  function step(now) {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
    el.textContent = fmt2(target * eased);
    if (t < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// ===== 管理画面：表示設定（タイトル・集計期間） =====

/**
 * 【v5.4.0】表示設定フォームを初期化。
 * 期・四半期・From/To から自動的にタイトルと集計期間を生成。
 */
function initConfigForm() {
  const termNoEl = document.getElementById('cfg-term-no');
  const quarterSelectEl = document.getElementById('cfg-quarter-select');
  const periodFromEl = document.getElementById('cfg-period-from');
  const periodToEl = document.getElementById('cfg-period-to');
  const saveBtn = document.getElementById('cfg-save');
  const startNewPeriodBtn = document.getElementById('cfg-start-new-period');
  const archiveSaveBtn = document.getElementById('cfg-archive-save'); // 【修復】HTML に存在しない可能性があるため安全に取得
  const alertBox = document.getElementById('cfg-alert');
  const titlePreviewEl = document.getElementById('cfg-title-preview-text');
  const periodPreviewEl = document.getElementById('cfg-period-preview-text');

  if (!termNoEl || !quarterSelectEl || !saveBtn) {
    console.warn('initConfigForm: 必須要素が見つかりません。処理をスキップします。');
    return;
  }

  // 【v7.0.0】本番公開中の設定を読み込んで右側に表示
  function loadPublicConfig() {
    try {
      fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (!cfg) {
          console.warn('本番設定が取得できません');
          return;
        }

        // 期・四半期を抽出して表示
        const titleText = String(cfg.title || '').trim();
        const termMatch = titleText.match(/(\d+)期/);
        const quarterMatch = titleText.match(/(第[1-4]四半期|上期|下期|通期)/);

        const termEl = document.getElementById('public-cfg-term');
        const quarterEl = document.getElementById('public-cfg-quarter');
        if (termMatch && termEl) termEl.textContent = `${termMatch[1]}期`;
        if (quarterMatch && quarterEl) quarterEl.textContent = quarterMatch[1];

        // タイトルを表示
        const titleEl = document.getElementById('public-cfg-title');
        if (titleEl) titleEl.textContent = titleText || '-';

        // 集計期間を表示
        const periodText = String(cfg.periodLabel || '').trim();
        const periodEl = document.getElementById('public-cfg-period');
        if (periodEl) periodEl.textContent = periodText || '-';

        // 最終更新日時を表示
        const updatedEl = document.getElementById('public-cfg-updated');
        if (updatedEl) {
          const updatedAt = cfg.updatedAt || getNowJstIso();
          const date = new Date(updatedAt);
          updatedEl.textContent = date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
        }
      })
        .catch((err) => {
          console.warn('本番設定の読み込みに失敗:', err.message);
        });
    } catch (err) {
      console.error('loadPublicConfig エラー:', err.message);
    }
  }

  // 初期化時に本番設定を読み込み
  try {
    loadPublicConfig();
  } catch (err) {
    console.error('本番設定の読み込み呼び出し失敗:', err.message);
  }

  // 現在の保存値をフォームへ読み込む
  // 【v5.5.0】管理者モード時は draft の設定を取得
  const configUrl = isAdminMode ? '/api/admin/config' : '/api/config';
  // 【v5.5.1修復】管理者モード時は adminFetch で認証トークンを付与
  const fetchFn = isAdminMode ? adminFetch : fetch;
  fetchFn(configUrl)
    .then((res) => (res.ok ? res.json() : null))
    .then((cfg) => {
      if (!cfg) {
        console.warn('表示設定が取得できません。デフォルト値を使用します。');
        return;
      }


      // 【v5.5.2修復】display-config.json の内容を100%忠実に反映
      // 各パース結果を初期化してハードコード値の混入を防止

      // ===== 期（termNo）を抽出 =====
      const titleText = String(cfg.title || '').trim();
      let termNo = cfg.termNo;
      if (!termNo && titleText) {
        const match = titleText.match(/(\d+)期/);
        if (match) termNo = match[1];
      }
      if (termNo) {
        termNoEl.value = String(termNo);
      } else {
        console.warn('期が取得できません');
      }

      // ===== 四半期（quarter）を抽出 =====
      let quarter = cfg.quarter;
      if (!quarter && titleText) {
        const match = titleText.match(/(第[1-4]四半期|上期|下期|通期)/);
        if (match) quarter = match[1];
      }
      if (quarter && quarterSelectEl) {
        quarterSelectEl.value = String(quarter);
      } else {
        console.warn('四半期が取得できません');
      }

      // ===== 集計期間（From/To）を抽出 =====
      const periodText = String(cfg.periodLabel || '').trim();
      let periodFrom = cfg.periodFrom;
      let periodTo = cfg.periodTo;

      if ((!periodFrom || !periodTo) && periodText) {
        // periodLabel からパース（"2026/04～2026/06"）
        const match = periodText.match(/(\d{4})[/\-](\d{2})\s*[~〜～\-–ー]\s*(\d{4})[/\-](\d{2})/);
        if (match) {
          periodFrom = `${match[1]}-${match[2]}`;
          periodTo = `${match[3]}-${match[4]}`;
        }
      }

      // 値が存在する場合のみセット（ハードコード固定値の混入防止）
      if (periodFrom) {
        periodFromEl.value = String(periodFrom);
      } else {
        console.warn('集計期間 From が取得できません');
      }
      if (periodTo) {
        periodToEl.value = String(periodTo);
      } else {
        console.warn('集計期間 To が取得できません');
      }

      updatePreviews();
    })
    .catch((err) => {
      console.error('表示設定の取得に失敗:', err.message);
    });

  // プレビュー更新関数
  function updatePreviews() {
    const term = termNoEl.value?.trim() || '-';
    const quarter = quarterSelectEl.value?.trim() || '（未選択）';
    titlePreviewEl.textContent = term === '-' || quarter === '（未選択）' ? '（未入力）' : `${term}期${quarter} 開発インセンティブ ランキング`;

    const from = periodFromEl.value;
    const to = periodToEl.value;
    if (from && to) {
      periodPreviewEl.textContent = `${from.replace('-', '/')}～${to.replace('-', '/')}`;
    } else {
      periodPreviewEl.textContent = '（未入力）';
    }
  }

  // 入力変更時にプレビュー更新
  [termNoEl, quarterSelectEl, periodFromEl, periodToEl].forEach(el => {
    el.addEventListener('change', updatePreviews);
    el.addEventListener('input', updatePreviews);
  });

  // バリデーション関数
  function validateInputs() {
    const term = termNoEl.value?.trim();
    const quarter = quarterSelectEl.value?.trim();
    const from = periodFromEl.value?.trim();
    const to = periodToEl.value?.trim();

    if (!term || !quarter || !from || !to) {
      showAlert(alertBox, 'error', '<b>期、四半期、集計期間（From/To）をすべて選択・入力してください。</b>');
      return false;
    }
    if (!/^[1-9]\d?$/.test(term)) {
      showAlert(alertBox, 'error', '<b>期は1～99の数値で入力してください。</b>');
      return false;
    }
    if (from >= to) {
      showAlert(alertBox, 'error', '<b>集計期間は From < To である必要があります。</b>', ['From の年月が To 以上になっています。']);
      return false;
    }
    return true;
  }

  // 表示設定を保存する関数（cfg-save ボタンと新期モーダルで再利用）
  async function saveDisplayConfig() {
    if (!validateInputs()) return false;

    const term = termNoEl.value.trim();
    const quarter = quarterSelectEl.value.trim();
    const from = periodFromEl.value.trim();
    const to = periodToEl.value.trim();

    const title = `${term}期${quarter} 開発インセンティブ ランキング`;
    const periodLabel = `${from.replace('-', '/')}～${to.replace('-', '/')}`;
    const periodKey = `${term}_${quarter.replace(/[^\w]/g, '')}`;

    saveBtn.disabled = true;
    try {
      const res = await adminFetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, periodLabel, periodKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showAlert(alertBox, 'error', '<b>設定の保存に失敗しました。</b>', data.errors || []);
        return false;
      }
      applyDisplayConfig(data.config);
      showAlert(alertBox, 'success', `<b>表示設定を保存しました。</b>「${periodLabel}」に更新されました。`);
      return true;
    } catch (err) {
      showAlert(alertBox, 'error', '<b>設定の保存に失敗しました。</b>', [escapeHtml(err.message)]);
      return false;
    } finally {
      saveBtn.disabled = false;
    }
  }

  // グローバルに公開（新期モーダルからアクセス可能に）
  window.saveDisplayConfig = saveDisplayConfig;

  // 「設定を保存」ボタン
  saveBtn.addEventListener('click', saveDisplayConfig);

  // 【v7.3.0】「🚀 この期を確定し、新期集計を開始」ボタン
  // モーダルを表示して新期情報入力を促す
  if (startNewPeriodBtn) {
    startNewPeriodBtn.addEventListener('click', () => {
      // 本番公開中の期情報を取得
      let publicTerm = '-';
      let publicQuarter = '-';
      try {
        const termEl = document.getElementById('public-cfg-term');
        const quarterEl = document.getElementById('public-cfg-quarter');
        if (termEl?.textContent?.trim()) publicTerm = termEl.textContent.trim();
        if (quarterEl?.textContent?.trim()) publicQuarter = quarterEl.textContent.trim();
      } catch (e) {
        console.warn('本番公開中の期情報取得に失敗:', e.message);
      }

      // モーダル内のメッセージを更新
      const archiveMsg = document.getElementById('new-period-archive-msg');
      const clearMsg = document.getElementById('new-period-clear-msg');
      if (archiveMsg) archiveMsg.textContent = `${publicTerm}${publicQuarter}のデータをアーカイブとして保存`;
      if (clearMsg) clearMsg.textContent = `${publicTerm}${publicQuarter}のデータをクリア`;

      // エラーメッセージをクリア
      const errorMsg = document.getElementById('new-period-error');
      if (errorMsg) {
        errorMsg.textContent = '';
        errorMsg.classList.add('hidden');
      }

      // モーダル内のフォームをクリア
      document.getElementById('new-period-term-no').value = '';
      document.getElementById('new-period-quarter').value = '';
      document.getElementById('new-period-from').value = '';
      document.getElementById('new-period-to').value = '';
      updateNewPeriodPreview();

      // モーダルを表示
      const newPeriodModal = document.getElementById('new-period-modal');
      if (newPeriodModal) {
        newPeriodModal.classList.remove('hidden');
      }
    });
  }

  // 「この期を確定し、アーカイブへ保存」ボタン（レガシー、非推奨）
  if (archiveSaveBtn) {
    archiveSaveBtn.addEventListener('click', async () => {
      if (!validateInputs()) return;

      const term = termNoEl.value.trim();
      const quarter = quarterSelectEl.value.trim();
      const periodLabel = `${term}期${quarter}`;
      const periodKey = `${term}_${quarter.replace(/[^\w]/g, '')}`;

      // 同名アーカイブの確認
      try {
        const res = await fetch('/api/archives');
        const data = await res.json();
        const existing = data.data?.find(a => a.periodKey === periodKey);
        if (existing) {
          const confirmed = confirm(`⚠️ すでに [${periodLabel}] のアーカイブデータが存在します。最新の画面データで上書きしますか？`);
          if (!confirmed) return;
        }
      } catch (e) {
        console.warn('アーカイブ確認エラー:', e.message);
      }

      // 表示設定を先に保存
      const title = `${term}期${quarter} 開発インセンティブ ランキング`;
      const from = periodFromEl.value.trim();
      const to = periodToEl.value.trim();
      const periodLabelFull = `${from.replace('-', '/')}～${to.replace('-', '/')}`;

      archiveSaveBtn.disabled = true;
      try {
        // ① 表示設定保存
        const configRes = await adminFetch('/api/admin/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, periodLabel: periodLabelFull, periodKey }),
        });
        if (!configRes.ok) {
          throw new Error('表示設定の保存に失敗しました');
        }

        // ② アーカイブ保存
        const archiveRes = await adminFetch('/api/admin/archive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ termNo: parseInt(term), quarter, periodLabel, periodKey }),
        });
        const archiveData = await archiveRes.json();
        if (!archiveRes.ok || !archiveData.ok) {
          // 検証エラーは errors（配列）、その他のエラーは error で返るため両方を見る
          showAlert(alertBox, 'error', '<b>アーカイブ保存に失敗しました。</b>', archiveData.errors || [archiveData.error || archiveData.message]);
          return;
        }
        showAlert(alertBox, 'success', `<b>${periodLabel}</b> をアーカイブ保存しました。`);
        loadArchivesList();
      } catch (err) {
        showAlert(alertBox, 'error', '<b>アーカイブ保存に失敗しました。</b>', [escapeHtml(err.message)]);
      } finally {
        archiveSaveBtn.disabled = false;
      }
    });
  }

  // アーカイブ一覧を読み込んで表示
  function loadArchivesList() {
    const archivesContainer = document.getElementById('cfg-archives-container');
    const archivesList = document.getElementById('cfg-archives-list');
    if (!archivesContainer || !archivesList) return;

    fetch('/api/archives')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.data || data.data.length === 0) {
          archivesContainer.classList.add('hidden');
          return;
        }
        archivesContainer.classList.remove('hidden');
        archivesList.innerHTML = '';
        data.data.forEach(archive => {
          const archiveEl = document.createElement('div');
          archiveEl.className = 'flex items-center justify-between rounded-lg bg-slate-50 px-4 py-2 text-sm text-slate-700';
          const label = document.createElement('span');
          const savedDate = new Date(archive.savedAt).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });
          const connectionUrl = `${window.location.origin}/?period=${encodeURIComponent(archive.periodKey)}`;

          let termDisplay = '';
          let quarterDisplay = '';

          if (archive.term || archive.termNo) {
            termDisplay = `${archive.term || archive.termNo}期`;
            quarterDisplay = archive.quarter ? ` ${archive.quarter}` : '';
          } else if (archive.periodKey) {
            const parts = archive.periodKey.split('_');
            if (parts.length === 2) {
              termDisplay = `${parts[0]}期`;
              const quarterNum = parts[1];
              if (/^\d+$/.test(quarterNum)) {
                quarterDisplay = ` 第${quarterNum}四半期`;
              } else {
                quarterDisplay = ` ${quarterNum}`;
              }
            }
          }

          const periodText = (termDisplay + quarterDisplay).trim() || archive.periodLabel;
          label.textContent = `${periodText}（取得日：${savedDate}） 接続URL[${connectionUrl}]`;
          const deleteBtn = document.createElement('button');
          deleteBtn.className = 'ml-2 text-red-500 hover:text-red-700 underline text-xs';
          deleteBtn.textContent = '削除';
          deleteBtn.addEventListener('click', async (e) => {
            e.stopPropagation(); // details 開閉を防止
            if (!confirm(`${archive.periodLabel} を削除しますか？`)) return;
            deleteBtn.disabled = true;
            try {
              const res = await adminFetch(`/api/admin/archive/${archive.periodKey}`, {
                method: 'DELETE',
              });
              if (!res.ok) {
                alert('削除に失敗しました。');
                return;
              }
              archiveEl.remove();
              if (archivesList.children.length === 0) {
                archivesContainer.classList.add('hidden');
              }
            } finally {
              deleteBtn.disabled = false;
            }
          });
          archiveEl.appendChild(label);
          archiveEl.appendChild(deleteBtn);
          archivesList.appendChild(archiveEl);
        });
      })
      .catch(() => { /* 読み込み失敗時は表示しない */ });
  }

  try {
    loadArchivesList();
    updatePreviews();
  } catch (err) {
    // 【修復】アーカイブ一覧やプレビュー更新でエラーが発生した場合でも、初期化処理を継続
    console.error('initConfigForm の最終処理でエラー:', err.message);
  }
}

/**
 * 【v7.2.9】アーカイブ表示時にヘッダーにバッジを表示する。
 * period パラメータが指定されている場合、「○○期のアーカイブを表示中」という視覚的インジケータを表示。
 */
function showArchiveViewBadge(periodLabel, periodKey) {
  const container = document.getElementById('archive-menu-container');
  if (!container) return;

  // 既存のバッジを削除（再レンダリング時の重複防止）
  const existingBadge = container.querySelector('#archive-view-badge');
  if (existingBadge) existingBadge.remove();

  // バッジ要素を作成
  const badge = document.createElement('div');
  badge.id = 'archive-view-badge';
  badge.className = 'inline-flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-300 rounded-lg text-sm font-semibold text-amber-900';
  badge.innerHTML = `
    <span aria-hidden="true">📜</span>
    <span>${escapeHtml(periodLabel)} のアーカイブを表示中</span>
  `;

  container.appendChild(badge);
}

/**
 * 【v5.4.0】ヘッダー右端に「過去のランキング」プルダウンを配置。
 */
function loadArchiveMenuDropdown() {
  fetch('/api/archives')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || !data.data || data.data.length === 0) return;

      // ページヘッダー内のコンテナを探すか、作成する
      const container = document.getElementById('archive-menu-container');
      if (!container) return;

      const select = document.createElement('select');
      select.id = 'archive-period-select';
      select.className = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 transition focus:border-gold-dark focus:outline-none focus:ring-2 focus:ring-gold/30';

      // 「現在のランキング」オプション
      const currentOption = document.createElement('option');
      currentOption.value = '';
      currentOption.textContent = '📊 現在のランキング';
      select.appendChild(currentOption);

      // アーカイブオプション
      data.data.forEach(archive => {
        const option = document.createElement('option');
        option.value = archive.periodKey;
        option.textContent = `📜 ${archive.periodLabel}`;
        select.appendChild(option);
      });

      // 変更時の処理
      select.addEventListener('change', (e) => {
        if (e.target.value) {
          window.location.href = `?period=${encodeURIComponent(e.target.value)}`;
        } else {
          window.location.href = window.location.pathname;
        }
      });

      container.innerHTML = '';
      container.appendChild(select);
    })
    .catch(() => { /* エラー時は何もしない */ });
}

// ===== 管理画面（CSVアップロード） =====

/** ドラッグ＆ドロップ／ファイル選択を各ドロップゾーンに紐付ける。 */
function initAdmin() {
  document.querySelectorAll('.dropzone').forEach((zone) => {
    const input = zone.querySelector('.dz-input');
    const kind = zone.dataset.kind;

    // クリック／キーボードでファイル選択ダイアログを開く
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => {
      if (input.files && input.files[0]) handleUpload(kind, zone, input.files[0]);
      input.value = ''; // 同じファイルを連続選択しても change が発火するように
    });

    // ドラッグ＆ドロップ
    ['dragenter', 'dragover'].forEach((ev) =>
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add('dz-dragover');
      })
    );
    ['dragleave', 'dragend'].forEach((ev) =>
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.remove('dz-dragover');
      })
    );
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('dz-dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleUpload(kind, zone, file);
    });
  });

  // Googleスプレッドシート連携（OAuth 2.0）の初期化
  if (isAdminMode) {
    initGoogleSheetsOAuth();
  }

  // 開発インセンティブデータ出力（CSV）ボタンのイベントハンドラーを追加
  const btnExportCsv = document.getElementById('btn-export-incentive-csv');
  if (btnExportCsv) {
    btnExportCsv.addEventListener('click', async () => {
      await handleExportIncentiveCsv();
    });
  }

  // 【v7.3.0】新期情報入力モーダルを初期化（initConfigForm() 内）
  function initNewPeriodModal() {
    const newPeriodModal = document.getElementById('new-period-modal');
    const newPeriodTermNo = document.getElementById('new-period-term-no');
    const newPeriodQuarter = document.getElementById('new-period-quarter');
    const newPeriodFrom = document.getElementById('new-period-from');
    const newPeriodTo = document.getElementById('new-period-to');
    const newPeriodCancelBtn = document.getElementById('new-period-cancel');
    const newPeriodOkBtn = document.getElementById('new-period-ok');

    if (!newPeriodModal) return;

    // プレビュー更新関数
    window.updateNewPeriodPreview = function() {
      const term = newPeriodTermNo.value.trim();
      const quarter = newPeriodQuarter.value.trim();
      const from = newPeriodFrom.value.trim();
      const to = newPeriodTo.value.trim();

      const titlePreview = document.getElementById('new-period-title-preview');
      const labelPreview = document.getElementById('new-period-label-preview');

      if (titlePreview) {
        titlePreview.textContent = term && quarter
          ? `${term}期${quarter} 開発インセンティブ ランキング`
          : '-';
      }

      if (labelPreview) {
        labelPreview.textContent = from && to
          ? `${from.replace('-', '/')}～${to.replace('-', '/')}`
          : '-';
      }
    };

    // 入力フィールドのプレビュー更新
    [newPeriodTermNo, newPeriodQuarter, newPeriodFrom, newPeriodTo].forEach(el => {
      if (el) el.addEventListener('change', window.updateNewPeriodPreview);
      if (el) el.addEventListener('input', window.updateNewPeriodPreview);
    });

    // キャンセルボタン
    if (newPeriodCancelBtn) {
      newPeriodCancelBtn.addEventListener('click', () => {
        newPeriodModal.classList.add('hidden');
      });
    }

    // OK ボタン
    if (newPeriodOkBtn) {
      newPeriodOkBtn.addEventListener('click', async () => {
        const errorMsg = document.getElementById('new-period-error');

        // 入力チェック
        const term = newPeriodTermNo.value.trim();
        const quarter = newPeriodQuarter.value.trim();
        const from = newPeriodFrom.value.trim();
        const to = newPeriodTo.value.trim();

        let errors = [];
        if (!term || term === '') {
          errors.push('期を入力してください');
        } else if (!/^[1-9]\d?$/.test(term)) {
          errors.push('期は1～99の数値で入力してください');
        }
        if (!quarter || quarter === '') {
          errors.push('四半期を選択してください');
        }
        if (!from || from === '') {
          errors.push('集計期間の「From」を入力してください');
        }
        if (!to || to === '') {
          errors.push('集計期間の「To」を入力してください');
        }
        if (from && to && from >= to) {
          errors.push('集計期間は「From」<「To」である必要があります');
        }

        // エラーが存在する場合
        if (errors.length > 0) {
          if (errorMsg) {
            errorMsg.innerHTML = '<strong>入力エラー：</strong><br/>' + errors.map(e => '・' + e).join('<br/>');
            errorMsg.classList.remove('hidden');
          }
          return;
        }

        // エラーメッセージをクリア
        if (errorMsg) {
          errorMsg.textContent = '';
          errorMsg.classList.add('hidden');
        }

        newPeriodOkBtn.disabled = true;
        try {
          // ① /api/admin/start-new-period を実行（アーカイブ保存、draft リセット）
          const startRes = await adminFetch('/api/admin/start-new-period', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              termNo: parseInt(term),
              quarter,
              periodLabel: `${term}期${quarter}`,
              periodKey: `${term}_${quarter.replace(/[^\w]/g, '')}`
            }),
          });

          const startData = await startRes.json();
          if (!startRes.ok || !startData.ok) {
            if (errorMsg) {
              errorMsg.innerHTML = '<strong>新期開始に失敗しました：</strong><br/>' + (startData.error || startData.message);
              errorMsg.classList.remove('hidden');
            }
            return;
          }

          // ② モーダルの入力値をメインフォーム要素にセット（安全に値をセット）
          const mainTermNo = document.getElementById('cfg-term-no');
          const mainQuarterSelect = document.getElementById('cfg-quarter-select');
          const mainPeriodFrom = document.getElementById('cfg-period-from');
          const mainPeriodTo = document.getElementById('cfg-period-to');

          if (mainTermNo) mainTermNo.value = term;
          if (mainQuarterSelect) mainQuarterSelect.value = quarter;
          if (mainPeriodFrom) mainPeriodFrom.value = from;
          if (mainPeriodTo) mainPeriodTo.value = to;

          // プレビュー更新（window スコープから呼び出し）
          if (typeof window.updateNewPeriodPreview === 'function') {
            window.updateNewPeriodPreview();
          }

          // ③ 新期情報を保存（window スコープから呼び出し）
          const success = await window.saveDisplayConfig();
          if (!success) {
            if (errorMsg) {
              errorMsg.innerHTML = '<strong>設定の保存に失敗しました</strong>';
              errorMsg.classList.remove('hidden');
            }
            return;
          }

          // ④ モーダルを非表示
          newPeriodModal.classList.add('hidden');

          // 【v7.2.9】新期処理完了後にCSV取込タブへ自動切り替え
          sessionStorage.setItem('activeTab', 'admin');
          sessionStorage.setItem('activeSubTab', 'admin-tab-import');

          // ⑤ 1秒後にページをリロード
          setTimeout(() => {
            location.reload();
          }, 1000);
        } catch (err) {
          if (errorMsg) {
            errorMsg.innerHTML = '<strong>エラーが発生しました：</strong><br/>' + escapeHtml(err.message);
            errorMsg.classList.remove('hidden');
          }
          console.error('新期開始処理エラー:', err);
        } finally {
          newPeriodOkBtn.disabled = false;
        }
      });
    }

    // 背景クリック時に閉じる
    newPeriodModal.addEventListener('click', (e) => {
      if (e.target === newPeriodModal) {
        newPeriodModal.classList.add('hidden');
      }
    });
  }

  // モーダルを初期化
  initNewPeriodModal();
}

/**
 * Googleスプレッドシート連携の取込元（種別ごと）
 * 画面の ID 規則は sheet-{種別}-{部品名}（部品: id / name / meta / edit / save / cancel / sync / alert / body）
 */
const SHEET_SOURCES = {
  'extract-all': { label: '抽出データ(ALL)', apiBase: '/api/admin/extract-all' },
  'employee-master': { label: '社員マスタ', apiBase: '/api/admin/employee-master' },
};

/** 保存済みの取込元設定（種別ごと。未設定時は ID 空） */
const savedSheetConfig = {
  'extract-all': { spreadsheetId: '', sheetName: '' },
  'employee-master': { spreadsheetId: '', sheetName: '' },
};

/** 取込元の画面要素を取得する */
function sheetEl(kind, part) {
  return document.getElementById(`sheet-${kind}-${part}`);
}

/**
 * Google Sheets OAuth 2.0 連携の初期化
 */
function initGoogleSheetsOAuth() {
  // ページ読み込み時に認証状態を確認
  checkGoogleAuthStatus();

  // Google ログインボタンの イベントハンドラー
  const btnLogin = document.getElementById('btn-google-login');
  if (btnLogin) {
    btnLogin.addEventListener('click', handleGoogleLogin);
  }

  // Google 連携解除ボタンのイベントハンドラー
  const btnDisconnect = document.getElementById('btn-google-disconnect');
  if (btnDisconnect) {
    btnDisconnect.addEventListener('click', handleGoogleDisconnect);
  }

  // 種別ごとに「変更」「保存」「キャンセル」「取込」のイベントを登録する
  Object.keys(SHEET_SOURCES).forEach((kind) => {
    const on = (part, handler) => {
      const el = sheetEl(kind, part);
      if (el) el.addEventListener('click', handler);
    };
    on('edit', () => setSheetEditing(kind, true));
    on('save', () => handleSaveSheetConfig(kind));
    on('cancel', () => {
      restoreSheetInputs(kind);
      setSheetEditing(kind, false);
    });
    on('sync', () => handleSyncSheet(kind));
    on('open', () => openSheetInNewTab(kind));
  });
}

/**
 * 保存済みのスプレッドシートを別タブで開く
 * ID が未保存のときは何もしない（ボタンも表示されない）
 * @param {string} kind - 種別
 */
function openSheetInNewTab(kind) {
  const spreadsheetId = savedSheetConfig[kind].spreadsheetId;
  if (!spreadsheetId) return;
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * 取込元の入力欄（ID・シート名）の編集状態を切り替える
 * 既定は読み取り専用。編集中は取込ボタンを無効にし、保存前の値で取り込ませない。
 * @param {string} kind - 種別（SHEET_SOURCES のキー）
 * @param {boolean} editing - true で編集可能にする
 */
function setSheetEditing(kind, editing) {
  const idInput = sheetEl(kind, 'id');
  const nameInput = sheetEl(kind, 'name');
  const btnEdit = sheetEl(kind, 'edit');
  const btnSave = sheetEl(kind, 'save');
  const btnCancel = sheetEl(kind, 'cancel');
  const btnSync = sheetEl(kind, 'sync');
  const btnOpen = sheetEl(kind, 'open');
  if (!idInput || !nameInput || !btnEdit || !btnSave || !btnCancel || !btnSync) return;

  [idInput, nameInput].forEach((input) => {
    input.readOnly = !editing;
    input.classList.toggle('bg-slate-100', !editing);
    input.classList.toggle('bg-white', editing);
  });
  btnEdit.classList.toggle('hidden', editing);
  btnSave.classList.toggle('hidden', !editing);
  btnCancel.classList.toggle('hidden', !editing);
  btnSync.disabled = editing || !savedSheetConfig[kind].spreadsheetId;
  // 「シートを開く」は保存済みの ID がある場合のみ表示する
  if (btnOpen) btnOpen.classList.toggle('hidden', !savedSheetConfig[kind].spreadsheetId);
  if (editing) idInput.focus();
}

/**
 * 保存済みの設定を入力欄に反映する
 * @param {string} kind - 種別
 */
function restoreSheetInputs(kind) {
  const idInput = sheetEl(kind, 'id');
  const nameInput = sheetEl(kind, 'name');
  if (idInput) idInput.value = savedSheetConfig[kind].spreadsheetId;
  if (nameInput) nameInput.value = savedSheetConfig[kind].sheetName;
}

/**
 * 保存済みの取込元設定を画面に反映する
 * 未設定のときは編集状態で開き、ID の入力を促す
 * @param {string} kind - 種別
 */
async function loadSheetConfig(kind) {
  if (!isAdminMode) return;

  const alertBox = sheetEl(kind, 'alert');
  try {
    const res = await adminFetch(`${SHEET_SOURCES[kind].apiBase}/sheet-config`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);

    savedSheetConfig[kind] = { spreadsheetId: data.spreadsheetId || '', sheetName: data.sheetName || '' };
    restoreSheetInputs(kind);
    renderSheetMeta(kind, data.updatedAt);
    setSheetEditing(kind, !savedSheetConfig[kind].spreadsheetId);
  } catch (err) {
    console.error(`[Sheet Config] 読み込みエラー (${kind}):`, err);
    showAlert(alertBox, 'error', '<b>スプレッドシート設定の読み込みに失敗しました</b>', [err.message]);
  }
}

/**
 * 最終保存日時の表示を更新する（未設定時は入力を促す文言）
 * @param {string} kind - 種別
 * @param {string|null} updatedAt - 保存日時（JST の ISO 文字列）
 */
function renderSheetMeta(kind, updatedAt) {
  const meta = sheetEl(kind, 'meta');
  if (!meta) return;
  if (!savedSheetConfig[kind].spreadsheetId) {
    meta.textContent = '未設定です。ID とシート名を入力して「保存」してください。';
    return;
  }
  // 例: 2026-10-27T19:32:00+09:00 → 2026-10-27 19:32
  meta.textContent = updatedAt ? `最終保存: ${updatedAt.slice(0, 16).replace('T', ' ')}` : '';
}

/**
 * 取込元設定（ID・シート名）を保存する（管理画面の「保存」ボタン）
 * @param {string} kind - 種別
 */
async function handleSaveSheetConfig(kind) {
  const idInput = sheetEl(kind, 'id');
  const nameInput = sheetEl(kind, 'name');
  const btnSave = sheetEl(kind, 'save');
  const alertBox = sheetEl(kind, 'alert');
  if (!idInput || !nameInput || !btnSave || !alertBox) return;

  btnSave.disabled = true;
  try {
    const res = await adminFetch(`${SHEET_SOURCES[kind].apiBase}/sheet-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spreadsheetId: idInput.value.trim(), sheetName: nameInput.value.trim() }),
    });
    const data = await res.json();

    if (!res.ok || !data.ok) {
      showAlert(alertBox, 'error', `<b>${escapeHtml(data.message || '保存に失敗しました')}</b>`);
      return;
    }

    savedSheetConfig[kind] = { spreadsheetId: data.spreadsheetId, sheetName: data.sheetName };
    restoreSheetInputs(kind);
    renderSheetMeta(kind, data.updatedAt);
    setSheetEditing(kind, false);
    showAlert(alertBox, 'success', '<b>スプレッドシート設定を保存しました</b>');
  } catch (err) {
    console.error(`[Sheet Config] 保存エラー (${kind}):`, err);
    showAlert(alertBox, 'error', '<b>通信エラーが発生しました</b>', [err.message]);
  } finally {
    btnSave.disabled = false;
  }
}

/**
 * Google 認証状態を確認・UI を更新する
 */
async function checkGoogleAuthStatus() {
  try {
    const res = await adminFetch('/api/admin/google/status');
    const status = await res.json();

    const badge = document.getElementById('google-auth-badge');
    const btnLogin = document.getElementById('btn-google-login');
    const btnDisconnect = document.getElementById('btn-google-disconnect');

    if (!badge) return;

    // 失効理由などの詳細はツールチップで確認できるようにする
    badge.title = status.message || '';

    if (status.connected) {
      // 連携済み
      badge.textContent = '✅ 連携済み';
      badge.className = 'rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700';
      btnLogin.classList.add('hidden');
      btnDisconnect.classList.remove('hidden');
      // 種別ごとに保存済みの ID・シート名を読み込み、取込の欄を表示する
      Object.keys(SHEET_SOURCES).forEach((kind) => {
        sheetEl(kind, 'body').classList.remove('hidden');
        loadSheetConfig(kind);
      });
    } else {
      // 未連携
      badge.textContent = '❌ 未連携';
      badge.className = 'rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700';
      btnLogin.classList.remove('hidden');
      btnDisconnect.classList.add('hidden');
      Object.keys(SHEET_SOURCES).forEach((kind) => sheetEl(kind, 'body').classList.add('hidden'));
    }
  } catch (err) {
    console.error('[Google Auth Status] エラー:', err);
    const badge = document.getElementById('google-auth-badge');
    if (badge) {
      badge.textContent = '⚠️ エラー';
      badge.className = 'rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700';
    }
  }
}

/**
 * Google ログインボタンの クリックハンドラー
 */
async function handleGoogleLogin() {
  try {
    const res = await adminFetch('/api/admin/google/auth-url');
    const data = await res.json();

    if (data.url) {
      // Google ログイン画面へリダイレクト
      window.location.href = data.url;
    } else {
      alert('Google 認証 URL の取得に失敗しました');
    }
  } catch (err) {
    console.error('[Google Login] エラー:', err);
    alert(`エラー: ${err.message}`);
  }
}

/**
 * Google 連携を解除する（管理者交代時に、別の管理者が再連携できるようにする）
 * 解除後は画面を未連携の表示に切り替える。取込元の ID・シート名は残る。
 */
async function handleGoogleDisconnect() {
  if (!isAdminMode) return;
  if (!confirm('Google 連携を解除します。\n解除後は、再度連携するまでスプレッドシートから取り込めません。\n続けますか？')) return;

  const btnDisconnect = document.getElementById('btn-google-disconnect');
  btnDisconnect.disabled = true;
  try {
    const res = await adminFetch('/api/admin/google/disconnect', { method: 'POST' });
    const data = await res.json();

    if (!data.ok) {
      alert(data.message || 'Google 連携の解除に失敗しました');
      return;
    }
    if (data.revoked === false) {
      alert(data.message);
    }
    await checkGoogleAuthStatus();
  } catch (err) {
    console.error('[Google Disconnect] エラー:', err);
    alert(`エラー: ${err.message}`);
  } finally {
    btnDisconnect.disabled = false;
  }
}

/**
 * スプレッドシートの内容を取り込む（抽出データ(ALL)・社員マスタ共通）
 * CSV 取込（handleUpload）と同じ検査・結果表示・画面更新を行う。
 * @param {string} kind - 種別
 */
async function handleSyncSheet(kind) {
  const { label, apiBase } = SHEET_SOURCES[kind];
  const btn = sheetEl(kind, 'sync');
  const alertBox = sheetEl(kind, 'alert');
  if (!btn || !alertBox) return;

  // 保存済みの設定で取り込む（サーバー側が保存済みの値を使う）
  if (!savedSheetConfig[kind].spreadsheetId) {
    showAlert(alertBox, 'error', '<b>スプレッドシートが未設定です。</b>', ['ID とシート名を入力して「保存」してから取込んでください。']);
    return;
  }

  btn.disabled = true;
  showAlert(alertBox, 'warn', `<b>${escapeHtml(label)} をスプレッドシートから取得中…</b>お待ちください。`);

  try {
    const res = await adminFetch(`${apiBase}/sync-spreadsheet-oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();

    if (!res.ok || !data.ok) {
      const errors = data.errors && data.errors.length ? data.errors : ['不明なエラーが発生しました。'];
      if (data.stage === 'fetch') {
        // 取得に失敗（認証・ID・シート名など）
        showAlert(alertBox, 'error', '<b>スプレッドシートの取得に失敗しました。</b>ファイルは更新されていません。', errors);
      } else {
        // 取得はできたがチェックでエラー（CSV 取込と同じ見出し）
        showAlert(alertBox, 'error', `<b>${escapeHtml(data.label || label)} のチェックでエラーが見つかりました。</b>ファイルは更新されていません。`, errors);
      }
      return;
    }

    renderUploadSuccess(alertBox, data);
    await saveDiffReport(data.diffReport);

    // CSV 取込と同じく、ページをリロードせず refreshDraftData() で新データを表示する
    setTimeout(async () => {
      await refreshDraftData();
    }, 1000);
  } catch (err) {
    console.error(`[Sheets連携] エラー (${kind}):`, err);
    showAlert(alertBox, 'error', '<b>通信エラーが発生しました</b>', [err.message]);
  } finally {
    btn.disabled = false;
  }
}

/**
 * 取込成功の結果を描画する（CSV 取込・スプレッドシート取込で共用）
 * 社員マスタは「社員総数」（登録人数）、ほかは「対象社員数」を表示する。
 * @param {HTMLElement} alertBox - 結果を表示する要素
 * @param {object} data - 取込成功時の応答
 */
function renderUploadSuccess(alertBox, data) {
  const extra = data.kind === 'employee-master'
    ? [`社員総数: ${data.masterEmployeeCount}名`]
    : [`対象社員数: ${data.totalEmployees} 名`];
  if (data.warnings && data.warnings.length) extra.push(...data.warnings.map((w) => `⚠️ ${w}`));
  showAlert(alertBox, 'success', `<b>${escapeHtml(data.label)} を更新しました。</b>下書きランキングを再集計しました。`, extra);
}

/**
 * 差異レポートを PC 側へ保存させる（サーバーにはファイルを残さない・v7.3.21）
 * @param {{filename: string, csvBase64: string}|null} diffReport - 差異が無ければ null
 */
async function saveDiffReport(diffReport) {
  if (!diffReport) return;
  try {
    const binary = atob(diffReport.csvBase64);
    const csvBytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    await saveCsvFile(csvBytes, diffReport.filename);
  } catch (err) {
    console.warn('[差異レポート] ダウンロードに失敗:', err);
  }
}

/**
 * 開発インセンティブデータを CSV で出力する
 */
async function handleExportIncentiveCsv() {
  const btn = document.getElementById('btn-export-incentive-csv');
  const alertBox = document.getElementById('export-csv-alert');

  btn.disabled = true;
  showAlert(alertBox, 'warn', '<b>CSVを生成中…</b>お待ちください。');

  try {
    const res = await adminFetch('/api/admin/export/incentive-csv', {
      method: 'GET',
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showAlert(alertBox, 'error', `<b>${escapeHtml(data.error || 'エラーが発生しました')}</b>`);
      return;
    }

    // text() だと先頭の BOM が消えて Excel で文字化けするため、バイト列のまま受け取る
    const csvBytes = await res.arrayBuffer();
    // ファイル名の日付は JST（ブラウザの地域設定に関係なく日本時間で作る）
    const timestamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const filename = `インセンティブデータ_${timestamp}.csv`;

    await saveCsvFile(csvBytes, filename);

    showAlert(alertBox, 'success', '<b>✨ CSVファイルを出力しました</b>', [
      filename,
    ]);
  } catch (err) {
    console.error('[CSV出力] エラー:', err);
    showAlert(alertBox, 'error', '<b>エラーが発生しました</b>', [err.message]);
  } finally {
    btn.disabled = false;
  }
}

/**
 * CSV ファイルを保存（showSaveFilePicker + フォールバック）
 */
async function saveCsvFile(csvBytes, defaultFilename) {
  // サーバーが付けた BOM を含むバイト列をそのまま保存する
  const blob = new Blob([csvBytes], { type: 'text/csv;charset=utf-8;' });

  if ('showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: defaultFilename,
        types: [{
          description: 'CSV Files',
          accept: { 'text/csv': ['.csv'] },
        }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('[showSaveFilePicker] 失敗、従来のダウンロードにフォールバック:', err);
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** ファイルをbase64化してサーバーに送信し、結果アラートを描画する。 */
async function handleUpload(kind, zone, file) {
  // 集計.csv の手動アップロードは禁止（v2.17.0 以降、自動生成キャッシュ化）
  if (kind === 'shuukei') {
    const alertBox = document.querySelector(`.dz-alert[data-kind="${kind}"]`);
    showAlert(alertBox, 'error', '<b>集計.csv の手動アップロードは廃止されました。</b>', [
      '集計.csv はマスタ変更時に自動生成されます。',
      '「マスタ変更」タブでマスタを編集すると、自動的に集計.csv が再生成されます。',
    ]);
    return;
  }

  const alertBox = document.querySelector(`.dz-alert[data-kind="${kind}"]`);
  const fileLabel = zone.querySelector('.dz-file');

  if (!/\.csv$/i.test(file.name)) {
    showAlert(alertBox, 'error', '<b>CSVファイルを選択してください。</b>', [`選択されたファイル: ${escapeHtml(file.name)}`]);
    return;
  }

  fileLabel.hidden = false;
  fileLabel.textContent = `📄 ${file.name}`;
  zone.classList.add('dz-busy');
  showAlert(alertBox, 'warn', `<b>${escapeHtml(file.name)}</b> をチェック中…`);

  try {
    const base64 = await fileToBase64(file);
    const res = await adminFetch('/api/admin/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, filename: file.name, base64 }),
    });

    // ルート未反映（404）や非JSON応答を先に検知し、原因が分かるメッセージを出す。
    // 例: サーバーを再起動していないと /api/admin/upload が 404（HTML）を返し、
    //     そのまま res.json() するとパース例外になり原因が分かりにくい。
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      if (res.status === 404) {
        showAlert(alertBox, 'error', '<b>アップロード機能がサーバーに反映されていません。</b>', [
          'サーバーを再起動してください（npm start もしくは npm run dev）。',
          `応答: HTTP ${res.status}`,
        ]);
      } else {
        showAlert(alertBox, 'error', '<b>サーバーから予期しない応答が返りました。</b>', [
          `HTTP ${res.status}`,
        ]);
      }
      return;
    }

    const data = await res.json();

    if (!res.ok || !data.ok) {
      showAlert(
        alertBox,
        'error',
        `<b>${escapeHtml(data.label || file.name)} のチェックでエラーが見つかりました。</b>ファイルは更新されていません。`,
        data.errors || ['不明なエラーが発生しました。']
      );
      return;
    }

    renderUploadSuccess(alertBox, data);
    await saveDiffReport(data.diffReport);

    // 【v7.2.8】CSV アップロード後は動的に警告バナーを更新（リロードなし）
    // ページをリロードせず、refreshDraftData() で新データを取得・表示
    // 遅延時間を1秒に設定してファイル保存を待つ
    setTimeout(async () => {
      await refreshDraftData();
    }, 1000);
  } catch (err) {
    showAlert(alertBox, 'error', '<b>アップロードに失敗しました。</b>', [escapeHtml(err.message)]);
  } finally {
    zone.classList.remove('dz-busy');
  }
}

/** Fileをbase64文字列（データ部のみ）に変換する。 */
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
    reader.readAsDataURL(file);
  });
}

/** 結果アラートを描画する。type: 'error' | 'success' | 'warn'。 */
function showAlert(box, type, headlineHtml, items = []) {
  if (!box) return;
  box.hidden = false;
  box.className = `dz-alert dz-${type === 'success' ? 'success' : type === 'warn' ? 'warn' : 'error'}`;
  const list = items.length
    ? `<ul>${items.map((t) => `<li>${typeof t === 'string' && t.startsWith('<') ? t : escapeHtml(t)}</li>`).join('')}</ul>`
    : '';
  box.innerHTML = `<div>${headlineHtml}</div>${list}`;
}

/** ランキングデータを再取得して画面を更新する（本番公開データ）。 */
async function refreshData() {
  try {
    // 【v7.2.9修復】period パラメータを保持（アーカイブ表示時も同じデータを取得）
    const apiUrl = currentPeriodKey
      ? `/api/ranking?period=${encodeURIComponent(currentPeriodKey)}`
      : '/api/ranking';
    const res = await fetch(apiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    render(await res.json());
  } catch (err) {
    console.error('再取得に失敗:', err);
  }
}

/** 下書きランキングデータを再取得して画面を更新する（管理画面用）。 */
async function refreshDraftData() {
  try {
    const res = await adminFetch('/api/admin/draft-data');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    render(await res.json());
  } catch (err) {
    console.error('下書きデータの再取得に失敗:', err);
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ===== データ修正・検索機能 =====

/** グローバル状態: 現在検索中のすべての社員データ
 * /api/admin/draft-data から取得した allEmployees 配列
 * 対象・対象外両方の社員が含まれる（検索画面用）
 */
let allEmployeesData = [];

/** グローバル状態: unified_store.json の overrides.employees の内容
 * 形式: { employeeId: { isTarget: boolean, johoKaten: number } }
 * 検索結果表示時に各社員の「対象」「対象外」ステータスを判定するのに使用
 */
let employeeOverrides = {};

/** 検索機能を初期化 */
function initDataSearch() {
  const searchBtn = document.getElementById('search-btn');
  const deptCdInput = document.getElementById('search-dept-cd');
  const empIdInput = document.getElementById('search-emp-id');
  const empNameInput = document.getElementById('search-emp-name');

  if (!searchBtn) return;

  searchBtn.addEventListener('click', performSearch);

  // Enterキーでも検索できるように
  [deptCdInput, empIdInput, empNameInput].forEach((input) => {
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          performSearch();
        }
      });
    }
  });
}

/** 検索件数を表示（null 指定で非表示） */
function setSearchCount(elementId, count) {
  const el = document.getElementById(elementId);
  if (el) el.textContent = count === null ? '' : `検索結果件数：${count}件`;
}

/** 検索を実行 */
async function performSearch() {
  const deptCd = document.getElementById('search-dept-cd')?.value.trim() || '';
  const empId = document.getElementById('search-emp-id')?.value.trim() || '';
  const empName = document.getElementById('search-emp-name')?.value.trim() || '';
  const targetType = document.getElementById('search-target-type')?.value || ''; // v2.20.0: 対象区分フィルタ
  const resultsContainer = document.getElementById('search-results-container');
  const resultsBody = document.getElementById('search-results-body');

  if (!resultsContainer || !resultsBody) return;

  // 下書きデータ（overrides 適用済み）を取得
  let data = null; // 後のスコープで参照するため、ここで宣言
  try {
    const res = await adminFetch('/api/admin/draft-data');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json(); // let data ではなく data = で割り当て
    // 検索用：全社員データを使用（対象・対象外問わず）
    allEmployeesData = data.allEmployees || data.ranking || [];

  } catch (err) {
    console.error('下書きデータの取得に失敗:', err);
    resultsBody.innerHTML = '<tr><td colspan="6" class="px-4 py-4 text-center text-red-600">データ取得に失敗しました</td></tr>';
    resultsContainer.classList.remove('hidden');
    setSearchCount('search-count-employee', null);
    return;
  }

  // フィルタリング
  let filtered = allEmployeesData;

  if (deptCd) {
    filtered = filtered.filter((emp) => emp['部署CD']?.toLowerCase().includes(deptCd.toLowerCase()));
  }
  if (empId) {
    filtered = filtered.filter((emp) => emp['社員番号']?.includes(empId));
  }
  if (empName) {
    filtered = filtered.filter((emp) => emp['社員名']?.includes(empName));
  }
  // v2.20.0: 対象区分フィルタリング
  if (targetType) {
    filtered = filtered.filter((emp) => {
      const isTarget = !emp['不備']; // 不備=false なら対象
      if (targetType === '1') return isTarget; // 対象のみ
      if (targetType === '0') return !isTarget; // 対象外のみ
      return true;
    });
  }

  // ソート用カラムの追加（ソートが正確に動作するようにデータを正規化）【v5.2.2】
  filtered = filtered.map((emp) => {
    // 部署CD：複数キー形式に対応
    emp['部署CD'] = emp['部署CD'] || emp.dept_cd || emp.deptCode || emp.department_code || '—';
    // 対象区分：isTarget 判定から導出
    const isTarget = !(emp['不備'] === true || emp['対象区分'] === '対象外');
    emp['対象区分'] = isTarget ? '対象' : '対象外';
    return emp;
  });

  // ソート処理（ユーザーがヘッダーをクリックした場合）
  filtered = sortTableData(filtered, 'employee');

  // 検索件数を表示
  setSearchCount('search-count-employee', filtered.length);

  // 結果を表示
  if (filtered.length === 0) {
    resultsBody.innerHTML = '<tr><td colspan="12" class="px-2 py-4 text-center text-slate-500">検索結果がありません</td></tr>';
  } else {
    const rankingList = data.ranking || []; // ランキングデータを参照

    resultsBody.innerHTML = filtered
      .map((emp) => {
        const empId = emp['社員番号'];
        // 部署CDと部署名：複数のキー名に対応（フォールバック構造）
        const deptCd = emp['部署CD'] || emp.dept_cd || emp.deptCode || emp.department_code || '—';
        const deptName = emp['部署名'] || emp.dept_name || emp.deptName || emp.department_name || '—';
        const hasModification = emp.hasModification ? '✏️' : '';
        // 【v5.0.4修復】不備理由フィールド廃止（employee_master.json の out_of_scope_reason を使用）

        // ✅ API から返されたデータは既に overrides が適用済み
        // 対象区分から直接判定（API で設定された値を優先使用）
        const isTarget = !(emp['不備'] === true || emp['対象区分'] === '対象外');

        // 【v4.0.0修正】ランキングデータから対応する社員を検索、なければ emp から取得
        const rankingData = rankingList.find(r => r['社員番号'] === empId);

        // NaN判定ガード付き数値フォーマット
        const getDisplayValue = (val) => {
          if (val === null || val === undefined || val === '—') return '—';
          const num = Number(val);
          return Number.isNaN(num) ? '—' : num;
        };

        const 品質 = rankingData?.品質 ?? emp?.品質 ?? 0;
        const 生産性 = rankingData?.生産性 ?? emp?.生産性 ?? 0;
        const 収益力 = rankingData?.収益力 ?? emp?.収益力 ?? 0;
        const 上長加点 = rankingData?.上長加点 ?? emp?.上長加点 ?? 0;
        const 合計 = rankingData?.合計 ?? emp?.合計 ?? 0;

        return `
          <tr class="hover:bg-slate-50">
            <td class="w-16 px-2 py-2 text-sm text-center">${escapeHtml(deptCd)}</td>
            <td class="min-w-[120px] px-2 py-2 text-sm">${escapeHtml(deptName)}</td>
            <td class="w-24 px-2 py-2 text-sm font-semibold text-center">${escapeHtml(empId)}</td>
            <td class="min-w-[120px] px-2 py-2 text-sm">${escapeHtml(emp['社員名'])}</td>
            <td class="px-2 py-2 text-sm">
              <span class="inline-block px-2 py-1 rounded text-xs font-semibold ${
                isTarget
                  ? 'bg-green-50 text-green-700 border border-green-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }">
                ${isTarget ? '対象' : '対象外'}
              </span>
            </td>
            <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(品質)}</td>
            <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(生産性)}</td>
            <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(収益力)}</td>
            <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(上長加点)}</td>
            <td class="w-24 px-3 py-2 text-right font-semibold text-sm">${fmtPt(合計)}</td>
            <td class="px-3 py-2 text-center text-sm">
              <button type="button" class="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-bold text-slate-800 bg-slate-200 hover:bg-slate-300 transition"
                onclick="openEditModal('${empId}')">
                ✏️ 詳細編集
              </button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  resultsContainer.classList.remove('hidden');

  // 【v6.0.0】ソート情報を復元（リロード後にソート順を保持）
  const savedSortInfo = sessionStorage.getItem('sortInfo');
  if (savedSortInfo) {
    try {
      const sortInfo = JSON.parse(savedSortInfo);
      // tableSort オブジェクトを更新
      tableSort['employee'] = {
        key: sortInfo.sortColumn || 'empId',
        ascending: sortInfo.sortDirection === 'asc',
      };
      // 検索結果を再度ソート＆表示
      const resortedData = sortTableData(filtered, 'employee');
      // 再度テーブルを描画
      resultsBody.innerHTML = resortedData
        .map((emp) => {
          // 前のレンダリングロジックと同じ（詳細は既存の performSearch のロジック参照）
          const empId = emp['社員番号'];
          const deptCd = emp['部署CD'] || emp.dept_cd || emp.deptCode || emp.department_code || '—';
          const deptName = emp['部署名'] || emp.dept_name || emp.deptName || emp.department_name || '—';
          const isTarget = !(emp['不備'] === true || emp['対象区分'] === '対象外');
          const rankingData = data.ranking?.find(r => r['社員番号'] === empId);
          const getDisplayValue = (val) => {
            if (val === null || val === undefined || val === '—') return '—';
            const num = Number(val);
            return Number.isNaN(num) ? '—' : num;
          };
          const 品質 = rankingData?.品質 ?? emp?.品質 ?? 0;
          const 生産性 = rankingData?.生産性 ?? emp?.生産性 ?? 0;
          const 収益力 = rankingData?.収益力 ?? emp?.収益力 ?? 0;
          const 上長加点 = rankingData?.上長加点 ?? emp?.上長加点 ?? 0;
          const 合計 = rankingData?.合計 ?? emp?.合計 ?? 0;
          return `
            <tr class="hover:bg-slate-50">
              <td class="w-16 px-2 py-2 text-sm text-center">${escapeHtml(deptCd)}</td>
              <td class="min-w-[120px] px-2 py-2 text-sm">${escapeHtml(deptName)}</td>
              <td class="w-24 px-2 py-2 text-sm font-semibold text-center">${escapeHtml(empId)}</td>
              <td class="min-w-[120px] px-2 py-2 text-sm">${escapeHtml(emp['社員名'])}</td>
              <td class="px-2 py-2 text-sm">
                <span class="inline-block px-2 py-1 rounded text-xs font-semibold ${
                  isTarget
                    ? 'bg-green-50 text-green-700 border border-green-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }">
                  ${isTarget ? '対象' : '対象外'}
                </span>
              </td>
              <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(品質)}</td>
              <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(生産性)}</td>
              <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(収益力)}</td>
              <td class="w-20 px-3 py-2 text-right text-sm">${fmtPt(上長加点)}</td>
              <td class="w-24 px-3 py-2 text-right font-semibold text-sm">${fmtPt(合計)}</td>
              <td class="px-3 py-2 text-center text-sm">
                <button type="button" class="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-bold text-slate-800 bg-slate-200 hover:bg-slate-300 transition"
                  onclick="openEditModal('${empId}')">
                  ✏️ 詳細編集
                </button>
              </td>
            </tr>
          `;
        })
        .join('');
      sessionStorage.removeItem('sortInfo'); // 一度だけ使用
    } catch (err) {
      console.warn('ソート情報の復元に失敗:', err);
    }
  }
}

/** 社員情報の手修正データを保存 */
async function saveEmployeeOverrides() {
  const empIdEl = document.getElementById('modal-emp-id');
  const targetYes = document.getElementById('modal-target-yes');
  const targetNo = document.getElementById('modal-target-no');
  const managerBonus = document.getElementById('modal-manager-bonus');
  const saveBtn = document.getElementById('modal-save-btn');

  if (!empIdEl) return;

  // 社員番号を取得（ヘッダーから「社員番号: 00056025」形式）
  const empIdText = empIdEl.textContent || '';
  const employeeId = empIdText.replace('社員番号: ', '').trim();

  if (!employeeId) {
    alert('社員番号を特定できません');
    return;
  }

  // 対象/対象外を判定
  const isTarget = targetYes ? targetYes.checked : false;
  const targetType = isTarget ? '対象' : '対象外';

  // 対象外理由を取得
  const reasonEl = document.getElementById('modal-reason');
  const outOfScopeReason = reasonEl ? reasonEl.value.trim() : '';

  // 上長加減点を取得（空欄の場合は undefined）
  const managerBonusValue = managerBonus ? managerBonus.value.trim() : '';
  const jochoKaten = managerBonusValue === '' ? undefined : parseFloat(managerBonusValue);

  // バリデーション（undefined の場合はスキップ）
  if (jochoKaten !== undefined && (isNaN(jochoKaten) || jochoKaten < -30 || jochoKaten > 30)) {
    alert('上長加減点は -30 ～ +30 の範囲で入力してください');
    return;
  }

  // 上長加減点コメント（任意）
  const managerBonusCommentEl = document.getElementById('modal-manager-bonus-comment');
  const jochoKatenComment = managerBonusCommentEl ? managerBonusCommentEl.value.trim() : '';

  if (!isTarget && !outOfScopeReason) {
    alert('対象外を選択した場合、対象外理由を入力してください');
    return;
  }

  // ボタンを無効化
  if (saveBtn) saveBtn.disabled = true;

  try {

    // Step 2: 工番別ステータス情報を収集
    const projectStatuses = [];
    const projectCheckboxes = document.querySelectorAll('.project-target-check');

    projectCheckboxes.forEach((checkbox) => {
      const workNo = checkbox.getAttribute('data-work-no');
      const row = checkbox.closest('tr');

      const isTarget = checkbox.checked; // 【修復v3.0.1】チェック ON = 対象（isTarget=true）

      // 同じ行から対象外理由と対工期を取得
      const reasonInput = row.querySelector('.project-reason-input');
      const reason = reasonInput ? reasonInput.value.trim() : '';

      // 【v5.0.6新規】対工期を収集（workNo を使用して確実に取得）
      const progressInput = row.querySelector('.project-progress-input');
      const progressValue = progressInput ? progressInput.value.trim() : '';
      const progress = progressValue ? parseFloat(progressValue) : null;

      // 【v7.3.9】ALL由来判定を収集（対象化時は false に変換）
      const isFromAllData = row.getAttribute('data-is-from-all-data') === 'true';

      projectStatuses.push({
        workNo: workNo,
        isTarget: isTarget, // チェック ON = true（対象）、OFF = false（対象外）
        reason: !isTarget ? reason : '', // 対象外の場合のみ理由を保存
        progress: Number.isFinite(progress) ? progress : null,  // 対工期を追加
        // 【v7.3.9】ALL由来で対象化時は false に（集計対象扱い）
        isFromAllData: isFromAllData && isTarget ? false : (isFromAllData ? true : false)
      });
    });

    // Phase 3 改修: employee_master.json 駆動型 API に変更
    // POST /api/admin/employee-master/update を呼び出し
    const res = await adminFetch('/api/admin/employee-master/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        empNo: employeeId,
        targetType: targetType,
        outOfScopeReason: outOfScopeReason,
        jochoKaten: jochoKaten,
        jochoKatenComment: jochoKatenComment,
        projectStatuses: projectStatuses, // Step 2: 工番ステータスを追加
      }),
    });

    const data = await res.json();

    if (!res.ok || !data.ok) {
      console.error('API エラー:', data.error);
      alert(`保存に失敗しました: ${data.error || '不明なエラー'}`);
      return;
    }

    // 成功メッセージ
    alert(`💾 社員 ${employeeId} の情報を保存しました\n（employee_master.json に反映）`);

    // モーダルを閉じる
    closeEditModal();

    // 【v7.3.3新規】タブ状態・検索条件・スクロール位置を保持した部分更新
    // 現在アクティブなサブタブを取得
    const activeSubTab = document.querySelector('.admin-sub-tab-active');
    const activeTabId = activeSubTab ? activeSubTab.id : 'admin-tab-edit';

    // タブ別の部分更新を実行
    if (activeTabId === 'admin-tab-edit') {
      // 「社員情報更新」タブの場合：検索結果を再表示
      // スクロール位置を保持
      const searchResultsContainer = document.getElementById('search-results-container');
      const scrollTop = searchResultsContainer ? searchResultsContainer.scrollTop : 0;

      // 検索条件を保持してパフォーマンスサーチを再呼び出し
      await performSearch();

      // スクロール位置を復元
      if (searchResultsContainer) {
        setTimeout(() => {
          searchResultsContainer.scrollTop = scrollTop;
        }, 0);
      }
    } else if (activeTabId === 'admin-tab-work') {
      // 「対工期入力」タブの場合：何もしない（既にアクティブなので保持される）
      // タブ状態が保持されることを確認
    } else if (activeTabId === 'admin-tab-inspection') {
      // 「明細検証一覧」タブの場合：検証リストを再表示
      const inspectionResultsContainer = document.getElementById('search-inspection-results-container');
      const scrollTop = inspectionResultsContainer ? inspectionResultsContainer.scrollTop : 0;

      // 検証リストを再取得・表示（検索条件を保持したまま）
      await searchInspectionDetails();

      if (inspectionResultsContainer) {
        setTimeout(() => {
          inspectionResultsContainer.scrollTop = scrollTop;
        }, 0);
      }
    } else {
      // その他のタブ（マスタ管理、インポート等）の場合は何もしない
    }
  } catch (err) {
    alert(`保存に失敗しました: ${err.message}`);
    console.error('保存エラー:', err);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

/** 詳細編集モーダルを開く */
async function openEditModal(employeeId) {
  // 【修復】allEmployeesData を最新化してから検索（明細検証一覧等から呼ばれた場合に対応）
  try {
    const res = await adminFetch('/api/admin/draft-data');
    if (res.ok) {
      const apiData = await res.json();
      allEmployeesData = apiData.allEmployees || apiData.ranking || [];
    }
  } catch (err) {
    console.warn('allEmployeesData 更新に失敗（既存データで続行）:', err);
  }

  const emp = allEmployeesData.find((e) => e['社員番号'] === employeeId);
  if (!emp) {
    console.error('社員が見つかりません:', employeeId);
    return;
  }

  // ランキングデータを取得（ポイント値表示用）
  let rankingData = null;
  try {
    const res = await adminFetch('/api/admin/draft-data');
    if (res.ok) {
      const apiData = await res.json();
      const ranking = apiData.ranking || [];
      rankingData = ranking.find(r => r['社員番号'] === employeeId) || null;
    }
  } catch (err) {
    console.error('ランキングデータ取得エラー:', err);
  }

  // ヘッダー情報を設定
  const empIdEl = document.getElementById('modal-emp-id');
  const empNameEl = document.getElementById('modal-emp-name');
  if (empIdEl) empIdEl.textContent = `社員番号: ${escapeHtml(emp['社員番号'])}`;
  if (empNameEl) empNameEl.textContent = escapeHtml(emp['社員名']);

  // 読取専用情報を設定
  const deptCdEl = document.getElementById('modal-dept-cd');
  const deptNameEl = document.getElementById('modal-dept-name');
  const skillPositionEl = document.getElementById('modal-skill-position');

  if (deptCdEl) deptCdEl.textContent = escapeHtml(emp['部署CD'] || '—');
  if (deptNameEl) deptNameEl.textContent = escapeHtml(emp['部署名'] || '—');
  if (skillPositionEl) skillPositionEl.textContent = escapeHtml(emp['スキルポジション'] || '—');

  // 編集可能情報を設定
  const targetYes = document.getElementById('modal-target-yes');
  const targetNo = document.getElementById('modal-target-no');
  const managerBonus = document.getElementById('modal-manager-bonus');

  if (targetYes && targetNo) {
    // 【修復v5.0.0】対象/対象外判定：サーバーAPI の対象区分を最優先に参照
    // 複数の形式に対応し、overrides が確実に反映されるよう改善
    const isOutOfScope =
      emp['不備'] === true ||             // allEmployeesData の 不備フラグ（最優先）
      emp['対象区分'] === '対象外' ||     // allEmployeesData の 対象区分（サーバーAPI）
      emp.targetType === '対象外' ||      // employee_master.json の targetType（レガシー）
      emp.target_type === '対象外';       // 別の形式の targetType（レガシー）

    if (isOutOfScope) {
      targetNo.checked = true;
      targetYes.checked = false;
    } else {
      targetYes.checked = true;
      targetNo.checked = false;
    }
  }

  if (managerBonus) {
    managerBonus.value = emp['上長加点'] || 0;
  }

  // 上長加減点コメントを設定（未入力時は空欄）
  const managerBonusComment = document.getElementById('modal-manager-bonus-comment');
  if (managerBonusComment) {
    managerBonusComment.value = emp['上長加減点コメント'] || '';
  }

  // 対象外理由を設定（Phase 3 改修）【v5.0.4修復: employee_master.json から取得】
  const reasonEl = document.getElementById('modal-reason');
  if (reasonEl) {
    // 対象外社員の場合、employee_master.json の out_of_scope_reason を設定
    if (emp['不備']) {
      reasonEl.value = emp.out_of_scope_reason || emp['対象外理由'] || '';
      reasonEl.disabled = false; // 編集可能
    } else {
      reasonEl.value = '';
      reasonEl.disabled = true; // 対象者は入力不可
    }
  } else {
    console.error('[ERROR] modal-reason フィールドが見つかりません');
  }

  // 【v4.0.0追加】対象/対象外ラジオボタン変更時に disabled 状態を制御
  if (targetYes && targetNo && reasonEl) {
    targetYes.addEventListener('change', () => {
      if (targetYes.checked) {
        reasonEl.disabled = true;  // 対象：入力不可
        reasonEl.value = '';        // 値をクリア
      }
    });
    targetNo.addEventListener('change', () => {
      if (targetNo.checked) {
        reasonEl.disabled = false;  // 対象外：入力可能
        reasonEl.focus();           // フォーカスを移す
      }
    });
  }

  // 【新規】ランキングポイント情報を表示（v4.0.0）
  const qualityPtEl = document.getElementById('modal-quality-pt');
  const productivityPtEl = document.getElementById('modal-productivity-pt');
  const revenuePtEl = document.getElementById('modal-revenue-pt');
  const totalPtEl = document.getElementById('modal-total-pt');
  const totalHoursEl = document.getElementById('modal-total-hours');
  const revenueHoursEl = document.getElementById('modal-revenue-hours');
  const revenueScaleEl = document.getElementById('modal-revenue-scale');

  if (rankingData) {
    // 対象者の場合：ランキングポイントを表示
    if (qualityPtEl) qualityPtEl.textContent = fmtPt(rankingData.品質 ?? '—');
    if (productivityPtEl) productivityPtEl.textContent = fmtPt(rankingData.生産性 ?? '—');
    if (revenuePtEl) revenuePtEl.textContent = fmtPt(rankingData.収益力 ?? '—');
    if (totalPtEl) totalPtEl.textContent = fmtPt(rankingData.合計 ?? '—');

    // 計算サマリー
    // 総労働時間 = details 全体の総労働時間の合計
    const totalHours = (rankingData.details || []).reduce((sum, d) => sum + (d.総労働時間 || 0), 0);
    if (totalHoursEl) totalHoursEl.textContent = fmtHours(totalHours);

    // 収益対応時間 = details 全体の収益対応時間の合計
    const revenueHours = (rankingData.details || []).reduce((sum, d) => sum + (d.収益対応時間 || 0), 0);
    if (revenueHoursEl) revenueHoursEl.textContent = fmtHours(revenueHours);

    // 収益規模 = 対象工番（対象FLG !== 0）の収益金額合計
    const revenueScale = (rankingData.details || [])
      .filter(d => d.対象FLG !== 0)
      .reduce((sum, d) => sum + (d.収益金額 || 0), 0);
    if (revenueScaleEl) revenueScaleEl.textContent = fmtYen(revenueScale);
  } else {
    // 対象外社員の場合：全て「—」表示
    [qualityPtEl, productivityPtEl, revenuePtEl, totalPtEl, totalHoursEl, revenueHoursEl, revenueScaleEl].forEach(el => {
      if (el) el.textContent = '—';
    });
  }

  // 工番明細を設定（details と 対象外案件を統合表示）
  // ⚠️ 重要: projectsBody の innerHTML をクリアしてから行を追加します。
  // 基本情報エリア全体の HTML は上書きせず、只フィールド値のセットのみを行います。
  const projectsBody = document.getElementById('modal-projects-body');
  if (projectsBody) {
    projectsBody.innerHTML = '';

    // 対象工番（details）を表示
    // 【修復v3.0.5】unified_store の工番別フラグ（overrides.projects）を反映
    if (emp.details && emp.details.length > 0) {
      // 【v7.3.x新規】工番明細をソート（第1: 対象FLG、第2: isFromAllData、第3以降: CSV元の順序保持）
      // 第1ソート: 対象FLG=1（集計対象工番）を上に
      // 第2ソート: isFromAllData=false（CSV登録工番）を上に
      // 第3以降: CSV元の行順を保持
      emp.details.sort((a, b) => {
        // 第1ソート: 対象FLG（1 = 集計対象 が上に）
        const targetA = a.対象FLG === 1;
        const targetB = b.対象FLG === 1;
        if (targetA !== targetB) {
          return targetA ? -1 : 1;  // true が上（降順）
        }
        // 第2ソート: isFromAllData（false を上に）
        if (a.isFromAllData !== b.isFromAllData) {
          return a.isFromAllData ? 1 : -1;  // false が上（昇順）
        }
        // 第3以降: 元のCSV行順を保持（JavaScriptの安定ソートで自動保持）
        return 0;
      });

      emp.details.forEach((originalDetail, idx) => {
        // 【v5.0.6修復】クロージャー内の参照を確実に保つため、ローカル変数で参照を確保
        const detail = Object.assign({}, originalDetail);
        const workNo = String(detail.工番 || '—').trim();
        const projectName = String(detail.案件名 || '—').trim();

        // 【新規v4.0.0 修復】時間、対工期、品質pt を追加（NaN判定ガード付き）
        const getDetailValue = (val) => {
          if (val === null || val === undefined) return null;
          const num = Number(val);
          return Number.isNaN(num) ? null : num;
        };
        // 【v5.0.11修復】テーブル表示用の時間は「総労働時間」を優先参照
        // 優先度: 総労働時間（全工番の実績） > 算出対象時間（ポイント計算用）
        // 対象外工番も実際の実績時間を表示（0時間の表示誤りを解決）
        const 時間 = getDetailValue(detail.総労働時間) ?? getDetailValue(detail.算出対象時間) ?? null;
        const 対工期 = getDetailValue(detail.対工期);
        const 品質pt = getDetailValue(detail.品質pt) ?? null;

        // 工番固有のIDを生成（form送信時の値を取得するため）
        const checkboxId = `project-target-${idx}`;
        const reasonId = `project-reason-${idx}`;

        // 【修復v3.0.5】unified_store の overrides.projects から工番の isTarget フラグを取得
        // 【v4.1.0】対象FLG=0 の工番はデフォルト対象外に初期化
        let isTargetFromOverrides = true;
        if (detail.対象FLG === 0) {
          isTargetFromOverrides = false;  // 対象FLG=0 のデフォルト：対象外
        }
        // 【v6.0.0修復】unified_store の projectStatus を優先的に取得
        // 優先度: projectStatus（工番別手修正） > detail（CSV+自動設定）
        let reasonFromOverrides = detail['対象外理由'] || '';
        let progressFromOverrides = 対工期;  // デフォルト値：detail.対工期
        if (emp.projectStatuses && Array.isArray(emp.projectStatuses)) {
          const projectStatus = emp.projectStatuses.find(p => String(p.workNo || '').trim() === workNo);
          if (projectStatus) {
            // 【v7.3.5修復】isTarget を反映（unified_store の工番別対象フラグ）
            if (projectStatus.isTarget !== undefined) {
              isTargetFromOverrides = projectStatus.isTarget === true;
            }
            // 【v7.3.5修復】progress を反映（unified_store の工番別対工期）
            if (projectStatus.progress !== undefined && projectStatus.progress !== null) {
              progressFromOverrides = projectStatus.progress;
            }
            // 【優先】unified_store の reason を使用
            if (projectStatus.reason) {
              reasonFromOverrides = projectStatus.reason;
            }
          }
        }

        const row = document.createElement('tr');
        // 【v5.0.0修復】ALL由来工番（isFromAllData === true）には .all-only-row クラスを追加（初期表示時に非表示）
        // CSV登録工番（対象FLG=0含む）は初期状態で表示
        const isAllOnly = detail.isFromAllData === true;
        const rowClass = isAllOnly
          ? 'bg-slate-50 hover:bg-slate-100/50 modal-project-row all-only-row'
          : (isTargetFromOverrides ? 'hover:bg-blue-50/30 modal-project-row' : 'bg-slate-50 hover:bg-slate-100/50 modal-project-row');
        row.className = rowClass;
        if (isAllOnly) row.style.display = 'none';  // 初期状態：ALL由来工番は非表示
        // 【v7.3.9】ALL由来判定を属性で保持（モーダル保存時に使用）
        row.setAttribute('data-is-from-all-data', isAllOnly ? 'true' : 'false');
        const progressInputId = `project-progress-${idx}`;
        row.innerHTML = `
          <td class="px-3 py-2 text-sm font-mono text-slate-700">${escapeHtml(workNo)}</td>
          <td class="px-3 py-2 text-sm text-slate-700">${escapeHtml(projectName)}</td>
          <td class="px-3 py-2 text-right text-sm text-slate-700">${fmtHours(時間)}</td>
          <td class="px-3 py-2 text-right text-sm text-slate-700">
            <input type="number" id="${progressInputId}" class="project-progress-input w-16 px-2 py-1 text-sm border border-slate-200 rounded bg-white text-slate-700 text-right focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200"
              data-work-no="${escapeHtml(workNo)}"
              value="${Number.isFinite(progressFromOverrides) ? parseFloat(progressFromOverrides).toFixed(2) : ''}"
              placeholder="—"
              min="0"
              max="999.99"
              step="0.01">
          </td>
          <td class="px-3 py-2 text-right text-sm font-semibold text-slate-700">${fmtPt(品質pt)}</td>
          <td class="px-3 py-2 text-center">
            <label class="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" id="${checkboxId}" class="project-target-check w-4 h-4 text-green-600 cursor-pointer"
                data-work-no="${escapeHtml(workNo)}" ${isTargetFromOverrides ? 'checked' : ''}>
              <span class="text-xs text-slate-600 font-medium">${isTargetFromOverrides ? '対象' : '対象外'}</span>
            </label>
          </td>
          <td class="px-3 py-2">
            <input type="text" id="${reasonId}" class="project-reason-input w-full px-2 py-1 text-sm border border-slate-200 rounded bg-white text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200"
              data-work-no="${escapeHtml(workNo)}"
              value="${escapeHtml(reasonFromOverrides)}"
              placeholder="理由を入力" ${isTargetFromOverrides ? 'disabled' : ''}>
          </td>
        `;

        projectsBody.appendChild(row);

        // 【v5.0.6新規】対工期入力フィールドのイベントリスナー
        const progressInput = row.querySelector(`#${progressInputId}`);
        if (progressInput) {
          progressInput.addEventListener('change', () => {
            const val = parseFloat(progressInput.value);
            detail.対工期 = Number.isFinite(val) ? val : null;
          });
          progressInput.addEventListener('blur', () => {
            // 小数第2位までに丸める
            const val = parseFloat(progressInput.value);
            if (Number.isFinite(val)) {
              progressInput.value = val.toFixed(2);
              detail.対工期 = val;
            }
          });
        }

        // チェック状態の変更時に理由入力フィールドを enabled/disabled 切り替え
        const checkbox = row.querySelector(`#${checkboxId}`);
        const reasonInput = row.querySelector(`#${reasonId}`);
        const label = row.querySelector(`label`);

        checkbox.addEventListener('change', () => {
          // チェック状態を反転：チェックあり（対象）→ 理由disabled、チェックなし（対象外）→ 理由enabled
          reasonInput.disabled = checkbox.checked;
          if (!checkbox.checked) {
            reasonInput.focus();
          }
          // ラベルテキストを動的に更新（テキストのみ、記号なし）
          label.querySelector('span').textContent = checkbox.checked ? '対象' : '対象外';
          // 行の背景色も動的に更新
          row.className = checkbox.checked ? 'hover:bg-blue-50/30 modal-project-row' : 'bg-slate-50 hover:bg-slate-100/50 modal-project-row';
        });
      });
    }

    // 【v5.0.0修復】ALL由来工番（isIncludedInScoring === false）も details に含まれるため、対象外案件配列は廃止
    // 既存の details 表示ロジック（2297-2369）で全案件を自動処理

    // 工番がない場合のプレースホルダー
    if (!emp.details || emp.details.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = `
        <td colspan="7" class="px-3 py-4 text-center text-sm text-slate-500">
          工番データがありません
        </td>
      `;
      projectsBody.appendChild(emptyRow);
    }
  }

  // 【新規】開発作業外の工番表示切替チェックボックスのイベントリスナー
  const showAllProjectsCheckbox = document.getElementById('modal-show-all-projects');
  if (showAllProjectsCheckbox) {
    showAllProjectsCheckbox.addEventListener('change', () => {
      const allOnlyRows = projectsBody.querySelectorAll('.all-only-row');
      allOnlyRows.forEach(row => {
        row.style.display = showAllProjectsCheckbox.checked ? '' : 'none';
      });
      // 【v5.0.5新規】総労働時間と収益対応時間を再計算
      updateModalSummary();
    });
    // 初期状態：チェックON → ALL工番を初期表示
    showAllProjectsCheckbox.checked = true;
    // 【v7.3.x修復】チェックボックス ON に設定後、change イベントを手動発火させて ALL工番を表示
    showAllProjectsCheckbox.dispatchEvent(new Event('change'));
  }

  // 【v5.0.5新規】工番明細の対象チェックボックス change イベントで再計算
  const projectCheckboxes = projectsBody.querySelectorAll('input.project-target-check');
  projectCheckboxes.forEach(checkbox => {
    checkbox.addEventListener('change', () => {
      updateModalSummary();
    });
  });

  // 初期表示時の計算
  updateModalSummary();

  // モーダルを表示
  const modal = document.getElementById('edit-modal');
  if (modal) {
    modal.classList.remove('hidden');
  }
}

/** 【v5.0.5新規・v5.0.10修復】モーダル内の基本情報（総労働時間・収益対応時間）を動的に再計算
 * 仕様:
 * - 総労働時間 = すべての工番（CSV + ALL由来、表示状態に関わらず）の時間合計
 * - 収益対応時間 = 対象チェック ON の工番の時間合計
 * 【v5.0.10修復】テーブル第3列から直接数値を抽出し、単位・カンマを削除してから計算
 */
function updateModalSummary() {
  const projectsBody = document.getElementById('modal-projects-body');
  if (!projectsBody) return;

  const rows = projectsBody.querySelectorAll('tr.modal-project-row');
  let totalHours = 0;       // 総労働時間（全工番のグランド合計）
  let revenueHours = 0;     // 収益対応時間（対象工番のみの合計）

  rows.forEach(row => {
    // 【v5.0.10修復】第3列（時間）から数値を直接取得
    // 注意：非表示の工番も合計に含める（ALL由来工番が非表示でも時間は累計）
    const timeCell = row.cells[2];
    const timeText = timeCell ? timeCell.textContent.replace(/時間|,/g, '').trim() : '';
    const hours = parseFloat(timeText) || 0;

    totalHours += hours; // 全工番の時間を加算

    // 対象チェックボックスが ON の工番のみ加算
    // 収益対応時間 = 対象工番の実績時間合計
    const checkbox = row.querySelector('input.project-target-check');
    if (checkbox && checkbox.checked) {
      revenueHours += hours;
    }
  });

  // 表示を更新
  const totalHoursEl = document.getElementById('modal-total-hours');
  const revenueHoursEl = document.getElementById('modal-revenue-hours');
  if (totalHoursEl) totalHoursEl.textContent = fmtHours(totalHours);
  if (revenueHoursEl) revenueHoursEl.textContent = fmtHours(revenueHours);
}

/** 詳細編集モーダルを閉じる */
function closeEditModal() {
  const modal = document.getElementById('edit-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
}

/** モーダルイベントを初期化 */
function initEditModal() {
  const closeBtn = document.getElementById('modal-close-btn');
  const cancelBtn = document.getElementById('modal-cancel-btn');
  const saveBtn = document.getElementById('modal-save-btn');
  const modal = document.getElementById('edit-modal');

  if (closeBtn) {
    closeBtn.addEventListener('click', closeEditModal);
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', closeEditModal);
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', saveEmployeeOverrides);
  }

  // モーダル背景をクリックしても閉じる
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeEditModal();
      }
    });
  }
}

/**
 * マスタ管理パネルを描画する
 * @param {string} activeType マスタ種別（'quality'|'scale'|'department'|'award'）
 */
async function renderMastersPanel(activeType = 'quality') {
  const container = document.getElementById('masters-container');
  if (!container) return;

  try {
    // マスタデータをAPIから取得
    const res = await adminFetch('/api/admin/masters');
    if (!res.ok) {
      throw new Error(`マスタ取得エラー: ${res.status}`);
    }

    const masters = await res.json();

    // タブメニュー HTML を生成
    const tabsHtml = `
      <div class="mb-6 border-b border-slate-200">
        <div class="flex gap-1 flex-wrap">
          <button class="master-tab px-4 py-3 text-sm font-semibold text-slate-500 border-b-2 border-transparent transition hover:text-slate-700" data-type="quality">
            📊 品質マスタ
          </button>
          <button class="master-tab px-4 py-3 text-sm font-semibold text-slate-500 border-b-2 border-transparent transition hover:text-slate-700" data-type="scale">
            💰 規模マスタ
          </button>
          <button class="master-tab px-4 py-3 text-sm font-semibold text-slate-500 border-b-2 border-transparent transition hover:text-slate-700" data-type="department">
            🏢 部署マスタ
          </button>
          <button class="master-tab px-4 py-3 text-sm font-semibold text-slate-500 border-b-2 border-transparent transition hover:text-slate-700" data-type="award">
            🏆 賞判定マスタ
          </button>
        </div>
      </div>
      <div id="master-tables-container"></div>
    `;

    container.innerHTML = tabsHtml;

    // タブクリックハンドラー
    const masterTabs = container.querySelectorAll('.master-tab');
    masterTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const type = tab.dataset.type;
        showMasterTable(type, masters);
      });
    });

    // 指定された activeType をアクティブにして表示
    showMasterTable(activeType, masters);
  } catch (err) {
    container.innerHTML = `<div class="text-red-600 text-sm">❌ マスタ読み込みエラー: ${err.message}</div>`;
    console.error('renderMastersPanel:', err);
  }
}

/**
 * 指定されたマスタテーブルを表示
 */
function showMasterTable(type, masters) {
  const container = document.getElementById('masters-container');
  const tabsContainer = container.querySelector('.master-tab').parentElement;
  const tabsDiv = tabsContainer.parentElement;
  const tablesContainer = container.querySelector('#master-tables-container');

  // タブの活性状態を更新
  container.querySelectorAll('.master-tab').forEach(tab => {
    tab.classList.remove('text-slate-700', 'border-blue-500');
    tab.classList.add('text-slate-500', 'border-transparent');
  });
  container.querySelector(`.master-tab[data-type="${type}"]`).classList.add('text-slate-700', 'border-blue-500');

  // テーブルを描画
  let tableHtml = '';
  const data = masters[type];
  const items = data?.items || [];

  if (type === 'quality') {
    // 品質マスタのリアルタイム計算用データを用意
    const sortedItems = [...items].sort((a, b) => {
      if (a.point !== b.point) return b.point - a.point;
      return (b.lowerBound ?? -Infinity) - (a.lowerBound ?? -Infinity);
    });

    // 自動ラベル計算関数
    const calculateLabel = (idx, itemsArr) => {
      const item = itemsArr[idx];
      if (idx === 0) {
        // 1番上：上限なし
        return `${item.lowerBound.toFixed(2)}%以上`;
      } else if (item.lowerBound === null || item.lowerBound === undefined || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
        // 1番下（下限なし）：最下位未満
        const prevBound = itemsArr[idx - 1]?.lowerBound;
        return (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
          ? `${(prevBound - 0.01).toFixed(2)}%未満`
          : '0%以上';
      } else {
        // 2番目以降：1つ上の行（idx - 1）の下限値 - 0.01 を上限とする
        const prevBound = itemsArr[idx - 1]?.lowerBound;
        if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
          return `${item.lowerBound.toFixed(2)}%～${(prevBound - 0.01).toFixed(2)}%`;
        }
        return `${item.lowerBound.toFixed(2)}%以上`;
      }
    };

    // 最下位ランク（lowerBound=null）の判定
    const lowestBound = Math.min(...sortedItems.filter(x => x.lowerBound !== null && Number.isFinite(x.lowerBound)).map(x => x.lowerBound));
    const minPointNote = Number.isFinite(lowestBound)
      ? `※ ${(lowestBound - 0.01).toFixed(2)}% 以下は 0ポイント`
      : '※ 最下位ランク以下は 0ポイント';

    tableHtml = `
      <section class="glass-card p-6">
        <h3 class="text-base font-bold text-slate-900 mb-4">品質ポイントマスタ</h3>
        <p class="text-xs text-slate-500 mb-4">対工期進捗率に応じたポイント設定。下限値・ポイントを入力するとラベルが自動計算されます。</p>
        <div class="overflow-x-auto" style="display: inline-block; width: auto;">
          <table class="text-sm border-collapse" id="quality-master-table" style="width: auto;">
            <thead>
              <tr class="bg-blue-50">
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: auto; min-width: 200px;">進捗率範囲（自動計算）</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 100px;">下限値 (%)</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 80px;">ポイント</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 90px;">操作</th>
              </tr>
            </thead>
            <tbody id="quality-tbody">
              ${sortedItems.map((q, i) => `
                <tr class="hover:bg-blue-50/50" data-item-id="${q.id}" data-quality-index="${i}">
                  <td class="border border-slate-300 px-3 py-2 font-semibold text-blue-700" data-quality-label>${calculateLabel(i, sortedItems)}</td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    <input type="number" step="0.01" class="w-20 px-2 py-1 border rounded text-center quality-lower-bound"
                      value="${q.lowerBound === null ? '' : q.lowerBound}"
                      data-item-id="${q.id}"
                      data-field="lowerBound"
                      placeholder="－"
                      ${q.lowerBound === null ? 'disabled' : ''} />
                  </td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    <input type="number" class="w-16 px-2 py-1 border rounded text-center quality-point"
                      value="${q.point}"
                      data-item-id="${q.id}"
                      data-field="point"
                      min="0" max="100" />
                  </td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    ${q.lowerBound === null ? '—' : `<button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200"
                      onclick="deleteQualityRow('${q.id}', 'quality')">削除</button>`}
                  </td>
                </tr>
              `).join('')}
              <!-- 新規追加行 -->
              <tr id="quality-new-row" class="bg-blue-50/30 hover:bg-blue-50/50 border-2 border-dashed border-blue-300">
                <td class="border border-slate-300 px-3 py-2"></td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <input type="number" step="0.01" class="w-20 px-2 py-1 border rounded text-center"
                    placeholder="例: 120" id="new-quality-lower-bound" />
                </td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <input type="number" class="w-16 px-2 py-1 border rounded text-center"
                    placeholder="例: 100" id="new-quality-point" min="0" max="100" />
                </td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <button class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition"
                    onclick="addNewQualityRow('quality')">＋追加</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs text-slate-600 mt-3">${minPointNote}</p>
        <div class="mt-4 flex gap-2">
          <button onclick="saveMasterData('quality')" class="px-4 py-2 text-white font-bold rounded shadow transition" style="background-color: #2563eb !important; color: #ffffff !important;">💾 保存</button>
          <span id="quality-save-status" class="text-sm text-slate-500"></span>
        </div>
      </section>
    `;
  } else if (type === 'scale') {
    // 規模マスタのリアルタイム計算用データを用意
    const sortedItems = [...items].sort((a, b) => {
      if (a.point !== b.point) return b.point - a.point;
      return (b.lowerBound ?? -Infinity) - (a.lowerBound ?? -Infinity);
    });

    // 自動ラベル計算関数
    const calculateLabel = (idx, itemsArr) => {
      const item = itemsArr[idx];
      if (idx === 0) {
        // 1番上：上限なし
        return `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
      } else if (item.lowerBound === null || item.lowerBound === undefined || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
        // 1番下（下限なし）：最下位未満
        const prevBound = itemsArr[idx - 1]?.lowerBound;
        return (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
          ? `${(prevBound - 1).toLocaleString('ja-JP')}円未満`
          : '0円以上';
      } else {
        // 2番目以降：1つ上の行（idx - 1）の下限値 - 1 を上限とする
        const prevBound = itemsArr[idx - 1]?.lowerBound;
        if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
          return `${item.lowerBound.toLocaleString('ja-JP')}円～${(prevBound - 1).toLocaleString('ja-JP')}円`;
        }
        return `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
      }
    };

    // 最下位ランク（lowerBound=null）の判定
    const lowestBound = Math.min(...sortedItems.filter(x => x.lowerBound !== null && Number.isFinite(x.lowerBound)).map(x => x.lowerBound));
    const minPointNote = Number.isFinite(lowestBound)
      ? `※ ${(lowestBound - 1).toLocaleString('ja-JP')}円 以下は 0ポイント`
      : '※ 最下位ランク以下は 0ポイント';

    tableHtml = `
      <section class="glass-card p-6">
        <h3 class="text-base font-bold text-slate-900 mb-4">規模ポイントマスタ</h3>
        <p class="text-xs text-slate-500 mb-4">収益金額に応じたポイント設定。下限値・ポイントを入力するとラベルが自動計算されます。</p>
        <div class="overflow-x-auto" style="display: inline-block; width: auto;">
          <table class="text-sm border-collapse" id="scale-master-table" style="width: auto;">
            <thead>
              <tr class="bg-amber-50">
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: auto; min-width: 200px;">金額範囲（自動計算）</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 120px;">下限値 (円)</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 80px;">ポイント</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 90px;">操作</th>
              </tr>
            </thead>
            <tbody id="scale-tbody">
              ${sortedItems.map((s, i) => `
                <tr class="hover:bg-amber-50/50" data-item-id="${s.id}" data-scale-index="${i}">
                  <td class="border border-slate-300 px-3 py-2 font-semibold text-amber-700" data-scale-label>${calculateLabel(i, sortedItems)}</td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    <input type="text" inputmode="numeric" class="w-24 px-2 py-1 border rounded text-center scale-lower-bound"
                      value="${s.lowerBound === null ? '－' : (Number.isFinite(s.lowerBound) && s.lowerBound !== -Infinity ? s.lowerBound.toLocaleString('ja-JP') : '')}"
                      data-item-id="${s.id}"
                      data-field="lowerBound"
                      placeholder="－"
                      ${s.lowerBound === null ? 'disabled' : ''} />
                  </td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    <input type="number" class="w-16 px-2 py-1 border rounded text-center scale-point"
                      value="${s.point}"
                      data-item-id="${s.id}"
                      data-field="point"
                      min="0" max="100" />
                  </td>
                  <td class="border border-slate-300 px-3 py-2 text-center">
                    ${s.lowerBound === null ? '—' : `<button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200"
                      onclick="deleteScaleRow('${s.id}', 'scale')">削除</button>`}
                  </td>
                </tr>
              `).join('')}
              <!-- 新規追加行 -->
              <tr id="scale-new-row" class="bg-amber-50/30 hover:bg-amber-50/50 border-2 border-dashed border-amber-300">
                <td class="border border-slate-300 px-3 py-2"></td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <input type="text" inputmode="numeric" class="w-24 px-2 py-1 border rounded text-center"
                    placeholder="例: 20000000" id="new-scale-lower-bound" />
                </td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <input type="number" class="w-16 px-2 py-1 border rounded text-center"
                    placeholder="例: 100" id="new-scale-point" min="0" max="100" />
                </td>
                <td class="border border-slate-300 px-3 py-2 text-center">
                  <button class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition"
                    onclick="addNewScaleRow('scale')">＋追加</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs text-slate-600 mt-3">${minPointNote}</p>
        <div class="mt-4 flex gap-2">
          <button onclick="saveMasterData('scale')" class="px-4 py-2 text-white font-bold rounded shadow transition" style="background-color: #d97706 !important; color: #ffffff !important;">💾 保存</button>
          <span id="scale-save-status" class="text-sm text-slate-500"></span>
        </div>
      </section>
    `;
  } else if (type === 'department') {
    tableHtml = `
      <section class="glass-card p-6">
        <h3 class="text-base font-bold text-slate-900 mb-4">部署マスタ</h3>
        <p class="text-xs text-slate-500 mb-4">部署コードと部署名の対応関係。部署コードは変更できません。▲▼ボタンで表示順を調整できます。</p>
        <div class="overflow-x-auto">
          <table class="w-full text-sm border-collapse">
            <thead>
              <tr class="bg-emerald-50">
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: 12%">順序</th>
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: 18%">部署CD</th>
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: 35%">部署名</th>
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: 15%">備考</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: 20%">操作</th>
              </tr>
            </thead>
            <tbody id="dept-master-tbody">
              ${items.map((d, i) => {
                const isFirst = i === 0;
                const isLast = i === items.length - 1;
                return `
                  <tr class="hover:bg-emerald-50/50" data-item-id="${d.id}" data-dept-code="${d.deptCd}">
                    <td class="border border-slate-300 px-3 py-2 text-center">
                      <div class="flex gap-1 justify-center">
                        <button class="px-1 py-0 text-xs font-bold ${isFirst ? 'text-slate-300 cursor-not-allowed' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'} rounded" onclick="moveDepartmentUp('${d.id}', 'department')" ${isFirst ? 'disabled' : ''}>▲</button>
                        <span class="text-center font-semibold text-slate-700 w-6">${i + 1}</span>
                        <button class="px-1 py-0 text-xs font-bold ${isLast ? 'text-slate-300 cursor-not-allowed' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'} rounded" onclick="moveDepartmentDown('${d.id}', 'department')" ${isLast ? 'disabled' : ''}>▼</button>
                      </div>
                    </td>
                    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded bg-slate-100 text-slate-600" value="${d.deptCd}" data-item-id="${d.id}" data-field="deptCd" readonly disabled /></td>
                    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" value="${d.deptName}" data-item-id="${d.id}" data-field="deptName" /></td>
                    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" value="${d.remarks || ''}" data-item-id="${d.id}" data-field="remarks" /></td>
                    <td class="border border-slate-300 px-3 py-2 text-center"><button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200" onclick="deleteDepartmentRow('${d.id}', 'department')">削除</button></td>
                  </tr>
                `;
              }).join('')}
              <!-- 新規追加行 -->
              <tr id="dept-new-row" class="bg-emerald-50/30 hover:bg-emerald-50/50 border-2 border-dashed border-emerald-300">
                <td class="border border-slate-300 px-3 py-2 text-center"></td>
                <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" placeholder="例: GB99" id="new-dept-code" /></td>
                <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" placeholder="例: デジ開・新部署" id="new-dept-name" /></td>
                <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" placeholder="備考" id="new-dept-remarks" /></td>
                <td class="border border-slate-300 px-3 py-2 text-center"><button class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addNewDepartmentRow('department')">＋追加</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-4 flex gap-2">
          <button onclick="saveMasterData('department')" class="px-4 py-2 bg-emerald-500 text-white rounded font-semibold hover:bg-emerald-600">💾 保存</button>
          <button onclick="renderMastersPanel()" class="px-4 py-2 bg-slate-300 text-slate-700 rounded font-semibold hover:bg-slate-400">↻ リセット</button>
        </div>
      </section>
    `;
  } else if (type === 'award') {
    tableHtml = `
      <section class="glass-card p-6">
        <h3 class="text-base font-bold text-slate-900 mb-4">賞判定マスタ</h3>
        <p class="text-xs text-slate-500 mb-4">各賞を「何位まで」対象とするかを設定します。（例: トップ賞=1 ➔ 1位のみ / 金賞=3 ➔ 2位〜3位 / 銀賞=10 ➔ 4位〜10位）金額を設定すると、対象人数×金額が自動計算されます。</p>
        <div class="overflow-x-auto" style="display: inline-block; width: auto;">
          <table class="text-sm border-collapse" id="award-master-table" style="width: auto;">
            <thead>
              <tr class="bg-purple-50">
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: auto; min-width: 100px;">賞識別キー</th>
                <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700" style="width: auto; min-width: 140px;">賞名</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 120px;">対象順位</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 110px;">対象人数</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 140px;">金額（円）</th>
                <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700" style="width: auto; min-width: 140px;">金額合計</th>
              </tr>
            </thead>
            <tbody id="award-tbody">
              ${items.map((a, i) => {
                const maxRankValue = a.maxRank === null ? null : a.maxRank;
                const prevMaxRank = i === 0 ? 0 : (items[i - 1].maxRank === null ? 0 : items[i - 1].maxRank);
                const targetCount = maxRankValue === null ? 0 : (maxRankValue - prevMaxRank);
                const amount = a.amount === null || a.amount === undefined ? '' : a.amount;
                const totalAmount = targetCount > 0 && Number.isFinite(Number(amount)) ? targetCount * Number(amount) : 0;
                const isNoAward = maxRankValue === null; // 支給無し判定
                return `
                  <tr class="hover:bg-purple-50/50" data-item-id="${a.id}" data-award-index="${i}">
                    <td class="border border-slate-300 px-3 py-2">
                      <input type="text" class="w-full px-2 py-1 border rounded bg-slate-100 text-slate-600 award-key"
                        value="${a.awardKey}"
                        data-item-id="${a.id}"
                        data-field="awardKey"
                        readonly disabled />
                    </td>
                    <td class="border border-slate-300 px-3 py-2">
                      <input type="text" class="w-full px-2 py-1 border rounded award-name"
                        value="${a.awardName}"
                        data-item-id="${a.id}"
                        data-field="awardName"
                        ${isNoAward ? 'readonly disabled' : ''} />
                    </td>
                    <td class="border border-slate-300 px-3 py-2 text-center">
                      <input type="number" class="w-20 px-2 py-1 border rounded text-center award-max-rank award-calc-trigger"
                        value="${maxRankValue === null ? '' : maxRankValue}"
                        data-item-id="${a.id}"
                        data-field="maxRank"
                        min="1"
                        ${isNoAward ? 'disabled' : ''} />
                    </td>
                    <td class="border border-slate-300 px-3 py-2 text-center">
                      <div class="w-20 px-2 py-1 text-center font-semibold text-slate-700 bg-slate-50 rounded border border-slate-200 award-target-count"
                        data-item-id="${a.id}" style="min-height: 1.5rem;">${isNoAward ? '&nbsp;' : targetCount}</div>
                    </td>
                    <td class="border border-slate-300 px-3 py-2 text-center">
                      <input type="number" class="w-32 px-2 py-1 border rounded text-right award-amount award-calc-trigger"
                        value="${amount}"
                        data-item-id="${a.id}"
                        data-field="amount"
                        min="0"
                        ${isNoAward ? 'disabled' : ''} />
                    </td>
                    <td class="border border-slate-300 px-3 py-2 text-center">
                      <div class="w-32 px-2 py-1 text-center font-semibold text-slate-700 bg-slate-50 rounded border border-slate-200 award-total-amount"
                        data-item-id="${a.id}" style="min-height: 1.5rem;">${isNoAward ? '&nbsp;' : (totalAmount > 0 ? totalAmount.toLocaleString('ja-JP') : '0')}${isNoAward ? '' : '円'}</div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <!-- サマリー表示 -->
        <div class="mt-6 flex gap-8">
          <div class="px-4 py-3 bg-purple-50 rounded-lg border border-purple-200 inline-block">
            <span class="text-xs font-semibold text-purple-700">対象人数合計</span>
            <div class="text-xl font-bold text-purple-900" id="award-summary-total-count">-</div>
          </div>
          <div class="px-4 py-3 bg-purple-50 rounded-lg border border-purple-200 inline-block">
            <span class="text-xs font-semibold text-purple-700">対象金額合計</span>
            <div class="text-xl font-bold text-purple-900" id="award-summary-total-amount">-</div>
          </div>
        </div>

        <div class="mt-4 flex gap-2">
          <button onclick="saveMasterData('award')" class="px-4 py-2 text-white font-bold rounded shadow transition" style="background-color: #a855f7 !important; color: #ffffff !important;">💾 保存</button>
          <span id="award-save-status" class="text-sm text-slate-500"></span>
        </div>
      </section>
    `;
  }

  tablesContainer.innerHTML = tableHtml;

  // 入力リスナーを設定
  attachMasterInputListeners();
}

/**
 * マスタデータを保存（品質・規模・部署・賞判定）
 */
async function saveMasterData(type) {
  try {
    let items = [];

    if (type === 'quality') {
      // 品質マスタ: テーブル行から直接データを抽出
      const tbody = document.getElementById('quality-tbody');
      const rows = tbody.querySelectorAll('tr[data-item-id]');

      if (rows.length === 0) {
        alert('⚠️ 品質ランクデータがありません');
        return;
      }

      rows.forEach(row => {
        const itemId = row.dataset.itemId;
        const lowerBoundInp = row.querySelector('.quality-lower-bound');
        const pointInp = row.querySelector('.quality-point');

        // getNumericValue を使用して統一的に数値を取得（品質は小数値）
        const lowerBound = lowerBoundInp.disabled ? -Infinity : getNumericValue(lowerBoundInp, true);
        const point = parseInt(pointInp.value) || 0;

        items.push({
          id: itemId,
          lowerBound: lowerBound,
          point: point,
          label: '', // サーバーで自動生成
          description: '', // サーバーで自動生成
        });
      });

      // 保存時の強制ソート：lowerBound 降順（数値比較）→ point 降順
      items.sort((a, b) => {
        if (b.lowerBound !== a.lowerBound) return b.lowerBound - a.lowerBound;
        return b.point - a.point;
      });
    } else if (type === 'scale') {
      // 規模マスタ: テーブル行から直接データを抽出
      const tbody = document.getElementById('scale-tbody');
      const rows = tbody.querySelectorAll('tr[data-item-id]');

      if (rows.length === 0) {
        alert('⚠️ 規模ランクデータがありません');
        return;
      }

      rows.forEach(row => {
        const itemId = row.dataset.itemId;
        const lowerBoundInp = row.querySelector('.scale-lower-bound');
        const pointInp = row.querySelector('.scale-point');

        // getNumericValue を使用して統一的に数値を取得
        const lowerBound = lowerBoundInp.disabled ? -Infinity : getNumericValue(lowerBoundInp, false);
        const point = parseInt(pointInp.value) || 0;

        items.push({
          id: itemId,
          lowerBound: lowerBound,
          point: point,
          label: '', // サーバーで自動生成
          description: '', // サーバーで自動生成
        });
      });

      // 保存時の強制ソート：lowerBound 降順（数値比較）→ point 降順
      items.sort((a, b) => {
        if (b.lowerBound !== a.lowerBound) return b.lowerBound - a.lowerBound;
        return b.point - a.point;
      });
    } else if (type === 'department') {
      // 部署マスタ: テーブル行から直接データを抽出（新規行を含む）
      const tbody = document.getElementById('dept-master-tbody');
      const rows = tbody.querySelectorAll('tr[data-item-id]:not(#dept-new-row)');

      if (rows.length === 0) {
        alert('⚠️ 部署データがありません');
        return;
      }

      // 現在の並び順に基づいて display_order を割り当てながらデータを抽出
      rows.forEach((row, index) => {
        const itemId = row.dataset.itemId;
        const deptCdInput = row.querySelector(`input[data-field="deptCd"]`);
        const deptNameInput = row.querySelector(`input[data-field="deptName"]`);
        const remarksInput = row.querySelector(`input[data-field="remarks"]`);

        if (deptCdInput && deptNameInput) {
          items.push({
            id: itemId,
            deptCd: deptCdInput.value.trim(),
            deptName: deptNameInput.value.trim(),
            displayOrder: index + 1, // 現在の行番号を display_order として割り当て
            remarks: remarksInput ? remarksInput.value.trim() : '',
          });
        }
      });

      // 重複チェック
      const deptCodes = new Set();
      for (const item of items) {
        if (deptCodes.has(item.deptCd)) {
          alert(`❌ エラー: 部署コード '${item.deptCd}' が重複しています`);
          return;
        }
        deptCodes.add(item.deptCd);
      }
    } else if (type === 'award') {
      // 賞判定マスタ: テーブル行から直接データを抽出
      const tbody = document.getElementById('award-tbody');
      const rows = tbody.querySelectorAll('tr[data-item-id]');

      if (rows.length === 0) {
        alert('⚠️ 賞判定データがありません');
        return;
      }

      const maxRanks = [];
      rows.forEach(row => {
        const itemId = row.dataset.itemId;
        const awardNameInp = row.querySelector('.award-name');
        const maxRankInp = row.querySelector('.award-max-rank');
        const awardKeyInp = row.querySelector('.award-key');
        const amountInp = row.querySelector('.award-amount');

        const maxRankValue = maxRankInp.disabled ? null : parseInt(maxRankInp.value) || null;
        const amountValue = amountInp.value.trim() === '' ? null : parseInt(amountInp.value) || 0;

        items.push({
          id: itemId,
          awardName: awardNameInp.value.trim(),
          maxRank: maxRankValue === null ? null : maxRankValue,
          awardKey: awardKeyInp.value.trim(),
          amount: amountValue,
        });

        if (maxRankValue !== null) {
          maxRanks.push(maxRankValue);
        }
      });

      // 【バリデーション1】maxRank が 1 以上の整数であることを確認
      for (const item of items) {
        if (item.maxRank !== null && (!Number.isInteger(item.maxRank) || item.maxRank < 1)) {
          alert(`❌ エラー: 対象順位は1以上の整数である必要があります（${item.awardName}）`);
          return;
        }
      }

      // 【バリデーション2】maxRank が昇順であることを確認（順位の逆転チェック）
      const finiteMaxRanks = maxRanks.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
      for (let i = 1; i < finiteMaxRanks.length; i++) {
        if (finiteMaxRanks[i] <= finiteMaxRanks[i - 1]) {
          alert(`❌ エラー: 対象順位が昇順でありません。順位を整理してください。\n例: 1 → 3 → 10 → 115 → 無制限`);
          return;
        }
      }
    }

    // APIに送信

    const res = await adminFetch(`/api/admin/masters/${type}`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });

    if (!res.ok) {
      const json = await res.json();
      const errors = json.errors || [json.error] || ['不明なエラーが発生しました'];
      console.error('Save error response:', json);
      alert(`❌ 保存エラー:\n${errors.join('\n')}`);
      return;
    }

    const result = await res.json();
    const typeLabel = type === 'quality' ? '品質' : type === 'scale' ? '規模' : type === 'department' ? '部署' : '賞判定';
    alert(`✅ ${typeLabel}マスタを保存しました\n下書きランキングも再集計されました`);

    // パネルを再描画（保存したタブをアクティブなまま維持）
    await renderMastersPanel(type);
  } catch (err) {
    console.error('saveMasterData error:', err);
    alert(`❌ 保存に失敗しました: ${err.message}`);
  }
}

/**
 * 部署マスタに新規行を追加
 */
function addNewDepartmentRow(type) {
  const deptCode = document.getElementById('new-dept-code');
  const deptName = document.getElementById('new-dept-name');
  const deptRemarks = document.getElementById('new-dept-remarks');

  const code = deptCode.value.trim();
  const name = deptName.value.trim();
  const remarks = deptRemarks.value.trim();

  // バリデーション
  if (!code) {
    alert('部署コードを入力してください');
    deptCode.focus();
    return;
  }
  if (!name) {
    alert('部署名を入力してください');
    deptName.focus();
    return;
  }

  // 部署コードの形式チェック
  if (!/^[A-Z]{2}\d{2}$/.test(code)) {
    const confirmed = confirm('⚠️ 部署コードが標準形式（例: GB20）ではありません。\n追加を続けますか？');
    if (!confirmed) return;
  }

  // 【即時チェック】テーブル内で同じ部署コードが既に存在するかを確認
  const tbody = document.getElementById('dept-master-tbody');
  const existingRows = tbody.querySelectorAll('tr[data-item-id]');
  for (const row of existingRows) {
    const rowId = row.dataset.itemId;
    if (rowId === 'dept-new-row') continue;

    const existingCodeInput = row.querySelector(`input[data-field="deptCd"]`);
    if (existingCodeInput && existingCodeInput.value.trim() === code) {
      alert(`❌ エラー: 部署コード '${code}' は既に追加されています`);
      deptCode.focus();
      return;
    }
  }

  // テーブルに新行を追加（新規行フォームの直前に挿入）
  const newId = `dept_${code}`;
  const rowCount = tbody.querySelectorAll('tr[data-item-id]:not(#dept-new-row)').length;
  const newRow = document.createElement('tr');
  newRow.className = 'hover:bg-emerald-50/50';
  newRow.dataset.itemId = newId;
  newRow.dataset.deptCode = code;

  // 行号とボタンの HTML を生成
  const isLast = true; // 新規行は常に最後
  const buttonHtml = `
    <div class="flex gap-1 justify-center">
      <button class="px-1 py-0 text-xs font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 rounded" onclick="moveDepartmentUp('${newId}', 'department')">▲</button>
      <span class="text-center font-semibold text-slate-700 w-6">${rowCount + 1}</span>
      <button class="px-1 py-0 text-xs font-bold text-slate-300 cursor-not-allowed rounded" disabled>▼</button>
    </div>
  `;

  newRow.innerHTML = `
    <td class="border border-slate-300 px-3 py-2 text-center">${buttonHtml}</td>
    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded bg-slate-100 text-slate-600" value="${code}" data-item-id="${newId}" data-field="deptCd" readonly disabled /></td>
    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" value="${name}" data-item-id="${newId}" data-field="deptName" /></td>
    <td class="border border-slate-300 px-3 py-2"><input type="text" class="w-full px-2 py-1 border rounded" value="${remarks}" data-item-id="${newId}" data-field="remarks" /></td>
    <td class="border border-slate-300 px-3 py-2 text-center"><button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200" onclick="deleteDepartmentRow('${newId}', 'department')">削除</button></td>
  `;

  // 新規行の前に追加
  const newRowInput = document.getElementById('dept-new-row');
  tbody.insertBefore(newRow, newRowInput);


  // フォームをリセット
  deptCode.value = '';
  deptName.value = '';
  deptRemarks.value = '';
  deptCode.focus();
}

/**
 * 部署マスタの行を削除（画面から即座に削除）
 */
async function deleteDepartmentRow(itemId, type) {
  const row = document.querySelector(`tr[data-item-id="${itemId}"]`);
  if (!row) {
    console.error(`削除対象の行が見つかりません: ${itemId}`);
    return;
  }

  const deptCodeInput = row.querySelector(`input[data-field="deptCd"]`);
  const deptNameInput = row.querySelector(`input[data-field="deptName"]`);
  const deptCode = deptCodeInput ? deptCodeInput.value : 'N/A';
  const deptName = deptNameInput ? deptNameInput.value : 'N/A';

  const confirmed = confirm(
    `⚠️ 以下の部署を削除してもよろしいですか？\n\n` +
    `部署CD: ${deptCode}\n` +
    `部署名: ${deptName}\n\n` +
    `※ 社員マスタや実績データで使用中の場合、保存時にエラーになります`
  );
  if (!confirmed) return;

  row.remove();
  refreshDepartmentOrder();
}

/**
 * 部署マスタの行を上へ移動
 */
function moveDepartmentUp(itemId, type) {
  const tbody = document.getElementById('dept-master-tbody');
  const row = document.querySelector(`tr[data-item-id="${itemId}"]`);
  if (!row) return;

  const prevRow = row.previousElementSibling;
  if (prevRow && prevRow.id !== 'dept-new-row') {
    tbody.insertBefore(row, prevRow);
    refreshDepartmentOrder();
  }
}

/**
 * 部署マスタの行を下へ移動
 */
function moveDepartmentDown(itemId, type) {
  const tbody = document.getElementById('dept-master-tbody');
  const row = document.querySelector(`tr[data-item-id="${itemId}"]`);
  if (!row) return;

  const nextRow = row.nextElementSibling;
  if (nextRow && nextRow.id !== 'dept-new-row') {
    const nextNextRow = nextRow.nextElementSibling;
    if (nextNextRow) {
      tbody.insertBefore(row, nextNextRow);
    } else {
      tbody.appendChild(row);
    }
    refreshDepartmentOrder();
  }
}

/**
 * 部署マスタの並び順を更新（行番号とボタン状態を再計算）
 */
function refreshDepartmentOrder() {
  const tbody = document.getElementById('dept-master-tbody');
  const rows = tbody.querySelectorAll('tr[data-item-id]:not(#dept-new-row)');

  rows.forEach((row, index) => {
    const isFirst = index === 0;
    const isLast = index === rows.length - 1;

    // 順序セルを更新
    const orderCell = row.querySelector('td:first-child');
    const upBtn = orderCell.querySelector('button:nth-child(1)');
    const orderSpan = orderCell.querySelector('span');
    const downBtn = orderCell.querySelector('button:nth-child(3)');

    if (orderSpan) {
      orderSpan.textContent = index + 1;
    }

    // ボタンの状態を更新
    if (upBtn) {
      if (isFirst) {
        upBtn.disabled = true;
        upBtn.classList.add('text-slate-300', 'cursor-not-allowed');
        upBtn.classList.remove('bg-emerald-100', 'text-emerald-700', 'hover:bg-emerald-200');
      } else {
        upBtn.disabled = false;
        upBtn.classList.remove('text-slate-300', 'cursor-not-allowed');
        upBtn.classList.add('bg-emerald-100', 'text-emerald-700', 'hover:bg-emerald-200');
      }
    }

    if (downBtn) {
      if (isLast) {
        downBtn.disabled = true;
        downBtn.classList.add('text-slate-300', 'cursor-not-allowed');
        downBtn.classList.remove('bg-emerald-100', 'text-emerald-700', 'hover:bg-emerald-200');
      } else {
        downBtn.disabled = false;
        downBtn.classList.remove('text-slate-300', 'cursor-not-allowed');
        downBtn.classList.add('bg-emerald-100', 'text-emerald-700', 'hover:bg-emerald-200');
      }
    }
  });
}

/** 【v7.2.9】指定されたサブタブをアクティブ化（sessionStorage から復元用） */
function activateAdminSubTab(tabId) {
  const tabEl = document.getElementById(tabId);
  if (!tabEl) return;

  // タブボタンとビュー要素を取得
  const tabMasters = document.getElementById('admin-tab-masters');
  const tabImport = document.getElementById('admin-tab-import');
  const tabEdit = document.getElementById('admin-tab-edit');
  const tabWork = document.getElementById('admin-tab-work');
  const tabRules = document.getElementById('admin-tab-rules');
  const tabAwardee = document.getElementById('admin-tab-awardee');
  const tabInspection = document.getElementById('admin-tab-inspection');

  const viewMasters = document.getElementById('admin-view-masters');
  const viewImport = document.getElementById('admin-view-import');
  const viewEdit = document.getElementById('admin-view-edit');
  const viewWork = document.getElementById('admin-view-work');
  const viewRulesEdit = document.getElementById('admin-view-rules-edit');
  const viewAwardee = document.getElementById('admin-view-awardee');
  const viewInspection = document.getElementById('admin-view-inspection');

  // すべてのタブを非アクティブ化
  const deactivateAllTabs = () => {
    if (tabMasters) tabMasters.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-emerald-500');
    if (tabMasters) tabMasters.classList.add('text-slate-500', 'border-transparent');
    if (tabImport) tabImport.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-amber-500');
    if (tabImport) tabImport.classList.add('text-slate-500', 'border-transparent');
    if (tabEdit) tabEdit.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-blue-500');
    if (tabEdit) tabEdit.classList.add('text-slate-500', 'border-transparent');
    if (tabWork) tabWork.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-green-500');
    if (tabWork) tabWork.classList.add('text-slate-500', 'border-transparent');
    if (tabRules) tabRules.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-purple-500');
    if (tabRules) tabRules.classList.add('text-slate-500', 'border-transparent');
    if (tabAwardee) tabAwardee.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-rose-500');
    if (tabAwardee) tabAwardee.classList.add('text-slate-500', 'border-transparent');
    if (tabInspection) tabInspection.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-indigo-500');
    if (tabInspection) tabInspection.classList.add('text-slate-500', 'border-transparent');
  };

  // すべてのビューを非表示
  const hideAllViews = () => {
    if (viewMasters) viewMasters.classList.add('hidden');
    if (viewImport) viewImport.classList.add('hidden');
    if (viewEdit) viewEdit.classList.add('hidden');
    if (viewWork) viewWork.classList.add('hidden');
    if (viewRulesEdit) viewRulesEdit.classList.add('hidden');
    if (viewAwardee) viewAwardee.classList.add('hidden');
    if (viewInspection) viewInspection.classList.add('hidden');
  };

  deactivateAllTabs();
  hideAllViews();

  // 指定されたタブをアクティブ化
  if (tabId === 'admin-tab-masters') {
    if (tabMasters) {
      tabMasters.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-emerald-500');
      if (viewMasters) viewMasters.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-import') {
    if (tabImport) {
      tabImport.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-amber-500');
      if (viewImport) viewImport.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-edit') {
    if (tabEdit) {
      tabEdit.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-blue-500');
      if (viewEdit) viewEdit.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-work') {
    if (tabWork) {
      tabWork.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-green-500');
      if (viewWork) viewWork.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-rules') {
    if (tabRules) {
      tabRules.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-purple-500');
      if (viewRulesEdit) viewRulesEdit.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-awardee') {
    if (tabAwardee) {
      tabAwardee.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-rose-500');
      if (viewAwardee) viewAwardee.classList.remove('hidden');
    }
  } else if (tabId === 'admin-tab-inspection') {
    if (tabInspection) {
      tabInspection.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-indigo-500');
      if (viewInspection) viewInspection.classList.remove('hidden');
    }
  }
}

/** 管理画面内のサブナビゲーション（タブ切り替え）を初期化 */
function initAdminSubNav() {
  const tabMasters = document.getElementById('admin-tab-masters');
  const tabImport = document.getElementById('admin-tab-import');
  const tabEdit = document.getElementById('admin-tab-edit');
  const tabWork = document.getElementById('admin-tab-work');
  const tabRules = document.getElementById('admin-tab-rules');
  const tabAwardee = document.getElementById('admin-tab-awardee');
  const viewMasters = document.getElementById('admin-view-masters');
  const viewImport = document.getElementById('admin-view-import');
  const viewEdit = document.getElementById('admin-view-edit');
  const viewWork = document.getElementById('admin-view-work');
  const viewRulesEdit = document.getElementById('admin-view-rules-edit');
  const viewAwardee = document.getElementById('admin-view-awardee');


  if (!tabMasters || !tabImport || !tabEdit || !viewMasters || !viewImport || !viewEdit) {
    console.error('❌ 基本的なタブ/ビュー要素が見つかりません。初期化を中止');
    return;
  }

  const hideAllViews = () => {
    viewMasters.classList.add('hidden');
    viewImport.classList.add('hidden');
    viewEdit.classList.add('hidden');
    if (viewWork) viewWork.classList.add('hidden');
    if (viewRulesEdit) viewRulesEdit.classList.add('hidden');
    if (viewAwardee) viewAwardee.classList.add('hidden');
    const viewInspection = document.getElementById('admin-view-inspection');
    if (viewInspection) viewInspection.classList.add('hidden');
  };

  const deactivateAllTabs = () => {
    tabMasters.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-emerald-500');
    tabMasters.classList.add('text-slate-500', 'border-transparent');
    tabImport.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-amber-500');
    tabImport.classList.add('text-slate-500', 'border-transparent');
    tabEdit.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-blue-500');
    tabEdit.classList.add('text-slate-500', 'border-transparent');
    if (tabWork) {
      tabWork.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-green-500');
      tabWork.classList.add('text-slate-500', 'border-transparent');
    }
    if (tabRules) {
      tabRules.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-purple-500');
      tabRules.classList.add('text-slate-500', 'border-transparent');
    }
    if (tabAwardee) {
      tabAwardee.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-rose-500');
      tabAwardee.classList.add('text-slate-500', 'border-transparent');
    }
    const tabInspection = document.getElementById('admin-tab-inspection');
    if (tabInspection) {
      tabInspection.classList.remove('admin-sub-tab-active', 'text-slate-700', 'border-indigo-500');
      tabInspection.classList.add('text-slate-500', 'border-transparent');
    }
  };

  // マスタ変更タブ
  tabMasters.addEventListener('click', async () => {
    deactivateAllTabs();
    hideAllViews();
    tabMasters.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-emerald-500');
    viewMasters.classList.remove('hidden');
    await renderMastersPanel();
  });

  // データ連携タブ
  tabImport.addEventListener('click', () => {
    deactivateAllTabs();
    hideAllViews();
    tabImport.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-amber-500');
    viewImport.classList.remove('hidden');
  });

  // 登録情報修正タブ
  tabEdit.addEventListener('click', () => {
    deactivateAllTabs();
    hideAllViews();
    tabEdit.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-blue-500');
    viewEdit.classList.remove('hidden');
  });

  // 工番情報検索タブ
  if (tabWork && viewWork) {
    tabWork.addEventListener('click', () => {
      deactivateAllTabs();
      hideAllViews();
      tabWork.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-green-500');
      viewWork.classList.remove('hidden');
    });
  }

  // インセンティブルール編集タブ
  if (tabRules && viewRulesEdit) {
    tabRules.addEventListener('click', async () => {
      deactivateAllTabs();
      hideAllViews();
      tabRules.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-purple-500');
      viewRulesEdit.classList.remove('hidden');
      await renderRulesEditPanel();
    });
  } else {
    console.warn('⚠️  ルール編集タブまたはビューが見つかりません:', { tabRules, viewRulesEdit });
  }

  // 受賞者情報タブ（v4.1.0）
  if (tabAwardee && viewAwardee) {
    tabAwardee.addEventListener('click', async () => {
      deactivateAllTabs();
      hideAllViews();
      tabAwardee.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-rose-500');
      viewAwardee.classList.remove('hidden');
      await renderAwardeeInfoPanel();
    });
  } else {
    console.warn('⚠️  受賞者情報タブまたはビューが見つかりません:', { tabAwardee, viewAwardee });
  }

  // 明細検証一覧タブ（v5.1.0）
  const tabInspectionBtn = document.getElementById('admin-tab-inspection');
  const viewInspectionDiv = document.getElementById('admin-view-inspection');
  if (tabInspectionBtn && viewInspectionDiv) {
    tabInspectionBtn.addEventListener('click', () => {
      deactivateAllTabs();
      hideAllViews();
      tabInspectionBtn.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-indigo-500');
      viewInspectionDiv.classList.remove('hidden');

      // 検索ボタンのイベントリスナー設定（初回のみ）
      const searchBtn = document.getElementById('search-inspection-btn');
      if (searchBtn && !searchBtn.hasAttribute('data-init')) {
        searchBtn.addEventListener('click', searchInspectionDetails);
        searchBtn.setAttribute('data-init', 'true');
      }
    });
  } else {
    console.warn('⚠️  明細検証一覧タブまたはビューが見つかりません:', { tabInspectionBtn, viewInspectionDiv });
  }

  // 初期状態: 対工期入力タブを表示
  if (tabWork && viewWork) {
    deactivateAllTabs();
    hideAllViews();
    tabWork.classList.add('admin-sub-tab-active', 'text-slate-700', 'border-green-500');
    viewWork.classList.remove('hidden');
  }
}

// ===== 【v5.1.0】明細検証一覧 =====

/** 明細検証一覧を検索・表示 */
async function searchInspectionDetails() {
  const empNo = document.getElementById('search-inspection-empno')?.value || '';
  const empName = document.getElementById('search-inspection-empname')?.value || '';
  const deptCd = document.getElementById('search-inspection-deptcd')?.value || '';
  const workNo = document.getElementById('search-inspection-workno')?.value || '';

  try {
    const params = new URLSearchParams();
    if (empNo) params.append('empNo', empNo);
    if (empName) params.append('empName', empName);
    if (deptCd) params.append('deptCd', deptCd);
    if (workNo) params.append('workNo', workNo);

    const res = await adminFetch(`/api/admin/detail-inspection-list?${params}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('❌ 検索に失敗しました: ' + (data.error || '不明なエラー'));
      setSearchCount('search-count-inspection', null);
      return;
    }

    // ソート用カラムの追加（ソートが正確に動作するようにデータを正規化）【v5.2.6】
    const normalizedDetails = (data.details || []).map((row) => {
      // 社員番号、工番などのコード列は既にテキスト列としてソートされるため、追加加工不要
      // ただし、数値列の正規化が必要な場合はここで実施可能
      return row;
    });

    // ソート処理（v5.2.0）
    const sortedDetails = sortTableData(normalizedDetails, 'inspection');
    renderInspectionTable(sortedDetails);
    setSearchCount('search-count-inspection', sortedDetails.length);
    document.getElementById('search-inspection-results-container').classList.remove('hidden');
  } catch (err) {
    alert('検索中にエラーが発生しました: ' + err.message);
    setSearchCount('search-count-inspection', null);
  }
}

/** 明細検証一覧テーブルを描画 */
function renderInspectionTable(details) {
  const tbody = document.getElementById('search-inspection-body');
  if (!tbody) return;

  tbody.innerHTML = '';
  if (!details || !details.length) {
    tbody.innerHTML = '<tr><td colspan="17" class="px-4 py-3 text-center text-slate-500">該当するデータがありません</td></tr>';
    return;
  }

  details.forEach(row => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';

    // 社員番号セル（クリック可能、青色・下線付き）
    const empNoCell = document.createElement('td');
    empNoCell.className = 'px-2 py-2 text-center cursor-pointer text-blue-600 underline hover:text-blue-800 hover:font-semibold transition';
    empNoCell.textContent = String(row.社員番号);
    empNoCell.title = '社員詳細編集モーダルを開く';
    empNoCell.addEventListener('click', () => openEditModal(String(row.社員番号)));
    tr.appendChild(empNoCell);

    // 社員名セル
    const empNameCell = document.createElement('td');
    empNameCell.className = 'px-2 py-2 text-slate-700';
    empNameCell.textContent = escapeHtml(String(row.社員名));
    tr.appendChild(empNameCell);

    // 部署CDセル
    const deptCell = document.createElement('td');
    deptCell.className = 'px-2 py-2 text-center text-slate-700';
    deptCell.textContent = escapeHtml(String(row.部署CD || '—'));
    tr.appendChild(deptCell);

    // 工番セル（クリック可能、緑色・下線付き）
    const workNoCell = document.createElement('td');
    workNoCell.className = 'px-2 py-2 text-center cursor-pointer text-green-600 underline hover:text-green-800 hover:font-semibold transition';
    workNoCell.textContent = escapeHtml(String(row.工番 || '—'));
    workNoCell.title = '工番詳細編集モーダルを開く';
    if (row.工番) {
      workNoCell.addEventListener('click', () => openWorkEditModal(String(row.工番)));
    }
    tr.appendChild(workNoCell);

    // 工番名セル
    const workNameCell = document.createElement('td');
    workNameCell.className = 'px-2 py-2 text-slate-700';
    workNameCell.textContent = escapeHtml(String(row.工番名 || '—'));
    tr.appendChild(workNameCell);

    // 数値セル群（右寄せ）
    const numCells = [
      { value: row.案件実績時間, fmt: fmtHours },
      { value: row.工番別合計時間, fmt: fmtHours },
      { value: row.工番別合計金額, fmt: fmtYen },
      { value: row.対工期, fmt: fmtPct },
      { value: row.品質pt, fmt: fmtPt },
      { value: row.総労働時間, fmt: fmtHours },
      { value: row.収益対応時間, fmt: fmtHours },
      { value: row.生産性pt, fmt: fmtPt },
      { value: row.収益規模, fmt: fmtYen },
      { value: row.収益力pt, fmt: fmtPt },
      { value: row.上長加点, fmt: fmtPt },
      { value: row.評価合計, fmt: fmtPt, isBold: true },
    ];

    numCells.forEach(({ value, fmt, isBold }) => {
      const cell = document.createElement('td');
      cell.className = `px-3 py-2 text-right text-slate-700${isBold ? ' font-bold' : ''}`;
      cell.textContent = fmt(value);
      tr.appendChild(cell);
    });

    tbody.appendChild(tr);
  });
}

/** ヘルパー：入力欄から数値を取得（確実に数値型にキャスト） */
function getNumericValue(input, isFloat = false) {
  if (!input || input.value === '' || input.value === null) return -Infinity;
  // 文字列として明示的にキャスト＆カンマ除去＆トリム
  const cleanVal = String(input.value).replace(/,/g, '').trim();
  // ハイフン（－）や空文字列・負記号は最下位ランク（-Infinity）として扱う
  if (cleanVal === '' || cleanVal === '－' || cleanVal === '-') return -Infinity;
  const parsed = isFloat ? parseFloat(cleanVal) : parseInt(cleanVal, 10);
  return isNaN(parsed) ? -Infinity : parsed;
}

/** ソート比較関数（lowerBound 降順 → point 降順） */
function compareQualityItems(a, b) {
  // lowerBound 降順（大きい順、-Infinity は最後）
  if (a.lowerBound !== b.lowerBound) return b.lowerBound - a.lowerBound;
  // point 降順（大きい順）
  return b.point - a.point;
}

/** 品質マスタ：ラベルテキストのみ更新（input イベント時、フォーカス保持） */
function updateQualityLabelsTextOnly() {
  const tbody = document.getElementById('quality-tbody');
  if (!tbody) return;

  const rows = Array.from(tbody.querySelectorAll('tr[data-item-id]:not(#quality-new-row)'));
  const items = rows.map(row => ({
    id: row.dataset.itemId,
    row: row,
    lowerBound: getNumericValue(row.querySelector('.quality-lower-bound'), true),
    point: getNumericValue(row.querySelector('.quality-point'), false),
  }));

  // ソート（lowerBound 降順、同一時は point 降順）
  // -Infinity（最下位ランク）は常に最後に配置
  const sorted = [...items].sort(compareQualityItems);

  // ラベルテキストのみ更新（DOM 構造変更なし）
  sorted.forEach((item, idx) => {
    let label;
    if (idx === 0) {
      // 1番上：上限なし
      label = `${item.lowerBound.toFixed(2)}%以上`;
    } else if (item.lowerBound === null || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
      // 1番下（下限なし）：最下位未満
      const prevBound = sorted[idx - 1]?.lowerBound;
      label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
        ? `${(prevBound - 0.01).toFixed(2)}%未満`
        : '0%以上';
    } else {
      // 2番目以降：1つ上の行（idx - 1）の下限値 - 0.01 を上限とする
      const prevBound = sorted[idx - 1]?.lowerBound;
      if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
        label = `${item.lowerBound.toFixed(2)}%～${(prevBound - 0.01).toFixed(2)}%`;
      } else {
        label = `${item.lowerBound.toFixed(2)}%以上`;
      }
    }

    const labelCell = item.row.querySelector('[data-quality-label]');
    if (labelCell) labelCell.textContent = label;
  });
}

/** 品質マスタ：ソート＆DOM 並び替え（change/blur イベント時、フォーカス外時） */
function updateQualityLabelsWithSort() {
  const tbody = document.getElementById('quality-tbody');
  if (!tbody) return;

  const newRowForm = document.getElementById('quality-new-row');
  const rows = Array.from(tbody.querySelectorAll('tr[data-item-id]:not(#quality-new-row)'));
  const items = rows.map(row => ({
    id: row.dataset.itemId,
    row: row,
    lowerBound: getNumericValue(row.querySelector('.quality-lower-bound'), true),
    point: getNumericValue(row.querySelector('.quality-point'), false),
  }));

  // ソート（lowerBound 降順、同一時は point 降順）
  // -Infinity（最下位ランク）は常に最後に配置
  const sorted = [...items].sort(compareQualityItems);

  // DOM を並び替え（ソート順通りに追加フォーム行の手前へ順番に並べ替えて挿入）
  sorted.forEach((item) => {
    tbody.insertBefore(item.row, newRowForm);
  });

  // ラベルを更新
  sorted.forEach((item, idx) => {
    let label;
    if (idx === 0) {
      // 1番上：上限なし
      label = `${item.lowerBound.toFixed(2)}%以上`;
    } else if (item.lowerBound === null || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
      // 1番下（下限なし）：最下位未満
      const prevBound = sorted[idx - 1]?.lowerBound;
      label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
        ? `${(prevBound - 0.01).toFixed(2)}%未満`
        : '0%以上';
    } else {
      // 2番目以降：1つ上の行（idx - 1）の下限値 - 0.01 を上限とする
      const prevBound = sorted[idx - 1]?.lowerBound;
      if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
        label = `${item.lowerBound.toFixed(2)}%～${(prevBound - 0.01).toFixed(2)}%`;
      } else {
        label = `${item.lowerBound.toFixed(2)}%以上`;
      }
    }

    const labelCell = item.row.querySelector('[data-quality-label]');
    if (labelCell) labelCell.textContent = label;
  });

  // 質問フォーム行が最後に固定
  if (newRowForm && newRowForm.parentNode === tbody) {
    tbody.appendChild(newRowForm);
  }
}

/** 品質マスタ：後方互換性のための統合関数 */
/** ソート比較関数（規模マスタ用、lowerBound 降順 → point 降順） */
function compareScaleItems(a, b) {
  // lowerBound 降順（大きい順、-Infinity は最後）
  if (a.lowerBound !== b.lowerBound) return b.lowerBound - a.lowerBound;
  // point 降順（大きい順）
  return b.point - a.point;
}

/** 規模マスタ：ラベルテキストのみ更新（input イベント時、フォーカス保持） */
function updateScaleLabelsTextOnly() {
  const tbody = document.getElementById('scale-tbody');
  if (!tbody) return;

  const rows = Array.from(tbody.querySelectorAll('tr[data-item-id]:not(#scale-new-row)'));
  const items = rows.map(row => ({
    id: row.dataset.itemId,
    row: row,
    lowerBound: getNumericValue(row.querySelector('.scale-lower-bound'), false),
    point: getNumericValue(row.querySelector('.scale-point'), false),
  }));

  // ソート（lowerBound 降順、同一時は point 降順）
  // -Infinity（最下位ランク）は常に最後に配置
  const sorted = [...items].sort(compareScaleItems);

  // ラベルテキストのみ更新（DOM 構造変更なし）
  sorted.forEach((item, idx) => {
    let label;
    if (idx === 0) {
      // 1番上：上限なし
      label = `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
    } else if (item.lowerBound === null || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
      // 1番下（下限なし）：最下位未満
      const prevBound = sorted[idx - 1]?.lowerBound;
      label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
        ? `${(prevBound - 1).toLocaleString('ja-JP')}円未満`
        : '0円以上';
    } else {
      // 2番目以降：1つ上の行（idx - 1）の下限値 - 1 を上限とする
      const prevBound = sorted[idx - 1]?.lowerBound;
      if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
        label = `${item.lowerBound.toLocaleString('ja-JP')}円～${(prevBound - 1).toLocaleString('ja-JP')}円`;
      } else {
        label = `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
      }
    }

    const labelCell = item.row.querySelector('[data-scale-label]');
    if (labelCell) labelCell.textContent = label;
  });
}

/** 規模マスタ：ソート＆DOM 並び替え（change/blur イベント時、フォーカス外時） */
function updateScaleLabelsWithSort() {
  const tbody = document.getElementById('scale-tbody');
  if (!tbody) return;

  const newRowForm = document.getElementById('scale-new-row');
  const rows = Array.from(tbody.querySelectorAll('tr[data-item-id]:not(#scale-new-row)'));
  const items = rows.map(row => ({
    id: row.dataset.itemId,
    row: row,
    lowerBound: getNumericValue(row.querySelector('.scale-lower-bound'), false),
    point: getNumericValue(row.querySelector('.scale-point'), false),
  }));

  // ソート（lowerBound 降順、同一時は point 降順）
  // -Infinity（最下位ランク）は常に最後に配置
  const sorted = [...items].sort(compareScaleItems);

  // DOM を並び替え（ソート順通りに追加フォーム行の手前へ順番に並べ替えて挿入）
  sorted.forEach((item) => {
    tbody.insertBefore(item.row, newRowForm);
  });

  // ラベルを更新
  sorted.forEach((item, idx) => {
    let label;
    if (idx === 0) {
      // 1番上：上限なし
      label = `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
    } else if (item.lowerBound === null || !Number.isFinite(item.lowerBound) || item.lowerBound === -Infinity) {
      // 1番下（下限なし）：最下位未満
      const prevBound = sorted[idx - 1]?.lowerBound;
      label = (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity)
        ? `${(prevBound - 1).toLocaleString('ja-JP')}円未満`
        : '0円以上';
    } else {
      // 2番目以降：1つ上の行（idx - 1）の下限値 - 1 を上限とする
      const prevBound = sorted[idx - 1]?.lowerBound;
      if (prevBound !== null && Number.isFinite(prevBound) && prevBound !== -Infinity) {
        label = `${item.lowerBound.toLocaleString('ja-JP')}円～${(prevBound - 1).toLocaleString('ja-JP')}円`;
      } else {
        label = `${item.lowerBound.toLocaleString('ja-JP')}円以上`;
      }
    }

    const labelCell = item.row.querySelector('[data-scale-label]');
    if (labelCell) labelCell.textContent = label;
  });

  // 質問フォーム行が最後に固定
  if (newRowForm && newRowForm.parentNode === tbody) {
    tbody.appendChild(newRowForm);
  }
}

/** 品質マスタの行を削除 */
function deleteQualityRow(itemId, type) {
  const row = document.querySelector(`tr[data-item-id="${itemId}"]`);
  if (row) {
    row.remove();
    updateQualityLabelsWithSort();
  }
}

/** 規模マスタの行を削除 */
function deleteScaleRow(itemId, type) {
  const row = document.querySelector(`tr[data-item-id="${itemId}"]`);
  if (row) {
    row.remove();
    updateScaleLabelsWithSort();
  }
}

/** 品質マスタに新規行を追加＆自動ソート */
function addNewQualityRow(type) {
  const lowerBoundInp = document.getElementById('new-quality-lower-bound');
  const pointInp = document.getElementById('new-quality-point');

  if (!lowerBoundInp.value || !pointInp.value) {
    alert('下限値とポイントを入力してください');
    return;
  }

  const tbody = document.getElementById('quality-tbody');
  const newRowForm = document.getElementById('quality-new-row');

  // Step 1: バリデーション＆新 <tr> 要素を作成
  const lowerBoundVal = parseFloat(lowerBoundInp.value);
  const pointVal = parseInt(pointInp.value);
  const newId = `quality_tier_${Date.now()}`;

  const newRow = document.createElement('tr');
  newRow.className = 'hover:bg-blue-50/50';
  newRow.dataset.itemId = newId;
  newRow.innerHTML = `
    <td class="border border-slate-300 px-3 py-2 font-semibold text-blue-700" data-quality-label></td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <input type="number" step="0.01" class="w-20 px-2 py-1 border rounded text-center quality-lower-bound"
        value="${lowerBoundVal}" data-item-id="${newId}" data-field="lowerBound" />
    </td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <input type="number" class="w-16 px-2 py-1 border rounded text-center quality-point"
        value="${pointVal}" data-item-id="${newId}" data-field="point" min="0" max="100" />
    </td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200"
        onclick="deleteQualityRow('${newId}', 'quality')">削除</button>
    </td>
  `;

  // Step 2: 新行を質問フォーム直前に挿入
  tbody.insertBefore(newRow, newRowForm);

  // Step 3: 入力フォームをリセット
  lowerBoundInp.value = '';
  pointInp.value = '';

  // Step 4: ラベル更新＆自動ソート（updateQualityLabels で全体を並び替え）
  updateQualityLabels();
}

/** 規模マスタに新規行を追加＆自動ソート */
function addNewScaleRow(type) {
  const lowerBoundInp = document.getElementById('new-scale-lower-bound');
  const pointInp = document.getElementById('new-scale-point');

  if (!lowerBoundInp.value || !pointInp.value) {
    alert('下限値とポイントを入力してください');
    return;
  }

  const tbody = document.getElementById('scale-tbody');
  const newRowForm = document.getElementById('scale-new-row');

  // Step 1: バリデーション＆新 <tr> 要素を作成
  const lowerBoundVal = parseInt(lowerBoundInp.value.replace(/,/g, ''));
  const pointVal = parseInt(pointInp.value);
  const newId = `scale_tier_${Date.now()}`;

  const newRow = document.createElement('tr');
  newRow.className = 'hover:bg-amber-50/50';
  newRow.dataset.itemId = newId;
  newRow.innerHTML = `
    <td class="border border-slate-300 px-3 py-2 font-semibold text-amber-700" data-scale-label></td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <input type="text" inputmode="numeric" class="w-24 px-2 py-1 border rounded text-center scale-lower-bound"
        value="${lowerBoundVal.toLocaleString('ja-JP')}" data-item-id="${newId}" data-field="lowerBound" />
    </td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <input type="number" class="w-16 px-2 py-1 border rounded text-center scale-point"
        value="${pointVal}" data-item-id="${newId}" data-field="point" min="0" max="100" />
    </td>
    <td class="border border-slate-300 px-3 py-2 text-center">
      <button class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200"
        onclick="deleteScaleRow('${newId}', 'scale')">削除</button>
    </td>
  `;

  // Step 2: 新行を質問フォーム直前に挿入
  tbody.insertBefore(newRow, newRowForm);

  // Step 3: 入力フォームをリセット
  lowerBoundInp.value = '';
  pointInp.value = '';

  // Step 4: ラベル更新＆自動ソート（updateScaleLabels で全体を並び替え）
  updateScaleLabels();
}

/** マスタ編集画面を表示した後、入力イベントリスナーを設定 */
function attachMasterInputListeners() {
  // 品質マスタの入力リスナー
  const qualityTable = document.getElementById('quality-master-table');
  if (qualityTable) {
    // input イベント：ラベルテキストのみ更新（フォーカス保持）
    qualityTable.addEventListener('input', (e) => {
      if (e.target.matches('input[type="number"]')) {
        updateQualityLabelsTextOnly();
      }
    });
    // change/blur イベント：ソート＆DOM 並び替え（フォーカス外時）
    qualityTable.addEventListener('change', (e) => {
      if (e.target.matches('input[type="number"]')) {
        updateQualityLabelsWithSort();
      }
    });
    qualityTable.addEventListener('blur', (e) => {
      if (e.target.matches('input[type="number"]')) {
        updateQualityLabelsWithSort();
      }
    }, true); // キャプチャフェーズで実行
  }

  // 規模マスタの入力リスナー
  const scaleTable = document.getElementById('scale-master-table');
  if (scaleTable) {
    // input イベント：ラベルテキストのみ更新（フォーカス保持）
    scaleTable.addEventListener('input', (e) => {
      if (e.target.matches('input')) {  // type="text" と type="number" 両方に対応
        updateScaleLabelsTextOnly();
      }
    });
    // change/blur イベント：ソート＆DOM 並び替え（フォーカス外時）
    scaleTable.addEventListener('change', (e) => {
      if (e.target.matches('input')) {  // type="text" と type="number" 両方に対応
        updateScaleLabelsWithSort();
      }
    });
    scaleTable.addEventListener('blur', (e) => {
      if (e.target.matches('input')) {  // type="text" と type="number" 両方に対応
        updateScaleLabelsWithSort();
      }
    }, true); // キャプチャフェーズで実行

    // 規模マスタの下限値（円）入力欄のカンマ区切り処理
    scaleTable.addEventListener('focus', (e) => {
      if (e.target.matches('.scale-lower-bound')) {
        // フォーカス時：カンマを除去した状態で編集可能にする（値は保持）
        const currentVal = String(e.target.value).replace(/,/g, '').trim();
        // 最下位ランク（disabled行）は何もしない
        if (!e.target.disabled && currentVal && currentVal !== '－' && currentVal !== '-') {
          e.target.value = currentVal;
        }
      }
    }, true); // キャプチャフェーズで実行

    scaleTable.addEventListener('blur', (e) => {
      if (e.target.matches('.scale-lower-bound')) {
        // フォーカス外時：カンマ区切りを適用（表示用）
        // 最下位ランク（disabled行）は何もしない
        if (e.target.disabled) return;

        const currentVal = String(e.target.value).replace(/,/g, '').trim();
        // 空または無効な値は何もしない
        if (!currentVal || currentVal === '－' || currentVal === '-') {
          e.target.value = '';
          return;
        }

        const numericVal = getNumericValue(e.target, false);
        if (Number.isFinite(numericVal) && numericVal !== -Infinity && numericVal >= 0) {
          e.target.value = numericVal.toLocaleString('ja-JP');
        }
      }
    }, true); // キャプチャフェーズで実行
  }

  // 新規行追加フォームのカンマ区切り処理
  const newScaleLowerBoundInput = document.getElementById('new-scale-lower-bound');
  if (newScaleLowerBoundInput) {
    // フォーカス時：カンマを除去した状態で編集可能にする
    newScaleLowerBoundInput.addEventListener('focus', (e) => {
      const currentVal = String(e.target.value).replace(/,/g, '').trim();
      if (currentVal && currentVal !== '－' && currentVal !== '-') {
        e.target.value = currentVal;
      }
    });

    // ブラー時：カンマ区切りを適用
    newScaleLowerBoundInput.addEventListener('blur', (e) => {
      const currentVal = String(e.target.value).replace(/,/g, '').trim();
      if (!currentVal || currentVal === '－' || currentVal === '-') {
        e.target.value = '';
        return;
      }

      const numericVal = getNumericValue(e.target, false);
      if (Number.isFinite(numericVal) && numericVal !== -Infinity && numericVal >= 0) {
        e.target.value = numericVal.toLocaleString('ja-JP');
      }
    });
  }

  // 賞判定マスタのリアルタイム計算
  const awardTable = document.getElementById('award-master-table');
  if (awardTable) {
    // 対象順位または金額が変更されたときに、対象人数・金額合計・サマリーを再計算
    awardTable.addEventListener('input', (e) => {
      if (e.target.matches('.award-calc-trigger')) {
        updateAwardCalculations();
      }
    });
    awardTable.addEventListener('change', (e) => {
      if (e.target.matches('.award-calc-trigger')) {
        updateAwardCalculations();
      }
    });
    updateAwardCalculations(); // 初期表示時に計算
  }
}

/** 賞判定マスタの対象人数・金額合計・サマリーを再計算 */
function updateAwardCalculations() {
  const tbody = document.getElementById('award-tbody');
  if (!tbody) return;

  const rows = tbody.querySelectorAll('tr[data-item-id]');
  let totalCount = 0;
  let totalAmount = 0;

  rows.forEach((row, index) => {
    const maxRankInp = row.querySelector('.award-max-rank');
    const amountInp = row.querySelector('.award-amount');
    const targetCountDiv = row.querySelector('.award-target-count');
    const totalAmountDiv = row.querySelector('.award-total-amount');

    const isNoAward = maxRankInp.disabled; // 支給無し判定
    const maxRankValue = isNoAward ? null : parseInt(maxRankInp.value) || null;
    const amountValue = amountInp.value.trim() === '' ? 0 : parseInt(amountInp.value) || 0;

    // 対象人数計算：maxRank - prevMaxRank
    let targetCount = 0;
    if (maxRankValue !== null) {
      const prevRow = index === 0 ? null : rows[index - 1];
      const prevMaxRankInp = prevRow ? prevRow.querySelector('.award-max-rank') : null;
      const prevMaxRankValue = prevMaxRankInp && !prevMaxRankInp.disabled
        ? parseInt(prevMaxRankInp.value) || 0
        : 0;
      targetCount = maxRankValue - prevMaxRankValue;
    }

    // 金額合計計算：対象人数 × 金額
    const rowTotalAmount = targetCount > 0 ? targetCount * amountValue : 0;

    // DOM を更新（支給無し行は&nbsp;で高さ保持）
    if (targetCountDiv) {
      targetCountDiv.innerHTML = isNoAward ? '&nbsp;' : targetCount;
    }
    if (totalAmountDiv) {
      if (isNoAward) {
        totalAmountDiv.innerHTML = '&nbsp;';
      } else {
        totalAmountDiv.textContent = rowTotalAmount > 0 ? `${rowTotalAmount.toLocaleString('ja-JP')}円` : '0円';
      }
    }

    // サマリー計算は支給無し行を除外
    if (!isNoAward) {
      totalCount += targetCount;
      totalAmount += rowTotalAmount;
    }
  });

  // サマリーを更新
  const totalCountSummary = document.getElementById('award-summary-total-count');
  const totalAmountSummary = document.getElementById('award-summary-total-amount');

  if (totalCountSummary) {
    totalCountSummary.textContent = totalCount;
  }
  if (totalAmountSummary) {
    totalAmountSummary.textContent = totalAmount > 0 ? `${totalAmount.toLocaleString('ja-JP')}円` : '0円';
  }
}

// ===== ルール画面管理機能 =====

/** ルール編集パネルを描画 */
/** セクションのアコーディオン開閉を切り替える */
function toggleSectionAccordion(sectionNo) {
  const card = document.getElementById(`section-card-${sectionNo}`);
  if (!card) return;

  const contentElem = card.querySelector('.section-content');
  const toggleIcon = card.querySelector('.section-toggle-icon');

  if (!contentElem || !toggleIcon) return;

  const isHidden = contentElem.classList.contains('hidden');

  if (isHidden) {
    // 開く
    contentElem.classList.remove('hidden');
    toggleIcon.textContent = '▲';
  } else {
    // たたむ
    contentElem.classList.add('hidden');
    toggleIcon.textContent = '▼';
  }
}

/** すべてのセクションを一括で開閉する */
function toggleAllSections(open) {
  const contents = document.querySelectorAll('.section-content');
  const icons = document.querySelectorAll('.section-toggle-icon');

  contents.forEach(content => {
    if (open) {
      content.classList.remove('hidden');
    } else {
      content.classList.add('hidden');
    }
  });

  icons.forEach(icon => {
    icon.textContent = open ? '▲' : '▼';
  });
}

async function renderRulesEditPanel() {
  const container = document.getElementById('rules-edit-container');
  if (!container) {
    console.error('❌ rules-edit-container 要素が見つかりません');
    return;
  }

  try {
    const res = await adminFetch('/api/admin/rules');
    if (!res.ok) {
      console.error('❌ API レスポンスエラー:', res.status);
      container.innerHTML = '<p class="text-red-600">ルール読み込みエラー (HTTP ' + res.status + ')</p>';
      return;
    }

    const rulesData = await res.json();
    const { header, sections } = rulesData;

    // ヘッダー編集フォーム
    let html = `
      <div class="space-y-4 mb-6 pb-6 border-b border-slate-300">
        <h3 class="text-base font-bold text-slate-900">ヘッダー情報</h3>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">タイトル</label>
            <input type="text" id="rules-header-title" class="w-full px-3 py-2 border border-slate-300 rounded" value="${escapeHtml(header.title)}" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">日付</label>
            <input type="text" id="rules-header-date" class="w-full px-3 py-2 border border-slate-300 rounded" value="${escapeHtml(header.date)}" />
          </div>
          <div class="col-span-2">
            <label class="block text-xs font-semibold text-slate-700 mb-1">組織名</label>
            <input type="text" id="rules-header-department" class="w-full px-3 py-2 border border-slate-300 rounded" value="${escapeHtml(header.department)}" />
          </div>
        </div>
      </div>
    `;

    // 一括開閉ボタン
    html += `
      <div class="mb-4 flex gap-2">
        <button type="button" class="px-3 py-2 bg-slate-100 text-slate-700 rounded font-semibold text-sm hover:bg-slate-200 transition" onclick="toggleAllSections(true)">📂 すべて開く</button>
        <button type="button" class="px-3 py-2 bg-slate-100 text-slate-700 rounded font-semibold text-sm hover:bg-slate-200 transition" onclick="toggleAllSections(false)">📁 すべてたたむ</button>
      </div>
    `;

    // セクション編集カード
    html += '<div class="space-y-4">';
    sections.forEach((section) => {
      const isEnabled = section.enabled !== false;
      const bgClass = isEnabled ? 'bg-white' : 'bg-slate-50 opacity-60';
      html += `
        <div class="border border-slate-300 rounded-lg p-4 ${bgClass} transition" id="section-card-${section.no}">
          <!-- ヘッダー行（クリック可能） -->
          <div class="section-header cursor-pointer flex items-center justify-between mb-4 pb-3 border-b border-slate-200 hover:bg-slate-100 -mx-4 px-4 py-3 rounded transition" data-section-no="${section.no}">
            <div class="flex items-center gap-2">
              <span class="section-toggle-icon text-slate-600 font-bold" style="min-width: 16px;">▼</span>
              <h4 class="text-sm font-bold text-slate-900">
                <span class="inline-block w-6 h-6 bg-slate-200 text-slate-700 rounded text-xs leading-6 text-center mr-2">${section.no}</span>
                ${escapeHtml(section.title)}
              </h4>
            </div>
            <label class="flex items-center gap-2 cursor-pointer section-toggle-label" onclick="event.stopPropagation();">
              <input type="checkbox" class="section-toggle" data-section-no="${section.no}" ${isEnabled ? 'checked' : ''} />
              <span class="text-xs font-semibold text-slate-600">${isEnabled ? '表示' : '非表示'}</span>
            </label>
          </div>

          <!-- コンテンツエリア（初期状態で hidden） -->
          <div class="section-content hidden" id="section-content-editor-${section.no}">
            <div class="space-y-3 mb-4"></div>
            <div class="flex flex-wrap gap-2 pt-3 border-t border-slate-200">
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'text')">＋ 文章</button>
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'list')">＋ 箇条書き</button>
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'subheading')">＋ 見出し</button>
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'image')">＋ 画像</button>
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'calcBox')">＋ 計算式</button>
              <button type="button" class="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addContentElement(${section.no}, 'table')">＋ テーブル</button>
            </div>
          </div>
        </div>
      `;
    });
    html += '</div>';

    // 保存ボタン・履歴復元ボタン
    html += `
      <div class="mt-8 flex gap-3">
        <button class="px-4 py-2 bg-emerald-600 text-white rounded font-semibold hover:bg-emerald-700 text-sm transition" onclick="saveRulesChanges()">💾 ルール変更を保存</button>
        <button class="px-4 py-2 bg-amber-500 text-white rounded font-semibold hover:bg-amber-600 text-sm transition" onclick="openRulesBackupModal()">🕒 編集履歴・復元</button>
      </div>
    `;

    container.innerHTML = html;

    // セクションのコンテンツ要素をフォーム UI として描画
    sections.forEach((section) => {
      if (section.content && Array.isArray(section.content)) {
        section.content.forEach((item, index) => {
          renderContentForm(section.no, item, index);
        });
      }
    });

    // セクションヘッダーのクリック開閉イベント
    document.querySelectorAll('.section-header').forEach(header => {
      header.addEventListener('click', (e) => {
        // ON/OFFスイッチのクリックは除外
        if (e.target.closest('.section-toggle-label')) return;

        const sectionNo = parseInt(header.dataset.sectionNo, 10);
        toggleSectionAccordion(sectionNo);
      });
    });

    // トグル変更イベント
    document.querySelectorAll('.section-toggle').forEach(checkbox => {
      checkbox.addEventListener('change', (e) => {
        const sectionNo = parseInt(e.target.dataset.sectionNo, 10);
        const card = document.getElementById(`section-card-${sectionNo}`);
        if (e.target.checked) {
          card.classList.remove('bg-slate-50', 'opacity-60');
          card.classList.add('bg-white');
        } else {
          card.classList.add('bg-slate-50', 'opacity-60');
        }
      });
    });

  } catch (err) {
    console.error('❌ ルール編集パネル描画エラー:', err);
    console.error('スタックトレース:', err.stack);
    container.innerHTML = `<p class="text-red-600">❌ エラー: ${escapeHtml(err.message)}</p>`;
  }
}

/** ルール変更を保存 */
async function saveRulesChanges() {
  try {

    // ヘッダー情報を取得
    const header = {
      title: document.getElementById('rules-header-title')?.value || '',
      label: 'Incentive Rule',
      date: document.getElementById('rules-header-date')?.value || '',
      department: document.getElementById('rules-header-department')?.value || '',
      pillars: [
        { text: '品質（質）', separator: '✖' },
        { text: '生産性（量）', separator: '✖' },
        { text: '収益力（規模）', separator: null }
      ]
    };

    // セクション情報を取得
    const sections = [];
    const checkboxes = document.querySelectorAll('.section-toggle');

    checkboxes.forEach((checkbox) => {
      const sectionNo = parseInt(checkbox.dataset.sectionNo, 10);
      const enabled = checkbox.checked;

      // フォーム値からコンテンツ配列を生成
      const content = gatherSectionContent(sectionNo);

      // h4からタイトルを抽出（span番号部分を除外）
      const h4 = document.querySelector(`#section-card-${sectionNo} h4`);
      let title = '';
      if (h4) {
        // h4直下のテキストノードを取得
        for (const node of h4.childNodes) {
          if (node.nodeType === Node.TEXT_NODE) {
            title = node.textContent.trim();
            break;
          }
        }
        // テキストノードが見つからない場合は全テキストから抽出
        if (!title) {
          title = h4.textContent.trim().replace(/^\d+\s+/, '').trim();
        }
      }
      sections.push({
        no: sectionNo,
        enabled,
        title,
        content
      });
    });

    // 番号順にソート
    sections.sort((a, b) => a.no - b.no);

    // JSON ペイロードの確認（テーブルデータを含むか）
    const payload = { header, sections };

    // API呼び出し
    const res = await adminFetch('/api/admin/rules', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    const result = await res.json();

    if (!result.ok) {
      alert(`⚠️ 保存に失敗しました: ${result.errors?.[0] || 'Unknown error'}`);
      return;
    }

    // 保存成功後、**アラート前に**両方の画面を自動で再描画
    await Promise.all([
      renderRules(),           // 一般ユーザー用ルール表示画面を更新
      renderRulesEditPanel()   // 管理用編集フォームを更新
    ]);

    // その後でアラート表示
    alert('✅ ルール設定を保存しました');
  } catch (err) {
    console.error('❌ ルール保存エラー:', err);
    alert(`❌ エラー: ${err.message}`);
  }
}


/** コンテンツ要素をフォーム UI として描画 */
function renderContentForm(sectionNo, item, index, parentOverride) {
  const editor = document.getElementById(`section-content-editor-${sectionNo}`);
  if (!editor) return;

  // 新しいアコーディオン構造では .space-y-3 が内部にある
  const contentWrapper = parentOverride || editor.querySelector('.space-y-3') || editor;

  const itemId = `content-${sectionNo}-${index}`;
  const itemType = item.type || 'text';
  let formHtml = '';

  switch (itemType) {
    case 'text':
    case 'subheading': {
      // 太字タグを保護してから、他の HTML タグを除去
      let processedText = item.text || '';
      // <b class="..."> タグのみを一時的にプレースホルダに置き換え
      const boldTags = [];
      processedText = processedText.replace(/<b\s+class="[^"]*">([^<]*)<\/b>/g, (match, content) => {
        boldTags.push({ tag: match, content });
        return `__BOLD_TAG_${boldTags.length - 1}__`;
      });
      // <br> を改行に変換
      processedText = processedText
        .replace(/<br>/g, '\n')
        .replace(/<br\s*\/>/g, '\n');
      // その他の HTML タグを削除（太字タグ以外）
      processedText = processedText.replace(/<[^>]*>/g, '');
      // プレースホルダを太字タグに置き換え戻す
      boldTags.forEach((bold, idx) => {
        processedText = processedText.replace(`__BOLD_TAG_${idx}__`, bold.tag);
      });

      const displayText = processedText.trim();

      formHtml = `
        <div class="border border-slate-200 rounded p-3 bg-slate-50" id="${itemId}" data-content-type="${itemType}">
          <div class="flex justify-between items-start mb-2">
            <div>
              <span class="text-xs font-semibold text-slate-600">${itemType === 'text' ? '📝 文章' : '📌 見出し'}</span>
              <p class="text-xs text-slate-500 mt-1">改行は Enter キーで入力してください</p>
            </div>
            <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteContentElement('${itemId}')">🗑️ 削除</button>
          </div>

          <!-- 装飾ツールバー -->
          <div class="mb-2 flex gap-1">
            <button type="button" class="px-2 py-1 text-xs bg-slate-200 text-slate-700 rounded hover:bg-slate-300 font-bold border border-slate-300" onclick="applyBoldFormatting('${itemId}')">
              [ B ] 太字
            </button>
          </div>

          <textarea class="w-full px-2 py-2 border border-slate-300 rounded text-sm" rows="4" placeholder="テキストを入力してください（改行は Enter キーで）" data-item-textarea="${itemId}">${displayText}</textarea>
        </div>
      `;
      break;
    }

    case 'list': {
      const items = item.items || [];
      formHtml = `
        <div class="border border-slate-200 rounded p-3 bg-slate-50" id="${itemId}" data-content-type="list">
          <div class="flex justify-between items-start mb-2">
            <span class="text-xs font-semibold text-slate-600">📋 箇条書き</span>
            <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteContentElement('${itemId}')">🗑️ 削除</button>
          </div>
          <div class="space-y-2" id="list-items-${itemId}">
            ${items.map((listItem, idx) => `
              <div class="flex gap-2">
                <input type="text" class="flex-1 px-2 py-1 border border-slate-300 rounded text-sm" value="${escapeHtml(listItem)}" data-list-index="${idx}" />
                <button type="button" class="px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200" onclick="deleteListItem('${itemId}', ${idx})">削除</button>
              </div>
            `).join('')}
          </div>
          <button type="button" class="mt-2 px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addListItem('${itemId}')">＋ 項目を追加</button>
        </div>
      `;
      break;
    }

    case 'image': {
      const imageSrc = item.src || '';
      formHtml = `
        <div class="border border-slate-200 rounded p-3 bg-slate-50" id="${itemId}" data-content-type="image">
          <div class="flex justify-between items-start mb-3">
            <span class="text-xs font-semibold text-slate-600">🖼️ 画像</span>
            <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteContentElement('${itemId}')">🗑️ 削除</button>
          </div>

          <!-- 画像プレビュー -->
          ${imageSrc ? `
            <div class="mb-3 p-2 bg-white rounded border border-slate-300 text-center">
              <img src="${escapeHtml(imageSrc)}" class="h-auto max-h-96 object-contain mx-auto" alt="画像プレビュー" />
              <p class="text-xs text-slate-500 mt-2">${escapeHtml(imageSrc)}</p>
            </div>
          ` : `
            <div class="mb-3 p-4 bg-white rounded border-2 border-dashed border-slate-300 text-center">
              <p class="text-xs text-slate-500">画像が選択されていません</p>
            </div>
          `}

          <!-- ファイルアップロード -->
          <div class="mb-3 flex gap-2">
            <button type="button" class="flex-1 px-3 py-2 bg-blue-500 text-white text-sm rounded hover:bg-blue-600" onclick="triggerImageUpload('${itemId}')">
              📷 画像を選択して差し替える
            </button>
            ${imageSrc ? `<button type="button" class="px-3 py-2 bg-red-100 text-red-700 text-sm rounded hover:bg-red-200" onclick="clearImage('${itemId}')">🗑️ 削除</button>` : ''}
          </div>
          <input type="file" class="hidden image-file-input" accept="image/*" onchange="handleImageUpload('${itemId}', event)" />

          <!-- キャプション入力 -->
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">画像キャプション</label>
            <input type="text" class="w-full px-2 py-1 border border-slate-300 rounded text-sm image-caption-input" placeholder="例：品質（質）評価の算出例" value="${escapeHtml(item.caption || '')}" />
          </div>

          <!-- 隠しフィールド：画像パス -->
          <input type="hidden" class="image-src-input" value="${escapeHtml(imageSrc)}" />
        </div>
      `;
      break;
    }

    case 'calcBox':
      formHtml = `
        <div class="border border-slate-200 rounded p-3 bg-slate-50" id="${itemId}" data-content-type="calcBox">
          <div class="flex justify-between items-start mb-2">
            <span class="text-xs font-semibold text-slate-600">📐 計算ボックス</span>
            <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteContentElement('${itemId}')">🗑️ 削除</button>
          </div>
          <input type="text" class="w-full px-2 py-1 border border-slate-300 rounded text-sm mb-2 calcbox-title-input" placeholder="タイトル（オプション）" value="${escapeHtml(item.title || '')}" />
          <textarea class="w-full px-2 py-1 border border-slate-300 rounded text-sm calcbox-html-textarea" rows="3" placeholder="計算式またはテキスト">${escapeHtml(item.html || '')}</textarea>
        </div>
      `;
      break;

    case 'table': {
      const headers = item.headers || [];
      const rows = item.rows || [];
      const aligns = item.aligns || headers.map(() => 'left');
      const accentFirst = item.accentFirst !== undefined ? item.accentFirst : false;
      formHtml = `
        <div class="border border-slate-200 rounded p-3 bg-slate-50" id="${itemId}" data-content-type="table" data-table-aligns="${JSON.stringify(aligns).replace(/"/g, '&quot;')}" data-accent-first="${accentFirst}">
          <div class="flex justify-between items-start mb-3">
            <span class="text-xs font-semibold text-slate-600">📊 テーブル</span>
            <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteContentElement('${itemId}')">🗑️ 削除</button>
          </div>

          <!-- ヘッダー行 -->
          <div class="mb-3 p-2 bg-white rounded border border-slate-300">
            <p class="text-xs font-semibold text-slate-600 mb-2">ヘッダー</p>
            <div class="space-y-2" id="table-headers-${itemId}">
              ${headers.map((h, idx) => `
                <input type="text" class="w-full px-2 py-1 border border-slate-300 rounded text-sm" value="${escapeHtml(h)}" data-header-index="${idx}" />
              `).join('')}
            </div>
          </div>

          <!-- データ行 -->
          <div class="mb-3 p-2 bg-white rounded border border-slate-300">
            <p class="text-xs font-semibold text-slate-600 mb-2">データ行</p>
            <div class="space-y-3" id="table-rows-${itemId}">
              ${rows.map((row, rowIdx) => `
                <div class="p-2 bg-slate-50 rounded border border-slate-200">
                  <div class="flex justify-between items-center mb-2">
                    <span class="text-xs text-slate-500">行 ${rowIdx + 1}</span>
                    <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteTableRow('${itemId}', ${rowIdx})">削除</button>
                  </div>
                  <div class="space-y-1" id="table-row-${itemId}-${rowIdx}">
                    ${row.map((cell, cellIdx) => `
                      <input type="text" class="w-full px-2 py-1 border border-slate-300 rounded text-xs" value="${escapeHtml(cell)}" data-row-index="${rowIdx}" data-cell-index="${cellIdx}" />
                    `).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
            <button type="button" class="mt-2 px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200 transition" onclick="addTableRow('${itemId}', ${headers.length})">＋ 行を追加</button>
          </div>
        </div>
      `;
      break;
    }
  }

  if (formHtml) {
    const div = document.createElement('div');
    div.innerHTML = formHtml;
    contentWrapper.appendChild(div.firstElementChild);
  }
}

/** コンテンツ要素を追加 */
function addContentElement(sectionNo, type) {
  const editor = document.getElementById(`section-content-editor-${sectionNo}`);
  if (!editor) return;

  // 新しいアコーディオン構造では .space-y-3 が内部にある
  const contentWrapper = editor.querySelector('.space-y-3') || editor;
  const index = contentWrapper.children.length;
  const itemId = `content-${sectionNo}-${index}`;
  let item = { type };

  if (type === 'text' || type === 'subheading') {
    item.text = '';
  } else if (type === 'list') {
    item.items = [''];
  } else if (type === 'image') {
    item.src = '';
    item.caption = '';
  } else if (type === 'calcBox') {
    item.title = '';
    item.html = '';
  } else if (type === 'table') {
    item.headers = ['', ''];
    item.rows = [['', '']];
    item.accentFirst = false;
    item.aligns = ['left', 'left'];
  }

  renderContentForm(sectionNo, item, index);
}

/** コンテンツ要素を削除 */
function deleteContentElement(itemId) {
  const elem = document.getElementById(itemId);
  if (elem) {
    elem.parentElement.removeChild(elem);
  }
}

/** リスト項目を削除 */
function deleteListItem(itemId, index) {
  const container = document.getElementById(`list-items-${itemId}`);
  if (container && container.children[index]) {
    container.removeChild(container.children[index]);
  }
}

/** リスト項目を追加 */
function addListItem(itemId) {
  const container = document.getElementById(`list-items-${itemId}`);
  if (!container) return;

  const index = container.children.length;
  const div = document.createElement('div');
  div.className = 'flex gap-2';
  div.innerHTML = `
    <input type="text" class="flex-1 px-2 py-1 border border-slate-300 rounded text-sm" value="" data-list-index="${index}" />
    <button type="button" class="px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200" onclick="deleteListItem('${itemId}', ${index})">削除</button>
  `;
  container.appendChild(div);
}

/** 選択テキストに太字装飾を適用 */
function applyBoldFormatting(itemId) {
  const item = document.getElementById(itemId);
  if (!item) return;

  const textarea = item.querySelector('textarea[data-item-textarea]');
  if (!textarea) return;

  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selectedText = textarea.value.substring(start, end);

  if (!selectedText) {
    alert('太字にするテキストを選択してください');
    return;
  }

  // 選択テキストの前後にタグを挿入
  const beforeText = textarea.value.substring(0, start);
  const afterText = textarea.value.substring(end);
  const boldedText = `<b class="text-slate-900">${selectedText}</b>`;

  textarea.value = beforeText + boldedText + afterText;

  // キャレット位置を更新
  const newCursorPos = start + boldedText.length;
  textarea.focus();
  textarea.setSelectionRange(newCursorPos, newCursorPos);

}

/** 画像ファイル入力をトリガー */
function triggerImageUpload(itemId) {
  const fileInput = document.querySelector(`#${itemId} .image-file-input`);
  if (fileInput) {
    fileInput.click();
  }
}

/** 画像ファイルをアップロード */
async function handleImageUpload(itemId, event) {
  const file = event.target.files?.[0];
  if (!file) return;

  // サイズ超過はサーバーへ送る前に知らせる（大きすぎる画像は送信に時間がかかり、サーバー側で弾かれるため）
  if (file.size > 10 * 1024 * 1024) {
    alert('❌ 画像アップロードに失敗しました: ファイルサイズが大きすぎます（最大10MB）');
    event.target.value = '';
    return;
  }

  try {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = e.target?.result?.split(',')[1];
      if (!base64) return;


      const res = await adminFetch('/api/admin/rules/upload-image', {
        method: 'POST',
        body: JSON.stringify({
          base64,
          filename: file.name
        })
      });

      // サーバーが JSON 以外（Express の既定エラーページ等）を返した場合も、無言で終わらせずメッセージを出す
      const result = await res.json().catch(() => ({ ok: false, errors: [`サーバーエラー（HTTP ${res.status}）`] }));
      if (result.ok && result.imagePath) {
        updateImagePreview(itemId, result.imagePath);
      } else {
        alert('❌ 画像アップロードに失敗しました: ' + (result.errors?.[0] || 'Unknown error'));
      }
    };
    reader.readAsDataURL(file);
  } catch (err) {
    console.error('❌ 画像アップロードエラー:', err);
    alert('❌ エラー: ' + err.message);
  }
}

/** 画像プレビューを更新 */
function updateImagePreview(itemId, imagePath) {
  const item = document.getElementById(itemId);
  if (!item) return;

  // 隠しフィールドにパスを保存
  const srcInput = item.querySelector('.image-src-input');
  if (srcInput) {
    srcInput.value = imagePath;
  }

  // プレビューを再描画
  const previewDiv = item.querySelector('[class*="bg-white"]');
  if (previewDiv) {
    previewDiv.innerHTML = `
      <img src="${escapeHtml(imagePath)}" class="h-auto max-h-96 object-contain mx-auto" alt="画像プレビュー" />
      <p class="text-xs text-slate-500 mt-2">${escapeHtml(imagePath)}</p>
    `;
  }

  // 削除ボタンを追加
  const buttonContainer = item.querySelector('[class*="flex gap-2"]');
  if (buttonContainer && !buttonContainer.querySelector('[class*="bg-red"]')) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'px-3 py-2 bg-red-100 text-red-700 text-sm rounded hover:bg-red-200';
    delBtn.textContent = '🗑️ 削除';
    delBtn.onclick = () => clearImage(itemId);
    buttonContainer.appendChild(delBtn);
  }
}

/** テーブルに行を追加 */
function addTableRow(itemId, columnCount) {
  const container = document.getElementById(`table-rows-${itemId}`);
  if (!container) return;

  const rowIdx = container.children.length;
  const row = document.createElement('div');
  row.className = 'p-2 bg-slate-50 rounded border border-slate-200';

  // 外側の wrapper div を作成
  row.innerHTML = `
    <div class="flex justify-between items-center mb-2">
      <span class="text-xs text-slate-500">行 ${rowIdx + 1}</span>
      <button type="button" class="text-xs text-red-600 hover:text-red-800" onclick="deleteTableRow('${itemId}', ${rowIdx})">削除</button>
    </div>
    <div class="space-y-1" id="table-row-${itemId}-${rowIdx}">
      ${Array(columnCount).fill().map((_, idx) => `
        <input type="text" class="w-full px-2 py-1 border border-slate-300 rounded text-xs" value="" data-row-index="${rowIdx}" data-cell-index="${idx}" />
      `).join('')}
    </div>
  `;
  container.appendChild(row);
}

/** テーブルの行を削除 */
function deleteTableRow(itemId, rowIdx) {
  const row = document.getElementById(`table-row-${itemId}-${rowIdx}`);
  if (row) {
    row.remove();
  }
}

/** 画像を削除 */
function clearImage(itemId) {
  const item = document.getElementById(itemId);
  if (!item) return;

  // 隠しフィールドをクリア
  const srcInput = item.querySelector('.image-src-input');
  if (srcInput) {
    srcInput.value = '';
  }

  // プレビューをクリア
  const previewDiv = item.querySelector('[class*="bg-white"]');
  if (previewDiv) {
    previewDiv.innerHTML = `
      <div class="p-4 bg-white rounded border-2 border-dashed border-slate-300 text-center">
        <p class="text-xs text-slate-500">画像が選択されていません</p>
      </div>
    `;
  }

  // 削除ボタンを削除
  const delBtn = item.querySelector('[class*="bg-red"]');
  if (delBtn) {
    delBtn.remove();
  }
}

/** フォーム値から JSON コンテンツ配列を生成 */
function gatherSectionContent(sectionNo) {
  const editor = document.getElementById(`section-content-editor-${sectionNo}`);
  if (!editor) return [];

  const content = [];
  const items = editor.querySelectorAll('[id^="content-"]');

  items.forEach((item, idx) => {
    const contentType = item.getAttribute('data-content-type');

    if (contentType === 'text' || contentType === 'subheading') {
      const textarea = item.querySelector('textarea');
      if (textarea) {
        // 改行をHTMLの<br>タグに変換
        const plainText = textarea.value.trim();
        const htmlText = plainText
          .split('\n')
          .map((line, idx, arr) => idx < arr.length - 1 ? line + '<br>' : line)
          .join('');

        content.push({
          type: contentType,
          text: htmlText
        });
      }
    } else if (contentType === 'list') {
      const listItems = Array.from(item.querySelectorAll('input[data-list-index]')).map(inp => inp.value);
      content.push({
        type: 'list',
        items: listItems.filter(v => v.trim())
      });
    } else if (contentType === 'image') {
      const src = item.querySelector('.image-src-input')?.value || '';
      const caption = item.querySelector('.image-caption-input')?.value || '';
      if (src) { // 画像パスがある場合のみ追加
        content.push({
          type: 'image',
          src,
          caption
        });
      }
    } else if (contentType === 'calcBox') {
      const title = item.querySelector('.calcbox-title-input')?.value || '';
      const html = item.querySelector('.calcbox-html-textarea')?.value || '';
      content.push({
        type: 'calcBox',
        title,
        html,
        fitWidth: true
      });
    } else if (contentType === 'table') {
      const itemId = item.id;
      // ヘッダーを収集：table-headers-${itemId} 内の全 input を取得
      const headers = Array.from(item.querySelectorAll(`#table-headers-${itemId} input`)).map(inp => inp.value.trim());

      // データ行を収集：HTML 構造に合わせて、table-rows → wrapper div → table-row-* div まで traverse
      const rows = [];
      const tableRowsContainer = item.querySelector(`#table-rows-${itemId}`);
      if (tableRowsContainer) {
        // table-rows の直下の wrapper div を取得
        const wrapperDivs = Array.from(tableRowsContainer.children);

        wrapperDivs.forEach((wrapperDiv, wIdx) => {
          // wrapper div の中の id="table-row-*" div を探索
          const rowDivs = wrapperDiv.querySelectorAll(`div[id^="table-row-"]`);

          rowDivs.forEach(rowContainer => {
            const cells = Array.from(rowContainer.querySelectorAll('input')).map(inp => inp.value);
            // セルが1つ以上データを含む場合のみ行を追加
            if (cells.some(c => c.trim())) {
              rows.push(cells);
            } else {
            }
          });
        });
      }

      // テーブルのヘッダーが存在する場合、メタデータを保持して保存
      if (headers.length > 0) {
        // データ属性から元の aligns と accentFirst を復元
        let aligns = headers.map(() => 'left');
        let accentFirst = false;
        try {
          const alignsStr = item.getAttribute('data-table-aligns');
          if (alignsStr && typeof alignsStr === 'string' && alignsStr.length > 0) {
            aligns = JSON.parse(alignsStr.replace(/&quot;/g, '"'));
          }
          const accentFirstStr = item.getAttribute('data-accent-first');
          if (accentFirstStr === 'true') {
            accentFirst = true;
          }
        } catch (e) {
          console.error('テーブルメタデータの復元に失敗:', e);
        }

        content.push({
          type: 'table',
          headers,
          rows, // 空配列の場合も保持（ユーザーが行を追加する前のテーブル）
          accentFirst,
          aligns
        });
      }
    }
  });

  return content;
}

// ===== ルール編集履歴・復元機能 =====

/**
 * ルール編集履歴・復元モーダルを開く。
 * バックアップ一覧を取得してモーダルダイアログで表示。
 */
async function openRulesBackupModal() {
  try {
    const res = await adminFetch('/api/admin/rules/backups');
    if (!res.ok) {
      alert('バックアップ一覧の取得に失敗しました');
      return;
    }

    const data = await res.json();
    const backups = data.backups || [];

    if (backups.length === 0) {
      alert('バックアップが存在しません');
      return;
    }

    // モーダルを表示
    showRulesBackupModal(backups);
  } catch (err) {
    console.error('バックアップ一覧取得エラー:', err);
    alert('バックアップ一覧の取得に失敗しました: ' + err.message);
  }
}

/**
 * ルール編集履歴・復元モーダルを描画して表示。
 * @param {Array<Object>} backups - バックアップ履歴の配列（{ filename, displayDate, savedAt }）
 */
function showRulesBackupModal(backups) {
  // 既存のモーダルがあれば削除
  const existing = document.getElementById('rules-backup-modal');
  if (existing) existing.remove();

  // モーダル要素を作成
  const modal = document.createElement('div');
  modal.id = 'rules-backup-modal';
  modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm';

  // バックアップ一覧をHTML化
  const backupListHtml = backups
    .map((backup, idx) => {
      return `
        <div class="flex items-center justify-between p-3 bg-white border-b border-slate-200 hover:bg-slate-50 transition">
          <div class="flex-1">
            <p class="font-semibold text-slate-900">${escapeHtml(backup.displayDate)}</p>
            <p class="text-xs text-slate-500">ファイル: ${escapeHtml(backup.filename)}</p>
          </div>
          <button
            type="button"
            class="px-3 py-2 bg-amber-500 text-white rounded font-semibold text-sm hover:bg-amber-600 transition"
            onclick="restoreRulesBackup('${escapeHtml(backup.filename)}')">
            🔄 この時点に戻す
          </button>
        </div>
      `;
    })
    .join('');

  modal.innerHTML = `
    <div class="bg-white rounded-xl shadow-2xl max-w-2xl w-full mx-4 max-h-96 flex flex-col">
      <div class="px-6 py-4 border-b border-slate-300 bg-gradient-to-r from-amber-50 to-orange-50">
        <h2 class="text-lg font-bold text-slate-900">🕒 編集履歴・復元</h2>
        <p class="text-xs text-slate-600 mt-1">過去に保存されたルール設定から復元できます（最新30件）</p>
      </div>
      <div class="overflow-y-auto flex-1">
        ${backupListHtml}
      </div>
      <div class="px-6 py-4 bg-slate-50 border-t border-slate-200 text-right">
        <button
          type="button"
          class="px-4 py-2 bg-slate-300 text-slate-700 rounded font-semibold hover:bg-slate-400 transition"
          onclick="closeRulesBackupModal()">
          ✕ 閉じる
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // モーダル背景クリックで閉じる
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeRulesBackupModal();
    }
  });

  // ESC キーで閉じる
  const handleEscape = (e) => {
    if (e.key === 'Escape') {
      closeRulesBackupModal();
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);
}

/**
 * ルール編集履歴・復元モーダルを閉じる。
 */
function closeRulesBackupModal() {
  const modal = document.getElementById('rules-backup-modal');
  if (modal) modal.remove();
}

/**
 * 指定されたバックアップから復元する。
 * @param {string} filename - バックアップファイル名
 */
async function restoreRulesBackup(filename) {
  // 確認ダイアログを表示
  const confirmed = confirm(
    `このバックアップ（${escapeHtml(filename)}）から復元してもよろしいですか？\n\n現在のルール設定は上書きされます。`
  );
  if (!confirmed) return;

  try {
    const res = await adminFetch('/api/admin/rules/restore', {
      method: 'POST',
      body: JSON.stringify({ filename }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('復元に失敗しました: ' + (data.errors ? data.errors.join(', ') : '不明なエラー'));
      return;
    }

    // 成功メッセージを表示
    alert('✅ バックアップから復元しました。\n\nルール編集パネルをリロードします。');

    // モーダルを閉じる
    closeRulesBackupModal();

    // ルール編集パネルをリロード
    await renderRulesEditPanel();
    alert('✅ ルール編集パネルを更新しました。');
  } catch (err) {
    console.error('ルール復元エラー:', err);
    alert('復元処理中にエラーが発生しました: ' + err.message);
  }
}

/**
 * v4.1.0: hero-banner を受賞者情報で更新（管理者は draft、一般ユーザーは public）
 */
async function renderAwardeeInfoDisplay(top3) {
  try {
    // 管理者モード: draft データを取得、一般ユーザー: 公開データを取得
    const apiUrl = isAdminMode ? '/api/admin/awardee-info' : '/api/awardee-info';
    const res = isAdminMode ? await adminFetch(apiUrl) : await fetch(apiUrl);
    if (!res.ok) {
      console.warn('受賞者情報取得失敗:', res.status);
      return;
    }

    const result = await res.json();
    const awardeeInfo = result.data || { photo: null, title: null, comments: [] };

    const heroBanner = document.getElementById('hero-banner');
    const heroDefault = document.getElementById('hero-default');
    const heroCustom = document.getElementById('hero-custom');
    const heroPhoto = document.getElementById('hero-photo');
    const heroTextContainer = document.getElementById('hero-text-container');

    // 写真またはタイトルのいずれかがある場合のみ hero-banner を表示
    if (awardeeInfo.photo || awardeeInfo.title) {
      if (awardeeInfo.photo) {
        if (heroPhoto) {
          // 純粋な Base64 を Data URL 形式に変換
          heroPhoto.src = 'data:image/png;base64,' + awardeeInfo.photo.base64;
          heroPhoto.classList.remove('hidden');
        }
        // 写真がある場合は負のマージンを適用
        if (heroTextContainer) heroTextContainer.style.marginTop = '-2.25rem';
      } else {
        // 写真がない場合は画像要素を非表示に、マージンをリセット
        if (heroPhoto) heroPhoto.classList.add('hidden');
        if (heroTextContainer) heroTextContainer.style.marginTop = '0';
      }
      if (awardeeInfo.title && awardeeInfo.title.text) {
        const titleEl = document.getElementById('hero-text');
        if (titleEl) {
          // 改行を <br> に変換
          const textWithBreaks = awardeeInfo.title.text.replace(/\r\n|\n/g, '<br>');
          titleEl.innerHTML = textWithBreaks;
          // タイトルテキストがある場合のみコンテナを表示
          if (heroTextContainer) heroTextContainer.classList.remove('hidden');
        }
      } else {
        // タイトルテキストがない場合はコンテナを非表示に
        if (heroTextContainer) heroTextContainer.classList.add('hidden');
      }

      // デフォルトを非表示、カスタムを表示、hero-banner 全体を表示
      if (heroDefault) heroDefault.classList.add('hidden');
      if (heroCustom) heroCustom.classList.remove('hidden');
      if (heroBanner) heroBanner.classList.remove('hidden');
    } else {
      // 未設定時は hero-banner 全体を非表示にする
      if (heroBanner) heroBanner.classList.add('hidden');
    }

    // 表彰台にコメントを反映（top3 の受賞者コメント）
    if (awardeeInfo.comments && awardeeInfo.comments.length > 0 && top3 && top3.length > 0) {
      top3.forEach(emp => {
        // 社員番号フィールド（両方対応）
        const empId = emp.employeeId || emp['社員番号'];
        if (empId) {
          const comment = awardeeInfo.comments.find(c => c.employeeId === empId);
          if (comment) {
            emp.awardeeComment = comment.comment;
          }
        }
      });
    }
  } catch (err) {
    console.error('受賞者情報表示エラー:', err);
    // エラーでも表示は続行（軽微なエラー）
  }
}

/**
 * v4.1.0: 受賞者情報管理パネルを描画する
 */
async function renderAwardeeInfoPanel() {
  const container = document.getElementById('awardee-panel-container');
  if (!container) return;

  try {
    // 社員データを事前に取得（社員名マッピング用）
    const draftDataRes = await adminFetch('/api/admin/draft-data');
    let empNameMap = new Map();
    if (draftDataRes.ok) {
      const draftData = await draftDataRes.json();
      if (draftData.allEmployees && Array.isArray(draftData.allEmployees)) {
        draftData.allEmployees.forEach(emp => {
          empNameMap.set(emp.社員番号, emp.社員名 || '不明');
        });
      }
    }

    // draft 受賞者情報を取得
    const res = await adminFetch('/api/admin/awardee-info');
    if (!res.ok) {
      throw new Error(`受賞者情報取得エラー: ${res.status}`);
    }

    const result = await res.json();
    const awardeeInfo = result.data || { photo: null, title: null, comments: [] };

    let html = `
      <div class="space-y-6">
        <!-- 写真アップロードセクション -->
        <section class="glass-card p-6">
          <h3 class="text-base font-bold text-slate-900 mb-2">📸 ランキング背景写真</h3>
          <p class="text-xs text-slate-500 mb-4">ランキング一覧の最上部に表示される背景写真。</p>

          <div class="space-y-3">
            ${awardeeInfo.photo ? `
              <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <p class="text-sm text-slate-600">✅ 写真が登録されています</p>
                <p class="text-xs text-slate-500 mt-1">サイズ: ${(awardeeInfo.photo.base64.length / 1024).toFixed(1)} KB</p>
              </div>
              <button type="button" onclick="deleteAwardeePhoto()" class="px-3 py-2 bg-red-500 text-white text-sm rounded hover:bg-red-600 transition">
                写真を削除
              </button>
            ` : `
              <p class="text-sm text-slate-500">未登録</p>
              <input type="file" id="photo-input" accept="image/*" class="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100" />
              <button type="button" onclick="uploadAwardeePhoto()" class="px-4 py-2 bg-blue-500 text-white text-sm rounded hover:bg-blue-600 transition">
                写真をアップロード
              </button>
            `}
          </div>
        </section>

        <!-- タイトル帯テキストセクション -->
        <section class="glass-card p-6">
          <h3 class="text-base font-bold text-slate-900 mb-2">📝 ランキング表上部タイトル帯テキスト</h3>
          <p class="text-xs text-slate-500 mb-4">写真の上に表示されるテキスト（例：「2026年度 開発インセンティブ ランキング」）</p>

          <div class="space-y-3">
            <textarea id="title-input" placeholder="タイトル帯テキストを入力（改行対応）" rows="3"
              class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400 font-sans resize-none">${awardeeInfo.title ? awardeeInfo.title.text : ''}</textarea>

            ${awardeeInfo.title ? `
              <button type="button" onclick="deleteAwardeeTitle()" class="px-3 py-2 bg-red-500 text-white text-sm rounded hover:bg-red-600 transition">
                タイトルを削除
              </button>
            ` : ''}
          </div>
        </section>

        <!-- 受賞者コメント管理セクション -->
        <section class="glass-card p-6">
          <h3 class="text-base font-bold text-slate-900 mb-2">💬 表彰台の受賞者コメント</h3>
          <p class="text-xs text-slate-500 mb-4">表彰台に表示される受賞者のコメント。社員番号ごとに登録できます。</p>

          <div class="overflow-x-auto">
            <table class="w-full text-sm border-collapse">
              <thead>
                <tr class="bg-slate-100">
                  <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700">社員番号</th>
                  <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700">社員名</th>
                  <th class="border border-slate-300 px-3 py-2 text-left font-semibold text-slate-700">コメント</th>
                  <th class="border border-slate-300 px-3 py-2 text-center font-semibold text-slate-700 w-20">操作</th>
                </tr>
              </thead>
              <tbody id="comments-tbody" class="divide-y divide-slate-200">
    `;

    // 既存コメント表示
    if (awardeeInfo.comments && awardeeInfo.comments.length > 0) {
      for (const comment of awardeeInfo.comments) {
        const empId = comment.employeeId;
        // empNameMap から社員名を取得（事前に読み込み済み）
        const empName = empNameMap.get(empId) || '不明';

        html += `
          <tr>
            <td class="border border-slate-200 px-3 py-2">${escapeHtml(empId)}</td>
            <td class="border border-slate-200 px-3 py-2">${escapeHtml(empName)}</td>
            <td class="border border-slate-200 px-3 py-2 p-0">
              <textarea id="comment-text-${empId}" class="w-full border-0 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400 resize-none" rows="2" onchange="updateAwardeeComment('${empId}')">${escapeHtml(comment.comment)}</textarea>
            </td>
            <td class="border border-slate-200 px-3 py-2 text-center whitespace-nowrap">
              <button type="button" onclick="deleteAwardeeComment('${empId}')" class="px-2 py-1 bg-red-500 text-white text-xs rounded hover:bg-red-600 transition">
                削除
              </button>
            </td>
          </tr>
        `;
      }
    }

    html += `
              </tbody>
            </table>
          </div>

          <div class="mt-4 p-4 border-t border-slate-200">
            <p class="text-xs font-semibold text-slate-600 mb-3">新しいコメントを追加</p>
            <div class="grid grid-cols-1 gap-3">
              <input type="text" id="new-comment-emp-id" placeholder="社員番号（D999/99999999形式）"
                class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" />
              <textarea id="new-comment-text" placeholder="コメント本文（改行対応）"
                class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400 resize-none" rows="3"></textarea>
              <button type="button" onclick="addAwardeeComment()" class="px-4 py-2 bg-emerald-500 text-white text-sm font-semibold rounded hover:bg-emerald-600 transition">
                追加
              </button>
            </div>
          </div>
        </section>

        <!-- 保存ボタン -->
        <div class="flex gap-3">
          <button type="button" onclick="saveAwardeeInfo()" class="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition">
            💾 変更を保存
          </button>
        </div>
      </div>
    `;

    container.innerHTML = html;
  } catch (err) {
    console.error('受賞者情報パネル描画エラー:', err);
    container.innerHTML = `<div class="text-red-600 text-sm">❌ 読み込みエラー: ${err.message}</div>`;
  }
}

/**
 * 受賞者情報をサーバーに保存する
 */
async function saveAwardeeInfo() {
  try {
    // 写真は既にアップロード済み
    // タイトル取得
    const titleInput = document.getElementById('title-input');
    const title = titleInput ? titleInput.value.trim() : null;

    // コメント取得
    const tbody = document.getElementById('comments-tbody');
    const commentRows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
    const comments = commentRows.map(row => {
      const cells = row.querySelectorAll('td');
      // cells[2] は textarea を含むセル
      const textarea = cells[2]?.querySelector('textarea');
      return {
        employeeId: cells[0]?.textContent?.trim() || '',
        comment: textarea?.value?.trim() || '',
      };
    }).filter(c => c.employeeId && c.comment);

    const res = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      body: JSON.stringify({ title, comments }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('❌ 保存に失敗しました');
      return;
    }

    alert('✅ 受賞者情報を保存しました。');
    await renderAwardeeInfoPanel();
  } catch (err) {
    console.error('保存エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * 写真をアップロード
 */
async function uploadAwardeePhoto() {
  const fileInput = document.getElementById('photo-input');
  if (!fileInput || !fileInput.files[0]) {
    alert('📸 ファイルを選択してください');
    return;
  }

  const file = fileInput.files[0];
  if (!file.type.startsWith('image/')) {
    alert('❌ 画像ファイルを選択してください');
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    alert('❌ ファイルサイズが大きすぎます（5MB以下）');
    return;
  }

  try {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      // Data URL から Base64 部分のみを抽出（data:image/...;base64, を削除）
      const base64 = dataUrl.split(',')[1];

      const res = await adminFetch('/api/admin/awardee-info', {
        method: 'POST',
        body: JSON.stringify({ photo: base64 }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        alert('❌ アップロードに失敗しました');
        return;
      }

      alert('✅ 写真をアップロードしました。');
      await renderAwardeeInfoPanel();
    };
    reader.readAsDataURL(file);
  } catch (err) {
    console.error('アップロードエラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * 写真を削除
 */
async function deleteAwardeePhoto() {
  if (!confirm('📸 背景写真を削除してもよろしいですか？')) return;

  try {
    const res = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      body: JSON.stringify({ photo: null }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('❌ 削除に失敗しました');
      return;
    }

    alert('✅ 写真を削除しました。');
    await renderAwardeeInfoPanel();
  } catch (err) {
    console.error('削除エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * タイトルを削除
 */
async function deleteAwardeeTitle() {
  if (!confirm('📝 タイトル帯テキストを削除してもよろしいですか？')) return;

  try {
    const res = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      body: JSON.stringify({ title: null }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('❌ 削除に失敗しました');
      return;
    }

    alert('✅ タイトルを削除しました。');
    await renderAwardeeInfoPanel();
  } catch (err) {
    console.error('削除エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * コメントを追加
 */
async function addAwardeeComment() {
  const empIdInput = document.getElementById('new-comment-emp-id');
  const commentInput = document.getElementById('new-comment-text');

  const empId = empIdInput?.value?.trim() || '';
  const comment = commentInput?.value?.trim() || '';

  if (!empId || !comment) {
    alert('⚠️  社員番号とコメントを入力してください');
    return;
  }

  try {
    // 既存コメント取得
    const res = await adminFetch('/api/admin/awardee-info');
    if (!res.ok) throw new Error('既存データ取得失敗');

    const data = await res.json();
    const awardeeInfo = data.data || { photo: null, title: null, comments: [] };
    if (!awardeeInfo.comments) {
      awardeeInfo.comments = [];
    }

    // 重複チェック
    const existing = awardeeInfo.comments.find(c => c.employeeId === empId);
    if (existing) {
      alert('⚠️  この社員番号はすでに登録されています');
      return;
    }

    // 新コメント追加
    awardeeInfo.comments.push({ employeeId: empId, comment });

    // 保存
    const saveRes = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      body: JSON.stringify({ comments: awardeeInfo.comments }),
    });

    const saveData = await saveRes.json();

    if (!saveRes.ok || !saveData.ok) {
      alert('❌ 保存に失敗しました');
      console.error('保存エラー詳細:', saveData);
      return;
    }

    alert('✅ コメントを追加しました。');
    await renderAwardeeInfoPanel();
  } catch (err) {
    console.error('追加エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * コメントを更新（テキストエリアのonchangeから呼び出し）
 */
async function updateAwardeeComment(employeeId) {
  try {
    const textarea = document.getElementById(`comment-text-${employeeId}`);
    if (!textarea) return;
    const newComment = textarea.value.trim();

    // 既存コメント取得
    const res = await adminFetch('/api/admin/awardee-info');
    if (!res.ok) throw new Error('既存データ取得失敗');

    const result = await res.json();
    const awardeeInfo = result.data || { photo: null, title: null, comments: [] };
    if (!awardeeInfo.comments) {
      awardeeInfo.comments = [];
    }

    // 該当するコメントを更新
    const commentIndex = awardeeInfo.comments.findIndex(c => c.employeeId === employeeId);
    if (commentIndex >= 0) {
      awardeeInfo.comments[commentIndex].comment = newComment;
      awardeeInfo.comments[commentIndex].uploadedAt = getNowJstIso();
    }

    // 保存
    const saveRes = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments: awardeeInfo.comments })
    });

    if (!saveRes.ok) {
      throw new Error(`保存失敗: ${saveRes.status}`);
    }

    // 保存成功時は画面を更新しない（ユーザーの編集を継続できるように）
  } catch (err) {
    console.error('更新エラー:', err);
    alert('❌ コメント更新に失敗しました: ' + err.message);
    // エラー時のみ renderAwardeeInfoPanel() で画面をリロード
    await renderAwardeeInfoPanel();
  }
}

/**
 * コメントを削除
 */
async function deleteAwardeeComment(employeeId) {
  if (!confirm(`💬 社員番号 ${employeeId} のコメントを削除してもよろしいですか？`)) return;

  try {
    // 既存コメント取得
    const res = await adminFetch('/api/admin/awardee-info');
    if (!res.ok) throw new Error('既存データ取得失敗');

    const data = await res.json();
    const awardeeInfo = data.data || { photo: null, title: null, comments: [] };
    if (!awardeeInfo.comments) {
      awardeeInfo.comments = [];
    }

    // コメント削除
    awardeeInfo.comments = awardeeInfo.comments.filter(c => c.employeeId !== employeeId);

    // 保存
    const saveRes = await adminFetch('/api/admin/awardee-info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments: awardeeInfo.comments })
    });

    if (!saveRes.ok) {
      alert('❌ 削除に失敗しました');
      return;
    }

    // テーブルから該当行を削除
    const rows = document.querySelectorAll(`tr`);
    for (const row of rows) {
      const cell = row.querySelector('td');
      if (cell && cell.textContent === employeeId) {
        row.remove();
        break;
      }
    }
  } catch (err) {
    console.error('削除エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

// 【統一実装】publishAwardeeInfo() は削除
// すべてのタブから initPublishButton() で統一的に処理

/**
 * 工番情報を検索する（v4.3.0）
 */
async function searchWorkNo() {
  const workNo = document.getElementById('search-work-no').value.trim();
  const workName = document.getElementById('search-work-name').value.trim();
  const deptCd = document.getElementById('search-work-dept-cd').value.trim();
  const noPeriod = document.getElementById('search-work-no-period').checked;
  const includeAll = document.getElementById('search-work-all').checked;

  try {
    const params = new URLSearchParams({
      workNo,
      workName,
      deptCd,
      noPeriod: String(noPeriod),
      includeAll: String(includeAll),
    });

    const res = await adminFetch(`/api/admin/works-list?${params}`);
    const data = await res.json();

    if (!res.ok || !data.ok) {
      alert('❌ 工番検索に失敗しました: ' + (data.error || '不明なエラー'));
      setSearchCount('search-count-work', null);
      return;
    }

    // ソート用カラムの追加（ソートが正確に動作するようにデータを正規化）【v5.2.6】
    const normalizedResults = (data.data || []).map((row) => {
      // 工番とコード類は既にテキスト列としてソートされるため、追加加工不要
      // ただし、数値列の正規化が必要な場合はここで実施可能
      return row;
    });

    // ソート処理（v5.2.0）
    const sortedResults = sortTableData(normalizedResults, 'work');
    renderWorkSearchResults(sortedResults);
  } catch (err) {
    console.error('工番検索エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
    setSearchCount('search-count-work', null);
  }
}

/**
 * 工番検索結果を描画
 */
function renderWorkSearchResults(results) {
  const container = document.getElementById('search-work-results-container');
  const tbody = document.getElementById('search-work-results-body');

  setSearchCount('search-count-work', results ? results.length : 0);

  if (!results || results.length === 0) {
    container.classList.add('hidden');
    return;
  }

  tbody.innerHTML = results.map(row => `
    <tr class="hover:bg-slate-50 transition">
      <td class="min-w-[100px] px-2 py-2 text-center text-sm text-slate-900 font-medium">${escapeHtml(row.工番)}</td>
      <td class="min-w-[160px] px-2 py-2 text-sm text-slate-900">${escapeHtml(row.工番名)}</td>
      <td class="w-16 px-2 py-2 text-center text-sm text-slate-700">${escapeHtml(String(row.工番収支区分))}</td>
      <td class="min-w-[140px] px-2 py-2 text-sm text-slate-700">${escapeHtml(row.工番収支区分名)}</td>
      <td class="w-20 px-2 py-2 text-center text-sm text-slate-700">${row['10扱い'] ? escapeHtml(String(row['10扱い'])) : '—'}</td>
      <td class="min-w-[140px] px-2 py-2 text-sm text-slate-700">${row['10扱い区分名'] ? escapeHtml(row['10扱い区分名']) : '—'}</td>
      <td class="w-20 px-3 py-2 text-right text-sm text-slate-900">${fmtInt(row.売上)}</td>
      <td class="w-20 px-3 py-2 text-right text-sm text-slate-900">${fmtInt(row.社内投資)}</td>
      <td class="w-20 px-3 py-2 text-right text-sm text-slate-900">${row.社員数}</td>
      <td class="w-28 px-3 py-2 text-center text-sm">
        <button type="button" class="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-bold text-slate-800 bg-slate-200 hover:bg-slate-300 transition" onclick="openWorkEditModal('${escapeHtml(row.工番)}')">
          ✏️ 編集
        </button>
      </td>
    </tr>
  `).join('');

  container.classList.remove('hidden');
}

/**
 * 工番詳細編集モーダルを開く
 */
async function openWorkEditModal(workNo) {
  try {
    const res = await adminFetch(`/api/admin/work-detail/${encodeURIComponent(workNo)}`);
    const data = await res.json();

    if (!res.ok || !data.ok) {
      alert('❌ 工番情報の取得に失敗しました: ' + (data.error || '不明なエラー'));
      return;
    }

    const { workInfo, records, unmanagedEmpWithDept } = data.data;

    // 【新規】未登録社員の警告を表示
    const workEditModal = document.getElementById('work-edit-modal');
    if (workEditModal) {
      const contentDiv = workEditModal.querySelector('.px-6.py-4.space-y-2');
      if (contentDiv) {
        // 既存の警告メッセージを削除
        const existingWarning = contentDiv.querySelector('.bg-yellow-50');
        if (existingWarning) {
          existingWarning.remove();
        }

        // 新しい警告メッセージを作成・表示
        if (unmanagedEmpWithDept && unmanagedEmpWithDept.length > 0) {
          const unmanagedList = unmanagedEmpWithDept
            .map(e => `${escapeHtml(e.empId)}(${escapeHtml(e.deptCd)})`)
            .join(', ');

          const warningDiv = document.createElement('div');
          warningDiv.className = 'bg-yellow-50 border border-yellow-200 rounded px-3 py-2 mb-3 text-sm';
          warningDiv.innerHTML = `
            <div class="text-yellow-800">
              <strong>⚠️ 未登録社員:</strong> ${unmanagedList}
            </div>
          `;

          contentDiv.insertBefore(warningDiv, contentDiv.firstChild);
        }
      }
    }

    // モーダルにデータを设定
    document.getElementById('work-modal-no').textContent = escapeHtml(workInfo.工番);
    document.getElementById('work-modal-name').textContent = escapeHtml(workInfo.工番名);
    document.getElementById('work-modal-type').textContent = escapeHtml(String(workInfo.工番収支区分));
    document.getElementById('work-modal-type-name').textContent = escapeHtml(workInfo.工番収支区分名);
    document.getElementById('work-modal-10handling').textContent = workInfo['10扱い'] ? escapeHtml(String(workInfo['10扱い'])) : '—';
    document.getElementById('work-modal-10handling-name').textContent = workInfo['10扱い区分名'] ? escapeHtml(workInfo['10扱い区分名']) : '—';
    const revenue = parseFloat(String(workInfo['売上(進行基準収益含む)'] || '').replace(/,/g, '')) || 0;
    document.getElementById('work-modal-revenue').textContent = fmtInt(revenue);
    const investment = workInfo.社内投資 || 0;
    document.getElementById('work-modal-investment').textContent = fmtInt(investment);

    const empIds = new Set(records.map(r => String(r.社員番号 || '').trim()).filter(Boolean));
    document.getElementById('work-modal-emp-count').textContent = String(empIds.size);

    // 社員明細を表示
    const tbody = document.getElementById('work-modal-emp-body');
    // 【v5.3.0改善】部署CD検索条件を参照して、社員明細をソート
    const selectedDeptCd = document.getElementById('search-work-dept-cd')?.value.trim() || '';
    const sortedRecords = [...records].sort((a, b) => {
      // 部署CDで優先度判定
      if (selectedDeptCd) {
        const deptA = String(a.部署CD || '').toLowerCase();
        const deptB = String(b.部署CD || '').toLowerCase();
        const targetDept = selectedDeptCd.toLowerCase();
        const aDeptMatch = deptA.includes(targetDept);
        const bDeptMatch = deptB.includes(targetDept);
        if (aDeptMatch && !bDeptMatch) return -1;  // 指定部署優先
        if (!aDeptMatch && bDeptMatch) return 1;
      }
      // 同一部署内または指定部署がない場合は社員番号昇順
      const idA = String(a.社員番号).trim();
      const idB = String(b.社員番号).trim();
      return idA.localeCompare(idB);
    });

    tbody.innerHTML = sortedRecords.map((row, idx) => {
      const empId = String(row.社員番号 || '').trim();
      const emp = allEmployeesData.find(e => String(e.社員番号 || '').trim() === empId);
      const empName = emp?.社員名 || escapeHtml(row.社員名 || '？');
      // 【v5.0.7修復】部署CDはAPI から返された値（employee_master.json から取得済み）を優先使用
      const deptCd = row.部署CD || row.部署コード || emp?.部署CD || '—';

      // 【v5.0.0修復】工番明細は details のみから取得（isIncludedInScoring フラグで区別）
      const detail = emp?.details?.find(d => String(d.工番 || '').trim() === String(workNo).trim());

      // 【v5.0.7修復】時間は API から返された row.時間 を使用（API側で統一処理済み）
      const hours = row.時間 || 0;

      // 【v5.0.13修復】projectStatus を最初に定義（対工期と対象フラグで共有）
      const projectStatus = emp?.projectStatuses?.find(p => String(p.workNo || '').trim() === String(workNo).trim());

      // 【v5.0.13修復最終版】対工期をAPI返却値（row.対工期）から直接取得
      const rawTaiKoki = row?.対工期;
      const taiKokiText = '';  // 入力欄の値（修復下記参照）

      // 【v5.0.14修復】品質ptの取得：detail から優先、なければ API 返却値（row.品質pt）をフォールバック
      const rawQualityPt = detail?.品質pt ?? row?.品質pt;
      const qualityPtText = (rawQualityPt !== null && rawQualityPt !== undefined && !isNaN(Number(rawQualityPt)))
        ? fmtPt(rawQualityPt)
        : '—';

      // 対象外フラグ判定（優先順: projectStatus.isTarget > detail.対象FLG > row.対象FLG > true）
      let isTarget = true;
      if (projectStatus && projectStatus.isTarget !== undefined) {
        isTarget = projectStatus.isTarget;
      } else if (detail && detail.対象FLG !== undefined) {
        isTarget = detail.対象FLG !== 0;
      } else if (row && row.対象FLG !== undefined) {
        isTarget = String(row.対象FLG).trim() === '1';
      }

      // オーバーライド理由の取得
      const reasonText = projectStatus?.reason || detail?.対象外理由 || row?.対象外理由 || '';

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="px-2 py-2 text-center font-medium text-slate-900">${escapeHtml(empId)}</td>
          <td class="px-2 py-2 text-slate-900">${escapeHtml(empName)}</td>
          <td class="px-2 py-2 text-center text-slate-700">${escapeHtml(deptCd)}</td>
          <td class="px-2 py-2 text-right text-slate-900">${fmt2(hours)}</td>
          <td class="px-2 py-2 text-center">
            <input type="checkbox" class="work-modal-target-check w-4 h-4 text-green-600 cursor-pointer"
              data-emp-id="${escapeHtml(empId)}" data-work-no="${escapeHtml(workNo)}" ${isTarget ? 'checked' : ''} />
          </td>
          <td class="px-2 py-2 text-slate-700">
            <input type="text" class="work-modal-reason-input w-full px-2 py-1 border border-slate-300 rounded text-xs"
              data-emp-id="${escapeHtml(empId)}" data-work-no="${escapeHtml(workNo)}"
              placeholder="理由" value="${escapeHtml(reasonText)}" ${isTarget ? 'disabled' : ''} />
          </td>
          <td class="px-2 py-2 text-center">
            <input type="text" inputmode="numeric" class="work-modal-progress-input w-16 px-2 py-1 border border-slate-300 rounded text-xs text-right"
              data-emp-id="${escapeHtml(empId)}" data-work-no="${escapeHtml(workNo)}"
              placeholder="—" value="${(rawTaiKoki !== null && rawTaiKoki !== undefined && !isNaN(Number(rawTaiKoki))) ? Number(rawTaiKoki).toFixed(2) : ''}" />
          </td>
          <td class="px-2 py-2 text-right text-slate-900 font-semibold">${qualityPtText}</td>
        </tr>
      `;
    }).join('');

    // 【v6.0.1修復】チェックボックスの change イベントリスナーを設定
    // チェック状態変更時に理由フィールドの disabled 状態を動的に更新
    document.querySelectorAll('.work-modal-target-check').forEach(checkbox => {
      checkbox.addEventListener('change', function() {
        const empId = this.getAttribute('data-emp-id');
        const workNo = this.getAttribute('data-work-no');
        const reasonInput = document.querySelector(`.work-modal-reason-input[data-emp-id="${empId}"][data-work-no="${workNo}"]`);

        if (reasonInput) {
          // チェック ON（対象）→ 理由フィールド disabled
          // チェック OFF（対象外）→ 理由フィールド enabled
          reasonInput.disabled = this.checked;
          if (this.checked) {
            reasonInput.value = '';  // チェック ON の場合は理由をクリア
          }
        }
      });
    });

    // モーダルを表示
    document.getElementById('work-edit-modal').classList.remove('hidden');
  } catch (err) {
    console.error('工番編集モーダル開封エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

/**
 * 工番詳細編集モーダルを保存
 */
async function saveWorkEditModal() {
  const workNo = document.getElementById('work-modal-no').textContent;

  const checks = document.querySelectorAll('.work-modal-target-check');
  const updates = [];

  checks.forEach(check => {
    const empId = check.getAttribute('data-emp-id');
    const reasonInput = document.querySelector(`.work-modal-reason-input[data-emp-id="${empId}"]`);
    const progressInput = document.querySelector(`.work-modal-progress-input[data-emp-id="${empId}"]`);
    const isTarget = check.checked;
    const reason = reasonInput?.value.trim() || '';

    // 対工期を取得（数値に変換、空の場合は null）
    const progressStr = progressInput?.value.trim() || '';
    const progress = progressStr ? parseFloat(progressStr) : null;

    updates.push({ empId, isTarget, reason, progress });
  });

  try {
    const res = await adminFetch('/api/admin/save-work-overrides', {
      method: 'POST',
      body: JSON.stringify({ workNo, updates }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert('❌ 保存に失敗しました: ' + (data.error || '不明なエラー'));
      return;
    }

    alert('✅ 工番データを保存しました！');
    document.getElementById('work-edit-modal').classList.add('hidden');

    // 【v7.3.3新規】タブ状態・検索条件・スクロール位置を保持した部分更新
    // 現在アクティブなサブタブを取得
    const activeSubTab = document.querySelector('.admin-sub-tab-active');
    const activeTabId = activeSubTab ? activeSubTab.id : 'admin-tab-work';

    // タブ別の部分更新を実行
    if (activeTabId === 'admin-tab-work') {
      // 「対工期入力」タブの場合：工番リストを再表示
      const searchResultsContainer = document.getElementById('search-work-results-container');
      const scrollTop = searchResultsContainer ? searchResultsContainer.scrollTop : 0;

      // 工番検索結果を再表示（検索条件を保持）
      await searchWorkNo();

      if (searchResultsContainer) {
        setTimeout(() => {
          searchResultsContainer.scrollTop = scrollTop;
        }, 0);
      }
    } else if (activeTabId === 'admin-tab-inspection') {
      // 「明細検証一覧」タブの場合：検証リストを再表示
      const inspectionResultsContainer = document.getElementById('search-inspection-results-container');
      const scrollTop = inspectionResultsContainer ? inspectionResultsContainer.scrollTop : 0;

      // 検証リストを再取得・表示（検索条件を保持したまま）
      await searchInspectionDetails();

      if (inspectionResultsContainer) {
        setTimeout(() => {
          inspectionResultsContainer.scrollTop = scrollTop;
        }, 0);
      }
    } else {
      // その他のタブ（社員情報更新等）の場合：ランキング一覧を再読み込み
      await init();
    }
  } catch (err) {
    console.error('工番保存エラー:', err);
    alert('❌ エラーが発生しました: ' + err.message);
  }
}

// 工番検索ボタンのイベント
const searchWorkBtn = document.getElementById('search-work-btn');
if (searchWorkBtn) {
  searchWorkBtn.addEventListener('click', searchWorkNo);
}

// 工番モーダルのイベント
const workModalCloseBtn = document.getElementById('work-modal-close-btn');
const workModalCancelBtn = document.getElementById('work-modal-cancel-btn');
const workModalSaveBtn = document.getElementById('work-modal-save-btn');
const workEditModal = document.getElementById('work-edit-modal');

if (workModalCloseBtn) {
  workModalCloseBtn.addEventListener('click', () => {
    workEditModal?.classList.add('hidden');
  });
}

if (workModalCancelBtn) {
  workModalCancelBtn.addEventListener('click', () => {
    workEditModal?.classList.add('hidden');
  });
}

if (workModalSaveBtn) {
  workModalSaveBtn.addEventListener('click', async () => {
    await saveWorkEditModal();
  });
}

// ===== 【v5.2.0】テーブルソート機能 =====

/**
 * 数値を比較（"—" や null は無限大として扱う）
 */
function compareNumeric(a, b) {
  const aNum = (a === '—' || a === null || isNaN(a)) ? -Infinity : Number(a);
  const bNum = (b === '—' || b === null || isNaN(b)) ? -Infinity : Number(b);
  return aNum - bNum;
}

/**
 * テーブルのヘッダー列をクリック時にソート実行
 */
function handleTableHeaderSort(event) {
  if (!event.target.matches('[data-sort-table]')) return;

  const sortTable = event.target.dataset.sortTable;  // "employee" / "work" / "inspection"
  const sortKey = event.target.dataset.sortKey;      // ソート対象のキー名

  if (!sortTable || !sortKey) return;

  // ソート状態を切り替え（同じ列クリック＝逆順、別の列クリック＝昇順）
  if (tableSort[sortTable].key === sortKey) {
    tableSort[sortTable].ascending = !tableSort[sortTable].ascending;
  } else {
    tableSort[sortTable].key = sortKey;
    tableSort[sortTable].ascending = true;
  }

  // テーブルごとに再描画処理を呼び出し
  if (sortTable === 'employee') {
    performSearch(); // 検索条件を保持しながら再描画
  } else if (sortTable === 'work') {
    searchWorkNo();
  } else if (sortTable === 'inspection') {
    searchInspectionDetails();
  }
}

/**
 * ソート対象キーの実値を抽出（数値・テキスト・複合を統一的に扱う）
 * 【v5.2.5修復】テキスト・コード列からの数値誤抽出を完全防止
 */
function extractSortValue(row, key) {
  const value = row[key];
  if (value === null || value === undefined) return '—';

  // 【v5.2.5】数値列かどうかを厳格に判定
  // テキスト・コード列（工番, 部署CD, 社員名等）は数値抽出を行わない
  // 【v5.2.6修復】工番収支区分を追加（数値判定されないように）
  const textCodeColumns = ['部署CD', '対象区分', '工番', '工番名', '社員番号', '社員名', '部署名', '区分名', '工番収支区分', '工番収支区分名'];
  const isTextCodeColumn = textCodeColumns.includes(key);

  // テキスト・コード列の場合は文字列のまま返す（数値抽出を一切行わない）
  if (isTextCodeColumn || typeof value !== 'string') {
    return String(value);
  }

  // 数値列のみ、数値フォーマットのテキストを抽出（例：「1,234.56円」から 1234.56 を取出）
  const isNumericColumn = ['pt', '金額', '時間', '金', '%', 'ポイント', '合計', '売上', '投資', '社員数'].some(term => key.includes(term));

  if (isNumericColumn && typeof value === 'string') {
    const match = value.match(/[\d,.-]+/);
    if (match) {
      return match[0].replace(/,/g, '');
    }
  }

  return String(value);
}

/**
 * データ配列をソート（テーブル種別・ソート列・昇降順を指定）
 */
function sortTableData(data, tableType) {
  const sortState = tableSort[tableType];
  if (!sortState || !sortState.key) return data;  // ソート指定なし

  const { key, ascending } = sortState;
  const sorted = [...data].sort((a, b) => {
    const aVal = extractSortValue(a, key);
    const bVal = extractSortValue(b, key);

    // 数値列かどうかを判定（キーに数値関連の単語が含まれる場合は数値比較）
    // 【v5.2.4修復】「部署CD」「対象区分」は例外として、テキスト比較を強制
    // 理由：英字+数字混合のため数値抽出で「10」のみ抽出されると「HC10」「KB10」が同じ値になる
    // 【v5.2.7修復】「売上」「投資」「進行」「社内」を追加（進行基準・社内投資の数値ソート対応）
    // 【v5.2.8修復】「収益」を追加（明細検証一覧の収益規模の数値ソート対応）
    // 【v5.2.9修復】「区分名」「工番収支区分名」を除外（「区分」キーワードで誤判定されるテキスト列を保護）
    // 【v7.3.2修復】「加点」「加減点」を追加（上長加点・上長加減点の数値ソート対応）
    const isNumericKey = !['部署CD', '対象区分', '区分名', '工番収支区分名'].includes(key) && ['pt', '金額', '時間', '金', '数', '区分', '合計', '対工期', '%', 'ポイント', '売上', '投資', '進行', '社内', '収益', '加点', '加減点'].some(
      term => key.includes(term)
    );

    let comparison = 0;
    if (isNumericKey) {
      comparison = compareNumeric(aVal, bVal);
    } else {
      // テキスト比較（日本語対応）
      comparison = String(aVal).localeCompare(String(bVal), 'ja');
    }

    return ascending ? comparison : -comparison;
  });

  // 【v6.0.0】ソート情報を sessionStorage に保存（リロード後に復元）
  if (tableType === 'employee') {
    sessionStorage.setItem('sortColumn', key);
    sessionStorage.setItem('sortDirection', ascending ? 'asc' : 'desc');
  }

  return sorted;
}

/**
 * テーブルヘッダーにソートリスナーを設定
 */
function attachTableSortListeners() {
  document.querySelectorAll('[data-sort-table]').forEach(th => {
    th.removeEventListener('click', handleTableHeaderSort);
    th.addEventListener('click', handleTableHeaderSort);
  });
}

/**
 * 初期化時にリスナーを設定
 */
document.addEventListener('DOMContentLoaded', () => {
  attachTableSortListeners();
});
