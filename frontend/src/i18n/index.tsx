import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import base from './de.json';
import extra from './de.extra';

export type Lang = 'it' | 'de';
const DE: Record<string, string> = { ...(base as Record<string, string>), ...extra };

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (s: string) => string; locale: string; fmtDate: (iso: string | null | undefined) => string; fmtDateTime: (iso: string | null | undefined) => string; fmtInt: (n: number) => string }
const I18n = createContext<Ctx | null>(null);

const initial = (): Lang => {
  try { const s = localStorage.getItem('lang'); if (s === 'de' || s === 'it') return s; } catch { /* ignora */ }
  return navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'it';
};

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((l: Lang) => { setLangState(l); try { localStorage.setItem('lang', l); } catch { /* ignora */ } }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => {
    const locale = lang === 'de' ? 'de-DE' : 'it-IT';
    const dateOnly = (iso: string) => (iso.length <= 10 ? new Date(iso + 'T00:00:00') : new Date(iso));
    return {
      lang, setLang, locale,
      t: (s) => (lang === 'de' ? DE[s] ?? s : s),
      fmtDate: (iso) => (iso ? dateOnly(iso).toLocaleDateString(locale) : ''),
      fmtDateTime: (iso) => (iso ? new Date(iso).toLocaleString(locale) : ''),
      fmtInt: (n) => new Intl.NumberFormat(locale).format(n),
    };
  }, [lang, setLang]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18n);
  if (!c) throw new Error('useI18n fuori da I18nProvider');
  return c;
}
export const useT = () => useI18n().t;
