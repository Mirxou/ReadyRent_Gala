// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — i18n Translation Loader
// P1 Fix: Support for ar/fr/en localization
// ═══════════════════════════════════════════════════════════════

import ar from './ar.json';
import fr from './fr.json';
import en from './en.json';

export type Locale = 'ar' | 'fr' | 'en';

export const translations: Record<Locale, typeof ar> = {
  ar,
  fr,
  en,
};

export const defaultLocale: Locale = 'ar';

export function getTranslation(locale: Locale, key: string): string {
  const dict = translations[locale] || translations[defaultLocale];
  const keys = key.split('.');
  let value: unknown = dict;
  for (const k of keys) {
    if (value && typeof value === 'object' && k in value) {
      value = (value as Record<string, unknown>)[k];
    } else {
      return key; // Return key if not found
    }
  }
  return typeof value === 'string' ? value : key;
}

export function useTranslation(locale: Locale = defaultLocale) {
  return {
    t: (key: string) => getTranslation(locale, key),
    locale,
  };
}
