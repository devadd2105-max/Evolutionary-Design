// Light or dark. Runs in the head so the page never flashes the wrong colours.
// Follows the device setting until the visitor picks one with the header button.
(() => {
  const KEY = 'evolve:theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  let choice = saved();
  const dark = () => (choice ? choice === 'dark' : system.matches);
  const apply = () => {
    document.documentElement.dataset.theme = dark() ? 'dark' : 'light';
    document.getElementById('themeBtn')?.setAttribute('aria-pressed', dark());
    dispatchEvent(new Event('themechange'));
  };
  apply();
  system.addEventListener('change', apply);
  addEventListener('DOMContentLoaded', () => {
    apply();
    // hidden in the page so it never shows as a dead button if this file fails to load
    const button = document.getElementById('themeBtn');
    button.hidden = false;
    button.onclick = () => {
      choice = dark() ? 'light' : 'dark';
      try { localStorage.setItem(KEY, choice); } catch { /* storage may be blocked */ }
      apply();
    };
  });
})();
