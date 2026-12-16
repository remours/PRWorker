import { create } from 'zustand';

export type RhythmTheme = 'light' | 'dark';

interface ThemeStore {
  theme: RhythmTheme;
  setTheme: (theme: RhythmTheme) => void;
  toggleTheme: () => void;
}

function applyThemeToDom(theme: RhythmTheme) {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('autotask_theme', theme);
    } catch {}
  }
}

const initialTheme: RhythmTheme =
  typeof window !== 'undefined' &&
  (window.localStorage.getItem('autotask_theme') || window.localStorage.getItem('rhythm_theme')) === 'dark'
    ? 'dark'
    : 'light';

applyThemeToDom(initialTheme);

export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyThemeToDom(theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: RhythmTheme = get().theme === 'dark' ? 'light' : 'dark';
    applyThemeToDom(next);
    set({ theme: next });
  },
}));
