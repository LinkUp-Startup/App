'use client';
import { useTranslations } from '@/i18n/client';
import Link from 'next/link';
import { buttonClass } from '@/components/button';
import { SiteHeader } from '@/components/site-header';

export default function PlanNotFound() {
  const t = useTranslations();
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 pt-16 sm:px-8 sm:pt-24">
        <h1 className="max-w-4xl font-display text-6xl leading-none font-black text-butter uppercase text-balance sm:text-8xl">
          {t('error.gone')}
        </h1>
        <p className="mt-6 max-w-prose text-lg leading-relaxed text-mauve">{t('error.link')}</p>
        <Link href="/" className={`mt-8 ${buttonClass}`}>
          {t('error.see')}
        </Link>
      </main>
    </>
  );
}
