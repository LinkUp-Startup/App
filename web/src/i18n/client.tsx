'use client';
import { createContext, useContext } from 'react';
import { translations, type Locale } from './index';

const LocaleContext = createContext<Locale>('en');
export function useTranslations() {
  return translations(useContext(LocaleContext));
}

export function LocaleProvider({ value, children }: { value: Locale; children: React.ReactNode }) {
  return <LocaleContext value={value}>{children}</LocaleContext>;
}
