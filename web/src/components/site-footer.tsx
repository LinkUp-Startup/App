import { translations, type Locale } from '@/i18n';
import Link from 'next/link';

const linkClass =
  'text-blush underline decoration-mauve/50 underline-offset-4 hover:decoration-blush';

export function SiteFooter({ locale }: { locale: Locale }) {
  const t = translations(locale);
  return (
    <footer className="mx-auto mt-24 max-w-6xl px-5 sm:mt-32 sm:px-8">
      <div className="flex flex-col gap-6 border-t-[3px] border-dashed border-plum pt-8 pb-10 text-sm text-mauve sm:flex-row sm:items-start sm:justify-between">
        <p className="font-display text-2xl leading-none font-black text-blush uppercase">LinkUp</p>
        <p className="max-w-[28rem] leading-relaxed">{t('site.about')}</p>
        <nav aria-label={t('site.footer')} className="flex flex-col items-start gap-3">
          <Link href="/for-venue-owners" className={linkClass}>
            {t('site.owners')}
          </Link>
          <a href="https://github.com/LinkUp-Startup/App" className={linkClass}>
            {t('site.source')}
          </a>
        </nav>
      </div>
    </footer>
  );
}
