'use strict';

/**
 * 開発インセンティブ ランキング画面 フロント
 * /api/ranking を取得し、表彰台（トップ3）＋全ランキング表を描画する。
 * 各指標（品質/生産性/収益力/合計）にマウスオーバーで、マスタ基準を交えた
 * 算出理由のツールチップを表示する。
 */

// メダルごとの見た目設定（1〜3位）
const MEDALS = {
  1: { grad: 'bg-grad-gold', label: '1st', glow: 'animate-pulse-glow' },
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

// ===== 整形ヘルパー =====
const fmt2 = (n) => Number(n).toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPt = (n) => (n == null ? '—' : Number(n).toLocaleString('ja-JP', { maximumFractionDigits: 2 }));
const fmtPct = (n) => (n == null ? '—' : `${Number(n).toFixed(2)}%`);
const fmtYen = (n) => (n == null ? '—' : `${Number(n).toLocaleString('ja-JP')}円`);
const fmtHours = (n) => (n == null ? '—' : `${Number(n).toLocaleString('ja-JP', { maximumFractionDigits: 2 })}時間`);

document.addEventListener('DOMContentLoaded', init);

// 現在の対象者総数（タイトル下メタの再描画に使う）
let currentTotal = 0;

async function init() {
  initTooltip();
  initSidebar();
  initAdmin();
  initConfigForm();
  renderRules(); // ルール画面は静的内容なので一度だけ描画
  try {
    const res = await fetch('/api/ranking');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    render(data);
  } catch (err) {
    document.getElementById('meta').textContent = 'データの取得に失敗しました: ' + err.message;
  }

  // ウィンドウリサイズ時にテーブルに合わせてサマリー幅を再調整
  window.addEventListener('resize', () => {
    requestAnimationFrame(alignSummaryToTableColumns);
  });
}

/** 保存済みの表示設定（タイトル・集計期間）を画面最上部に反映する。 */
function applyDisplayConfig(cfg) {
  cfg = cfg || {};
  if (cfg.title) document.getElementById('page-title').textContent = cfg.title;
  const meta = document.getElementById('meta');
  const period = cfg.periodLabel ? `集計期間：${cfg.periodLabel}` : '';
  meta.textContent = [period, `対象 ${currentTotal} 名`].filter(Boolean).join('　|　');
}

function render(data) {
  const ranking = data.ranking || [];
  // 一覧表示される有効な対象者の総数（対象外者は除外済み・FLG0表示者も算入）
  currentTotal = data.totalEmployees ?? ranking.length;

  // タイトル・集計期間（管理画面から保存された設定を動的に表示）
  applyDisplayConfig(data.config || {});

  renderPodium(ranking.slice(0, 3));
  renderTable(ranking);
  renderRankingSummary(ranking, data.excludedEmployeesCount || 0);
  renderDepartments(data.departments || [], currentTotal);
  renderCriteria((data.masters || {}).quality || [], (data.masters || {}).scale || []);
}

// ===== サイドメニュー / ビュー切替 =====
function initSidebar() {
  const aside = document.getElementById('side-index');
  document.querySelectorAll('.index-tab').forEach((btn) => {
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

  const maxValue = Math.max(...data.map(d => d.value));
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

/** グラフのバーにツールチップ機能を追加する。 */
/**
 * グラフのツールチップ機能を付与する。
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
    // 1位は一回り大きく・中央で主役に（拡大は下端基準で、底辺を揃える）
    card.className =
      `glass-card relative origin-bottom overflow-hidden text-center animate-fade-in-up ${m.glow} ` +
      (isFirst
        ? 'z-10 p-8 shadow-2xl shadow-gold/40 ring-2 ring-gold/60 sm:scale-110'
        : 'p-6 opacity-95');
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
      <div class="mt-4 grid grid-cols-3 gap-2 text-xs">
        ${miniStat('品質', row.品質)}
        ${miniStat('生産性', row.生産性)}
        ${miniStat('収益力', row.収益力)}
      </div>`;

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
      <span>インセンティブ対象：<span class="font-semibold text-slate-900">${incentiveTotal}</span>名</span>
      <span>対象外：<span class="font-semibold text-slate-900">${excludedCount}</span>名</span>
      <span class="font-bold text-slate-900">合計：<span class="font-bold text-slate-900">${overallTotal}</span>名</span>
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
    tr.innerHTML = `
      <td class="px-4 py-3">${rankBadge(row.順位)}</td>
      <td class="px-4 py-3">
        <div class="font-medium ${row.不備 ? 'text-slate-500' : 'text-slate-800'}">${escapeHtml(row.部署名)}</div>
        <div class="text-xs text-slate-400">${escapeHtml(row.部署CD)}</div>
      </td>
      <td class="px-4 py-3 font-mono text-slate-600">${escapeHtml(row.社員番号)}</td>
      <td class="js-name-tip cursor-help px-4 py-3 font-medium ${nameCls}">${escapeHtml(row.社員名)}</td>
      <td class="px-4 py-3">${awardBadge(row)}</td>
      <td class="px-4 py-3 text-slate-600">${escapeHtml(row.スキルポジション)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="品質">${fmt2(row.品質)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="生産性">${fmt2(row.生産性)}</td>
      <td class="cursor-help px-4 py-3 text-right tabular-nums text-slate-700 hover:text-slate-900" data-tip="収益力">${fmt2(row.収益力)}</td>
      <td class="px-4 py-3 text-right tabular-nums text-slate-500">${fmt2(row.上長加点)}</td>
      <td class="cursor-help px-4 py-3 text-right text-base font-bold tabular-nums ${totalCls}" data-tip="合計">${fmt2(row.合計)}</td>`;

    // 不備社員は全指標のホバーで「不備理由」を表示。それ以外は指標ごとの内訳を表示。
    if (row.不備) {
      const reasonTip = tipDeficiency(row);
      tr.querySelectorAll('[data-tip]').forEach((el) => attachTip(el, reasonTip, row));
    } else {
      const tips = buildTips(row);
      tr.querySelectorAll('[data-tip]').forEach((el) => attachTip(el, tips[el.dataset.tip], row));
    }
    // 社員名ホバーはAIコメントを表示（不備・非不備を問わず。AIコメントが無ければ非表示）。
    attachTip(tr.querySelector('.js-name-tip'), tipAI(row), row);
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

function bulletList(items) {
  if (!items.length) return '';
  return `<ul class="mt-2 space-y-1 border-t border-white/10 pt-2 text-slate-300">${items
    .map((t) => `<li class="leading-relaxed">${t}</li>`)
    .join('')}</ul>`;
}

/**
 * 工番リストのセクション（薄い境界線で区切った見出し＋スクロール可能な箇条書き）。
 * 件数が多くてもツールチップが画面を突き抜けないよう max-h-36 + overflow-y-auto を付与。
 * ホイールでスクロールできるよう .tip-scroll を付与（attachTip の wheel ハンドラが参照）。
 */
function workSection(label, items) {
  if (!items.length) return '';
  const lis = items.map((t) => `<li class="leading-relaxed">${t}</li>`).join('');
  return `
    <p class="mt-3 border-t border-white/10 pt-2 font-bold text-slate-100">${label}</p>
    <ul class="tip-scroll mt-1.5 max-h-36 space-y-1 overflow-y-auto overscroll-contain pr-1 text-slate-300">${lis}</ul>`;
}

/**
 * 対象外案件の箇条書きセクション（無ければ空文字）。品質／不備ツールチップ共通。
 * 抽出データ(ALL).csv に載るが、抽出データ.csv で対象FLG=1 でない工番を一覧表示する。
 */
function outOfScopeBlock(row) {
  if (!Array.isArray(row.対象外案件) || !row.対象外案件.length) return '';
  const items = row.対象外案件.map(
    (w) => `・${escapeHtml(w.工番)} / ${escapeHtml(w.工番名)}`
  );
  return workSection('[対象外案件・開発作業以外]', items);
}

/**
 * 社員名ホバー時のAIコメントツールチップ（集計.csv 由来の講評文）。
 * 長文でも枠を突き抜けないよう max-h-48 + overflow-y-auto、
 * .tip-scroll でホイールをツールチップ内スクロールに閉じ込める（onTipWheel 参照）。
 * 改行は whitespace-pre-line で保持。AIコメントが空なら空文字を返し、attachTip 側で非表示。
 */
function tipAI(row) {
  const text = row.aiEvaluation;
  if (!text) return '';
  const body =
    `<div class="tip-scroll max-h-48 overflow-y-auto overscroll-contain whitespace-pre-line pr-1 leading-relaxed text-slate-200">${escapeHtml(text)}</div>`;
  return tipShell('AIコメント', 'bg-violet-400', body);
}

function tipQuality(row) {
  const lead =
    `対工期進捗率の平均は<b class="text-gold">${fmtPct(row.平均対工期)}</b>のため、` +
    `品質ポイントは<b class="text-gold">${fmtPt(row.品質)}</b>ptです。`;
  const items = row.details.map(
    (d) =>
      `・${escapeHtml(d.工番)} / ${escapeHtml(d.案件名)} / 対工期：${fmtPct(d.対工期)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items) +
    outOfScopeBlock(row);
  return tipShell('品質ポイント', 'bg-emerald-400', body);
}

function tipProductivity(row) {
  const avg = (key) => {
    const vals = row.details.map((d) => d[key]).filter((v) => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const lead =
    `「収益対応時間${fmtPt(avg('収益対応時間'))}時間÷総労働時間${fmtPt(avg('総労働時間'))}時間」 <span class="text-sky-300 font-semibold">${fmtPct(row.生産性)}</span> が生産性ポイントです。`;
  const items = row.details.map(
    (d) =>
      `・${escapeHtml(d.工番)} / ${escapeHtml(d.案件名)} / 対応時間：${fmtHours(d.算出対象時間)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items);
  return tipShell('生産性ポイント', 'bg-sky-400', body);
}

function tipRevenue(row) {
  const capped = row.収益力合計 > row.収益力;
  const totalRevenue = row.details.reduce((sum, d) => sum + (d.収益金額 || 0), 0);
  let lead =
    `対象案件の収益金額合計は<span class="text-amber-300 font-semibold">${fmtYen(totalRevenue)}</span>のため、収益力ポイントは<span class="text-amber-300 font-semibold">${fmtPt(row.収益力)}</span>pt（上限70pt）です。`;
  if (capped) {
    lead += ` 上限を超えたため <span class="text-amber-300 font-semibold">${fmtPt(row.収益力)}</span>pt に補正しています。`;
  }
  const items = row.details.map(
    (d) =>
      `・${escapeHtml(d.工番)} / ${escapeHtml(d.案件名)} / 収益金額：${fmtYen(d.収益金額)}`
  );
  const body =
    `<p class="leading-relaxed text-slate-200">${lead}</p>` +
    workSection('[対象案件]', items);
  return tipShell('収益力ポイント', 'bg-amber-400', body);
}

function tipTotal(row) {
  // サブタイトル
  const lead = `<b class="text-amber-300">${escapeHtml(row.社員名)}</b> さんの合計 <b class="text-amber-300">${fmtPt(row.合計)}pt</b> の内訳です。`;

  // ========== 品質 ==========
  const qualityText =
    `・対工期進捗率の平均は<span class="text-amber-300 font-semibold">${fmtPct(row.平均対工期)}</span>のため、品質ポイントは<span class="text-amber-300 font-semibold">${fmtPt(row.品質)}</span>ptです。`;

  // ========== 生産性 ==========
  const avg = (key) => {
    const vals = row.details.map((d) => d[key]).filter((v) => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const productivityText =
    `・「収益対応時間<span class="text-amber-300 font-semibold">${fmtPt(avg('収益対応時間'))}</span>時間÷総労働時間<span class="text-amber-300 font-semibold">${fmtPt(avg('総労働時間'))}</span>時間」 <span class="text-amber-300 font-semibold">${fmtPct(row.生産性)}</span> が生産性ポイントです。`;

  // ========== 収益力 ==========
  const totalRevenue = row.details.reduce((sum, d) => sum + (d.収益金額 || 0), 0);
  const revenueText =
    `・対象案件の収益金額合計は<span class="text-amber-300 font-semibold">${fmtYen(totalRevenue)}</span>のため、収益力ポイントは<span class="text-amber-300 font-semibold">${fmtPt(row.収益力)}</span>pt（上限70pt）です。`;

  // 根拠説明エリア（3つの弾丸リスト）
  const rationale = `
    <div class="mt-3 space-y-2 border-t border-slate-700 pt-3">
      <p class="text-xs leading-relaxed text-slate-200">${qualityText}</p>
      <p class="text-xs leading-relaxed text-slate-200">${productivityText}</p>
      <p class="text-xs leading-relaxed text-slate-200">${revenueText}</p>
    </div>`;

  // ========== 案件明細リストの統合表示 ==========
  // [対象案件]セクション
  const targetItems = row.details.map(
    (d) =>
      `・${escapeHtml(d.工番)} / ${escapeHtml(d.案件名)} / 対工期：${fmtPct(d.対工期)} / 対応時間：${fmtHours(d.算出対象時間)} / 収益金額：${fmtYen(d.収益金額 || 0)}`
  );

  // [対象外案件・開発作業以外]セクション
  const outOfScopeItems = Array.isArray(row.対象外案件) && row.対象外案件.length
    ? row.対象外案件.map(
        (w) => `・${escapeHtml(w.工番)} / ${escapeHtml(w.工番名)}`
      )
    : [];

  // 案件明細セクションの組み立て
  const targetSection = targetItems.length
    ? `<p class="mt-3 border-t border-slate-700 pt-2 text-xs font-bold text-slate-100">[対象案件]</p>
       <ul class="tip-scroll mt-1.5 max-h-36 space-y-1 overflow-y-auto overscroll-contain pr-1 text-xs text-slate-300">
         ${targetItems.map((t) => `<li class="leading-relaxed">${t}</li>`).join('')}
       </ul>`
    : '';

  const outOfScopeSection = outOfScopeItems.length
    ? `<p class="mt-3 border-t border-slate-700 pt-2 text-xs font-bold text-slate-100">[対象外案件・開発作業以外]</p>
       <ul class="tip-scroll mt-1.5 max-h-36 space-y-1 overflow-y-auto overscroll-contain pr-1 text-xs text-slate-300">
         ${outOfScopeItems.map((t) => `<li class="leading-relaxed">${t}</li>`).join('')}
       </ul>`
    : '';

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
  // 対象外案件のリスト表示（対象外理由を含む）
  let outOfScopeItemsHtml = '';
  if (Array.isArray(row.対象外案件) && row.対象外案件.length > 0) {
    const items = row.対象外案件.map((w) => {
      const reasonText = w.対象外理由 && String(w.対象外理由).trim()
        ? escapeHtml(w.対象外理由)
        : '対象外の工番作業';
      return `・${escapeHtml(w.工番)} / ${escapeHtml(w.工番名)} / 対象外理由：${reasonText}`;
    });
    outOfScopeItemsHtml = workSection('[対象外案件・開発作業以外]', items);
  }

  const body =
    `<p class="leading-relaxed text-slate-200"><b class="text-amber-300">${escapeHtml(row.社員名)}</b> さんはインセンティブ対象外です。</p>` +
    outOfScopeItemsHtml;
  return tipShell('インセンティブ対象外', 'bg-amber-400', body);
}

// ===== インセンティブルールについて（ドキュメントビューワー） =====

/** 見出し付きセクションカード。 */
function ruleSection(no, title, innerHtml) {
  return `
    <section class="glass-card mb-5 overflow-hidden animate-fade-in-up">
      <div class="flex items-center gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-grad-gold text-sm font-extrabold text-ink-900 shadow-glow">${no}</span>
        <h2 class="text-base font-bold text-slate-900 sm:text-lg">${title}</h2>
      </div>
      <div class="space-y-3 px-5 py-4 text-sm leading-relaxed text-slate-700">${innerHtml}</div>
    </section>`;
}

/** 箇条書き（ディスク）。 */
function ruleList(items) {
  return `<ul class="ml-5 list-disc space-y-1.5 marker:text-gold-dark">${items
    .map((t) => `<li>${t}</li>`)
    .join('')}</ul>`;
}

/** 計算例・補足を強調するボックス。 */
function calcBox(title, html) {
  return `
    <div class="rounded-xl border border-gold-dark/25 bg-gold/10 px-4 py-3">
      ${title ? `<p class="mb-1 text-xs font-bold uppercase tracking-widest text-gold-dark">${title}</p>` : ''}
      <div class="font-mono text-[13px] leading-relaxed text-slate-700">${html}</div>
    </div>`;
}

/** シンプルな2〜3列テーブル。 */
function ruleTable(headers, rows, accentFirst = true) {
  const head = headers
    .map((h, i) => `<th class="px-3 py-2 text-left font-semibold ${i === 0 ? '' : 'text-right'}">${h}</th>`)
    .join('');
  const body = rows
    .map(
      (r) => `<tr class="border-t border-slate-100">${r
        .map((c, i) =>
          i === 0
            ? `<td class="px-3 py-2 ${accentFirst ? 'font-bold text-gold-dark' : 'text-slate-700'}">${c}</td>`
            : `<td class="px-3 py-2 text-right text-slate-700">${c}</td>`
        )
        .join('')}</tr>`
    )
    .join('');
  return `
    <div class="overflow-x-auto rounded-xl border border-slate-200">
      <table class="w-full text-sm">
        <thead class="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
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
function renderRules() {
  const root = document.getElementById('rules-content');
  if (!root) return;

  const header = `
    <div class="mb-6 rounded-2xl border border-gold-dark/20 px-6 py-7 text-center shadow-card"
         style="background:linear-gradient(135deg,rgba(255,226,122,0.18),rgba(245,197,24,0.10));">
      <p class="text-xs font-semibold uppercase tracking-[0.3em] text-gold-dark">Incentive Rule</p>
      <h1 class="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">システム開発 インセンティブ制度について</h1>
      <p class="mt-2 text-xs text-slate-500">2026年4月1日 ｜ 事業推進本部 / デジタル開発・運用本部</p>
      <p class="mt-4 inline-flex flex-wrap items-center justify-center gap-2 text-base font-bold text-slate-800">
        <span>品質（質）</span><span class="text-gold-dark">✖</span>
        <span>生産性（量）</span><span class="text-gold-dark">✖</span>
        <span>収益力（規模）</span>
      </p>
    </div>`;

  const s1 = ruleSection('1', '制度の目的と基本コンセプト', `
    <p>本制度は、システム開発業務において、<b class="text-slate-900">「高品質・高生産性・高収益」</b>に貢献した社員を正当に評価し、報いるためのインセンティブ制度です。</p>
    <p>高品質かつ高生産性で安定した成果を生み出す人材を評価の核とし、<b class="text-slate-900">「三位一体（品質 ✖ 生産性 ✖ 収益力）」</b>で未来を創る人材を育成することを目的としています。</p>`);

  const s2 = ruleSection('2', '制度の概要', ruleList([
    'システム開発業務に従事している正社員を対象とする。',
    '但し、ＳＭＧ・部長は対象外とする。',
    'なお、支給対象者については、支給日に在籍している者を対象とする。',
  ]));

  const s3 = ruleSection('3', 'インセンティブの算出基準', `
    ${calcBox('算出式', '品質(MAX 100pt) ＋ 生産性(MAX 100pt) ＋ 収益力(MAX 70pt) ＋ 上長加減点(MAX ±30pt)')}
    ${ruleList([
      '本インセンティブは四半期単位で算出され、MAX300点の相対評価として実施する。',
      '基本評価は 品質(100) + 生産性(100) + 収益力(70) の最大270ptで評価する。',
      '調整評価として上長加減点(±30)を加味して、最終的なインセンティブスコアとする。',
      '※上長加減点はシステム開発インセンティブ委員会で審議する。',
    ])}`);

  const s4 = ruleSection('4', 'インセンティブ対象となるシステム開発業務について', `
    <p class="font-bold text-slate-900">① 対象となる業務</p>
    ${ruleList(['お客様から受注したシステム開発案件', '社内決裁を取得した社内投資案件のシステム開発案件'])}
    <p class="mt-3 font-bold text-slate-900">② 対象外となる業務（96名）</p>
    ${ruleList([
      '保守対応業務（39人）',
      '顧客常駐案件（22人）',
      '現調作業系',
      '50万円未満の開発案件',
      '維持メンテ案件（35人）',
    ])}
    <p class="mt-3 font-bold text-slate-900">③ インセンティブ評価外となる活動内容例</p>
    ${ruleList([
      '営業支援活動、新技術の導入等は「目標達成度評価」で実施',
      '個人の純粋な技術力の向上に関する評価は「スキル評価」で実施',
    ])}`);

  const s5 = ruleSection('5', '品質（質）評価について', `
    ${ruleList([
      '個人の予定進捗に対する実績進捗の達成度で評価を行う（対象期間内のWBSの予定/実績より算出）。',
      '但し、単一工番で作業時間が20時間未満の場合は対象外。',
      '各プロジェクト毎に算出し、対象プロジェクトの平均値を評価ポイントとする。',
    ])}
    ${ruleTable(['付与ポイント', '進捗率', '評価条件・備考'], [
      ['100pt', '120%以上', 'プロジェクト全体の進捗率の未達がないこと'],
      ['80pt', '110%〜119%', 'プロジェクト全体の進捗率の未達がないこと'],
      ['60pt', '104%〜109%', '期待を上回る成果'],
      ['40pt', '98%〜103%', 'ほぼ期待通り'],
      ['0pt', '97%以下', '納期遅延'],
    ], false)}
    ${calcBox('算出例', 'A-Prj 15h 100% → 対象外　B-Prj 100h 100% → 40pt　C-Prj 150h 97% → 0pt　D-Prj 200h 105% → 60pt<br>（40 + 0 + 60）/ 3Prj ＝ <b class="text-gold-dark">33.33pt</b>（対象Prjの平均値）')}
    ${ruleImage('/img/rule-quality-example.png', '品質（質）評価の算出例')}`);

  const s6 = ruleSection('6', '生産性（量）について', `
    ${ruleList([
      '収益に直結する稼働効率で評価を行う。',
      '対象期間内の労働時間に対する、収益対応工番（投資開発案件含む）の割合から算出する（日報の作業時間から算出）。',
      '※作業時間は、全開発工番の作業時間を加算する。',
    ])}
    ${calcBox('算出式', '生産性 ＝ 収支対応工番（投資案件含む） ÷ 期間内の総労働時間 ✖ 100')}
    ${calcBox('算出例', 'A氏の3カ月の総労働時間 480h（A-Prj 15h / B-Prj 100h / C-Prj 150h / D-Prj 200h / 教育 15h）<br>収益対応 465h ÷ 480h ✖ 100 ＝ <b class="text-gold-dark">96.87%（pt）</b>')}
    ${ruleImage('/img/rule-productivity-example.png', '生産性（量）の算出例')}`);

  const s7 = ruleSection('7', '収益力について', `
    ${ruleList([
      '進行基準の収入金額を基準に評価を行う。',
      '※投資案件は作業時間に単価(3,600円)を乗じ、粗利率20%を想定した金額を収入金額と見做す。',
      'インセンティブ対象とする各プロジェクトの収益金額の合算値で評価ポイントを算出する（上限値70pt）。',
    ])}
    ${ruleTable(['付与ポイント', '収入金額レンジ'], [
      ['70pt', '20,000千円以上'],
      ['50pt', '10,000千円〜20,000千円未満'],
      ['40pt', '5,000千円〜10,000千円未満'],
      ['30pt', '3,000千円〜5,000千円未満'],
      ['20pt', '2,000千円〜3,000千円未満'],
      ['10pt', '1,000千円〜2,000千円未満'],
      ['5pt', '500千円〜1,000千円未満'],
      ['0pt', '〜500千円未満'],
    ])}
    ${calcBox('算出例', 'A-Prj 15h（20h未満のため対象外）　B-Prj 400千円 → 0pt　C-Prj 4,600千円 → 30pt　D-Prj 12,000千円 → 50pt<br>合算 0 + 30 + 50 ＝ 80pt → 上限値70ptのため <b class="text-gold-dark">70pt</b> とする')}
    ${ruleImage('/img/rule-revenue-example.png', '収益力の算出例')}`);

  const s8 = ruleSection('8', '上長加点について', `
    <p>評価者はプロジェクト案件の PL・PM・組織上長（部長または SMG）の3名の平均で評価する。</p>
    <p class="mt-2 font-bold text-emerald-700">① 加点要素</p>
    ${ruleList([
      '顧客からプロジェクトとして高評価を受け、その中でも特に貢献した人',
      'プロジェクトの重大課題に対し、解決をした人',
    ])}
    <p class="mt-3 font-bold text-rose-700">② 減点要素</p>
    ${ruleList([
      'コスト超過（赤字プロジェクト）となったプロジェクト全員',
      '障害発生、顧客からの重大クレームを受けたプロジェクト全員',
    ])}
    <p class="mt-2 text-xs text-slate-500">※評価期間外に発生した場合は次評価期間で減点対象とする。上長加減点は開発インセンティブ委員会で審議する。</p>`);

  const s9 = ruleSection('9', 'スコア算出例のまとめ', `
    ${calcBox('', '品質評価(33.33pt) ＋ 生産性評価(96.87pt) ＋ 収益力評価(70pt) ＋ 上長加減点(±0pt)<br>　⇒ 評価ポイント <b class="text-gold-dark text-base">200.20pt</b>')}`);

  const s10 = ruleSection('10', 'インセンティブ配分表 & サイクル', ruleTable(['対象期間', '委員会開催', '支給月'], [
    ['4/1〜6/30', '8月', '8月度'],
    ['7/1〜9/30', '11月', '11月度'],
    ['10/1〜12/31', '2月', '2月度'],
    ['1/1〜3/31', '5月', '5月度'],
  ], false));

  root.innerHTML = header + s1 + s2 + s3 + s4 + s5 + s6 + s7 + s8 + s9 + s10;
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
 * - ホバー時：一時的なツールチップを表示（従来のホバーツールチップ）
 * - クリック時：固定ウィンドウとして追加（マルチウィンドウ化）
 * @param {HTMLElement} el - ツールチップ対象のセル要素
 * @param {string} html - ツールチップのコンテンツ
 * @param {Object} rowData - 社員データオブジェクト（オプション、社員番号と名前抽出用）
 */
function attachTip(el, html, rowData) {
  if (!html) return;

  // ホバー時の一時的なツールチップ表示機能
  el.addEventListener('mouseenter', () => {
    // ロック中（固定ウィンドウ表示中）はホバーツールチップを非表示
    if (Object.keys(tooltips).length > 0) return;
    showHoverTip(html);
  });
  el.addEventListener('mousemove', (e) => {
    if (Object.keys(tooltips).length > 0) return;
    moveHoverTip(e);
  });
  el.addEventListener('mouseleave', () => {
    // ホバーツールチップを非表示（遅延）
    hideHoverTip();
  });

  el.addEventListener('wheel', onTipWheel, { passive: false });

  // クリックで新しいツールチップウィンドウを追加（またはトグル）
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
 * ホバー時のツールチップ表示（従来の挙動を維持）。
 * 固定ウィンドウがない場合のみ表示。
 * 既存要素を再利用して、表示/非表示の状態を管理。
 */
let hoverTipEl = null;
let hoverTipHideTimer = null;

function showHoverTip(html) {
  // 保留中の hide タイマーをキャンセル
  if (hoverTipHideTimer) {
    clearTimeout(hoverTipHideTimer);
    hoverTipHideTimer = null;
  }

  // 要素がなければ作成（最初の1回のみ）
  if (!hoverTipEl) {
    hoverTipEl = document.createElement('div');
    hoverTipEl.className = 'pointer-events-none fixed z-50 w-[850px] max-w-3xl rounded-xl border border-white/10 bg-ink-800/90 text-xs leading-relaxed text-slate-200 shadow-card backdrop-blur transition-opacity duration-200 opacity-0';
    hoverTipEl.innerHTML = `<div class="js-tip-content p-4 overflow-hidden"></div>`;
    document.body.appendChild(hoverTipEl);
  }

  // 内容を更新
  const content = hoverTipEl.querySelector('.js-tip-content');
  if (content) content.innerHTML = html;

  // 表示状態にする
  hoverTipEl.style.display = 'block';  // display をリセット（hideで hidden になっているため）
  hoverTipEl.classList.remove('opacity-0', 'pointer-events-none');
  requestAnimationFrame(() => {
    if (hoverTipEl) hoverTipEl.classList.remove('opacity-0');
  });
}

function moveHoverTip(e) {
  if (!hoverTipEl || hoverTipEl.style.opacity === '0') return;

  const pad = 16;
  const rect = hoverTipEl.getBoundingClientRect();
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = e.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = e.clientY - rect.height - pad;
  hoverTipEl.style.left = `${Math.max(8, x)}px`;
  hoverTipEl.style.top = `${Math.max(8, y)}px`;
}

function hideHoverTip() {
  if (!hoverTipEl) return;

  // 保留中の hide タイマーをキャンセル
  if (hoverTipHideTimer) {
    clearTimeout(hoverTipHideTimer);
    hoverTipHideTimer = null;
  }

  // フェードアウト
  hoverTipEl.classList.add('opacity-0', 'pointer-events-none');

  // フェードアウト完了後に非表示化
  hoverTipHideTimer = setTimeout(() => {
    if (hoverTipEl) {
      hoverTipEl.style.display = 'none';
    }
    hoverTipHideTimer = null;
  }, 200);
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
    <div class="js-tip-content p-4 overflow-hidden max-h-96"></div>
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
 * セル上でのホイール操作をツールチップ内のスクロール領域へ転送する（セルのホバー時）。
 */
function onTipWheel(e) {
  // ホバーツールチップ上でのホイール
  if (hoverTipEl && !hoverTipEl.classList.contains('hidden')) {
    const scrollers = hoverTipEl.querySelectorAll('.tip-scroll');
    if (scrollers.length) {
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
  }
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

/** 表示設定フォームを初期化し、保存ボタンにサーバー保存＆即時反映を紐付ける。 */
function initConfigForm() {
  const titleEl = document.getElementById('cfg-title');
  const periodEl = document.getElementById('cfg-period');
  const saveBtn = document.getElementById('cfg-save');
  const alertBox = document.getElementById('cfg-alert');
  if (!titleEl || !periodEl || !saveBtn) return;

  // 現在の保存値をフォームへ読み込む
  fetch('/api/config')
    .then((res) => (res.ok ? res.json() : null))
    .then((cfg) => {
      if (!cfg) return;
      titleEl.value = cfg.title || '';
      periodEl.value = cfg.periodLabel || '';
    })
    .catch(() => { /* 取得失敗時はプレースホルダーのまま */ });

  // 集計期間の許容形式（サーバー側 config.js と同一ルール）: YYYY/MM 単体 or YYYY/MM～YYYY/MM
  const ym = '\\d{4}/(0[1-9]|1[0-2])';
  const periodRe = new RegExp(`^${ym}(\\s*[~〜～\\-–ー]\\s*${ym})?$`);

  saveBtn.addEventListener('click', async () => {
    const title = titleEl.value.trim();
    const periodLabel = periodEl.value.trim();
    if (!title || !periodLabel) {
      showAlert(alertBox, 'error', '<b>メインタイトルと集計期間を入力してください。</b>');
      return;
    }
    if (!periodRe.test(periodLabel)) {
      showAlert(alertBox, 'error', '<b>集計期間の形式が正しくありません。</b>', [
        '「YYYY/MM」または「YYYY/MM～YYYY/MM」の形式で入力してください（例: 2026/01～2026/03）。',
      ]);
      return;
    }
    saveBtn.disabled = true;
    try {
      const res = await fetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, periodLabel }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showAlert(alertBox, 'error', '<b>設定の保存に失敗しました。</b>', data.errors || []);
        return;
      }
      // 画面最上部のタイトル・集計期間へ即時反映
      applyDisplayConfig(data.config);
      titleEl.value = data.config.title;
      periodEl.value = data.config.periodLabel;
      showAlert(alertBox, 'success', '<b>表示設定を保存しました。</b>ランキング・部署集計の表示に反映しました。');
    } catch (err) {
      showAlert(alertBox, 'error', '<b>設定の保存に失敗しました。</b>', [escapeHtml(err.message)]);
    } finally {
      saveBtn.disabled = false;
    }
  });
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
}

/** ファイルをbase64化してサーバーに送信し、結果アラートを描画する。 */
async function handleUpload(kind, zone, file) {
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
    const res = await fetch('/api/admin/upload', {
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

    // 成功: 警告があれば併記しつつ、成功メッセージを表示
    const extra = [`対象社員数: ${data.totalEmployees} 名`];
    if (data.warnings && data.warnings.length) extra.push(...data.warnings.map((w) => `⚠️ ${w}`));
    showAlert(alertBox, 'success', `<b>${escapeHtml(data.label)} を更新しました。</b>ランキングを再集計しました。`, extra);

    // ランキング／部署集計を最新化（画面を開き直さなくても反映）
    await refreshData();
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

/** ランキングデータを再取得して画面を更新する。 */
async function refreshData() {
  try {
    const res = await fetch('/api/ranking');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    render(await res.json());
  } catch (err) {
    console.error('再取得に失敗:', err);
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
