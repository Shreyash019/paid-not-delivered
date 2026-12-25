export const THEME_KEY = 'theme';

/**
 * Runs in the page head, before anything is drawn. Otherwise a dark page would
 * flash white first.
 */
export const applySavedTheme = `try {
  const theme = localStorage.getItem('${THEME_KEY}');
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
  }
} catch {}`;
