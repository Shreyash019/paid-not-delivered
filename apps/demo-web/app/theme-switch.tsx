'use client';

import { useSyncExternalStore } from 'react';
import { THEME_KEY } from './theme-script';

const themes = [
  { id: 'system', name: 'Same as my device', icon: 'M3 3.5h10v7H3zM6 13h4' },
  {
    id: 'light',
    name: 'Light',
    icon: 'M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M8 1.5v1M8 13.5v1M1.5 8h1M13.5 8h1M3.4 3.4l.7.7M11.9 11.9l.7.7M3.4 12.6l.7-.7M11.9 4.1l.7-.7',
  },
  {
    id: 'dark',
    name: 'Dark',
    icon: 'M13 9.6A5.5 5.5 0 0 1 6.4 3 5.5 5.5 0 1 0 13 9.6',
  },
] as const;

type Theme = (typeof themes)[number]['id'];

const CHANGED = 'theme-changed';

export function ThemeSwitch() {
  const current = useSyncExternalStore<Theme>(watch, read, () => 'system');
  return (
    <div className="themes" role="group" aria-label="Colours">
      {themes.map(({ id, name, icon }) => (
        <button
          key={id}
          type="button"
          title={name}
          aria-label={name}
          aria-pressed={current === id}
          onClick={() => choose(id)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={icon} />
          </svg>
        </button>
      ))}
    </div>
  );
}

function read(): Theme {
  const { theme } = document.documentElement.dataset;
  return theme === 'light' || theme === 'dark' ? theme : 'system';
}

function watch(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

function choose(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked. The choice then lasts until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGED));
}
