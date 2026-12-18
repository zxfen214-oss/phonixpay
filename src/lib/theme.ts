// Theme + accent color management. Optional storage must not block rendering.
import { getPreference, setPreference } from '@/lib/preferences';

export type ThemeMode = 'light' | 'dark';
export type AccentColor = 'blue' | 'purple' | 'green' | 'orange' | 'pink' | 'red';

export const ACCENT_OPTIONS: { id: AccentColor; label: string; hsl: string; ring: string }[] = [
  { id: 'blue',   label: 'Ocean Blue', hsl: '210 100% 52%', ring: '210 100% 52%' },
  { id: 'purple', label: 'Royal Purple', hsl: '265 85% 58%', ring: '265 85% 58%' },
  { id: 'green',  label: 'Emerald',    hsl: '152 69% 41%',  ring: '152 69% 41%' },
  { id: 'orange', label: 'Sunset',     hsl: '24 95% 55%',   ring: '24 95% 55%' },
  { id: 'pink',   label: 'Magenta',    hsl: '330 85% 58%',  ring: '330 85% 58%' },
  { id: 'red',    label: 'Crimson',    hsl: '0 84% 58%',    ring: '0 84% 58%' },
];

const THEME_KEY = 'phoenixpay_theme';
const ACCENT_KEY = 'phoenixpay_accent';

export const getStoredTheme = (): ThemeMode => {
  if (typeof window === 'undefined') return 'light';
  const v = getPreference(THEME_KEY);
  return v === 'dark' ? 'dark' : 'light';
};

export const getStoredAccent = (): AccentColor => {
  if (typeof window === 'undefined') return 'blue';
  const v = getPreference(ACCENT_KEY) as AccentColor | null;
  return ACCENT_OPTIONS.some(o => o.id === v) ? (v as AccentColor) : 'blue';
};

export const applyTheme = (theme: ThemeMode) => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
  setPreference(THEME_KEY, theme);
};

export const applyAccent = (accent: AccentColor) => {
  if (typeof document === 'undefined') return;
  const opt = ACCENT_OPTIONS.find(o => o.id === accent) ?? ACCENT_OPTIONS[0];
  const root = document.documentElement;
  root.style.setProperty('--primary', opt.hsl);
  root.style.setProperty('--accent', opt.hsl);
  root.style.setProperty('--ring', opt.ring);
  root.style.setProperty('--sidebar-primary', opt.hsl);
  root.style.setProperty('--sidebar-ring', opt.ring);
  // Expose accent hue so backgrounds/surfaces can tint with the accent
  const hue = opt.hsl.split(' ')[0];
  root.style.setProperty('--accent-h', hue);
  root.setAttribute('data-accent', opt.id);
  setPreference(ACCENT_KEY, accent);
};

export const initTheme = () => {
  applyTheme(getStoredTheme());
  applyAccent(getStoredAccent());
};
