const preference = matchMedia('(prefers-color-scheme: dark)');
const themeKey = 'enterprise-landing-theme';
let savedTheme;
try {
  savedTheme = localStorage.getItem(themeKey);
} catch {
  // The toggle still works when storage is unavailable.
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const toggle = document.querySelector('.theme-toggle');
  if (!toggle) return;
  toggle.setAttribute('aria-pressed', String(theme === 'dark'));
  toggle.textContent = theme === 'dark' ? '☀' : '☾';
}

const systemTheme = () => preference.matches ? 'dark' : 'light';
applyTheme(savedTheme || systemTheme());
preference.addEventListener('change', () => {
  if (!savedTheme) applyTheme(systemTheme());
});
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(document.documentElement.dataset.theme);
  document.querySelector('.theme-toggle').addEventListener('click', () => {
    savedTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(savedTheme);
    try {
      localStorage.setItem(themeKey, savedTheme);
    } catch {
      // Keep the current choice in memory.
    }
  });
});
