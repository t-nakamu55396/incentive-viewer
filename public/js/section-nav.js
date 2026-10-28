/**
 * CSV取込タブ内のセクションナビゲーション（スムーズスクロール＋現在位置のハイライト）。
 * ナビ内の <a href="#sec-..."> をクリックすると該当セクションへスクロールし、
 * 画面上で現在読んでいるセクションのリンクに aria-current="true" を付ける
 * （見た目は index.html 側の aria-[current=true]: クラスで切り替える）。
 */
(() => {
  const nav = document.getElementById('import-section-nav');
  if (!nav) return;

  const pairs = Array.from(nav.querySelectorAll('a[data-section-link]'))
    .map(link => ({ link, section: document.getElementById(link.getAttribute('href').slice(1)) }))
    .filter(pair => pair.section);
  if (pairs.length === 0) return;

  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setActive(section) {
    pairs.forEach(pair => {
      if (pair.section === section) {
        pair.link.setAttribute('aria-current', 'true');
      } else {
        pair.link.removeAttribute('aria-current');
      }
    });
  }

  /** 画面上で基準線（ナビの下端より少し下）を越えている最後のセクションを返す。 */
  function findCurrentSection() {
    // 管理画面の CSV 取込タブが非表示のときは何もしない
    if (!nav.offsetParent) return null;

    // 最下部まで来たら最後のセクションを強調（短いセクションが基準線に届かないため）
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atBottom) return pairs[pairs.length - 1].section;

    // スクロール先（セクション上端）は scroll-mt-24 の位置に止まるため、その余白を基準線にする
    const threshold = parseFloat(getComputedStyle(pairs[0].section).scrollMarginTop) + 2;
    let current = pairs[0].section;
    pairs.forEach(pair => {
      if (pair.section.getBoundingClientRect().top <= threshold) current = pair.section;
    });
    return current;
  }

  let ticking = false;
  function updateActive() {
    ticking = false;
    const section = findCurrentSection();
    if (section) setActive(section);
  }
  function requestUpdate() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(updateActive);
  }

  nav.addEventListener('click', event => {
    const link = event.target.closest('a[data-section-link]');
    if (!link) return;
    const pair = pairs.find(p => p.link === link);
    if (!pair) return;

    event.preventDefault();
    pair.section.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start'
    });
    setActive(pair.section);
  });

  // 「トップに戻る」：データ管理（管理画面の見出しとタブ一覧）が見える位置へ戻す
  const topButton = document.getElementById('section-nav-top');
  const adminView = document.getElementById('view-admin');
  if (topButton && adminView) {
    topButton.addEventListener('click', () => {
      adminView.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start'
      });
    });
  }

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate);

  // 「CSVデータ取込」タブへ切り替えた直後にも現在位置を反映する
  const importTab = document.getElementById('admin-tab-import');
  if (importTab) importTab.addEventListener('click', () => setTimeout(requestUpdate, 0));

  requestUpdate();
})();
