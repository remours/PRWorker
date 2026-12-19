import { create } from 'zustand';

export type RhythmTheme = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

interface ThemeStore {
  theme: RhythmTheme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: RhythmTheme) => void;
  cycleTheme: () => void;
  toggleTheme: () => void;
}

const THEME_CYCLE: RhythmTheme[] = ['auto', 'light', 'dark'];

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveTheme(theme: RhythmTheme): ResolvedTheme {
  return theme === 'auto' ? (getSystemDark() ? 'dark' : 'light') : theme;
}

function applyThemeToDom(theme: RhythmTheme): ResolvedTheme {
  const resolved = resolveTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('autotask_theme', theme);
    } catch {}
  }
  return resolved;
}

function readInitialTheme(): RhythmTheme {
  if (typeof window === 'undefined') return 'auto';
  const saved = window.localStorage.getItem('autotask_theme') || window.localStorage.getItem('rhythm_theme');
  if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  return 'auto';
}

const initialTheme: RhythmTheme = readInitialTheme();
const initialResolved: ResolvedTheme = applyThemeToDom(initialTheme);

export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: initialTheme,
  resolvedTheme: initialResolved,
  setTheme: (theme) => {
    const resolvedTheme = applyThemeToDom(theme);
    set({ theme, resolvedTheme });
  },
  cycleTheme: () => {
    const cur = get().theme;
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(cur) + 1) % THEME_CYCLE.length];
    const resolvedTheme = applyThemeToDom(next);
    set({ theme: next, resolvedTheme });
  },
  toggleTheme: () => {
    const next: RhythmTheme = get().resolvedTheme === 'dark' ? 'light' : 'dark';
    const resolvedTheme = applyThemeToDom(next);
    set({ theme: next, resolvedTheme });
  },
}));

if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => {
    if (useThemeStore.getState().theme === 'auto') {
      const resolvedTheme = applyThemeToDom('auto');
      useThemeStore.setState({ resolvedTheme });
    }
  });
}
