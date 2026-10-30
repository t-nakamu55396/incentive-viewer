/**
 * 全画面共通の「トップへ戻る」ボタン。
 * 一定量スクロールしたときだけ表示し、クリックするとページ先頭へ戻る。
 * ランキング／部署集計／ルール／管理の各ビューはすべて同じページ内で切り替わるため、
 * 1つのボタンで全画面をカバーする。
 */
(() => {
  const button = document.getElementById('back-to-top');
  if (!button) return;

  const SHOW_AFTER_PX = 300;
  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function updateVisibility() {
    button.classList.toggle('hidden', window.scrollY < SHOW_AFTER_PX);
  }

  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  window.addEventListener('scroll', updateVisibility, { passive: true });
  updateVisibility();
})();
