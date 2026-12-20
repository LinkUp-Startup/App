import { formatEuros } from '@/lib/format';
import { requestLocale } from '@/i18n/server';
import { translations } from '@/i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClass } from '@/components/button';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { Steps } from '@/components/steps';

export async function generateMetadata(): Promise<Metadata> {
  const t = translations(await requestLocale());
  return {
    title: t('owners.title'),
    description: t('owners.description'),
  };
}

export default async function VenueOwnersPage() {
  const locale = await requestLocale();
  const t = translations(locale);
  const steps = [
    { title: t('owners.promote'), text: t('owners.promoteText') },
    { title: t('owners.reach'), text: t('owners.reachText') },
    { title: t('owners.clear'), text: t('owners.clearText') },
  ];
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid items-center gap-12 pt-12 sm:pt-16 lg:grid-cols-[1fr_27rem] lg:gap-20">
          <div>
            <p className="font-display text-2xl font-black text-coral uppercase">
              {t('site.owners')}
            </p>
            <h1 className="mt-4 font-display text-[clamp(3rem,10vw,7.5rem)] leading-[0.95] font-black text-butter uppercase text-balance">
              {t('owners.heading')}
            </h1>
            <p className="mt-6 max-w-[32rem] text-lg leading-relaxed text-mauve">
              {t('owners.intro')}
            </p>
          </div>

          <figure className="max-w-md sm:-rotate-2">
            <figcaption className="mb-4 font-display text-2xl font-black uppercase">
              {t('owners.example')}
            </figcaption>
            <div className="rounded-xl bg-butter text-wine">
              <div className="p-6 sm:p-8">
                <p className="font-display text-5xl font-black uppercase">{t('owners.dinner')}</p>
                <p className="mt-2 font-bold">
                  {t('owners.details', { price: formatEuros(25, locale) })}
                </p>
              </div>
              <div className="relative rounded-b-xl border-t-[3px] border-dashed border-wine/60 bg-coral p-6 sm:p-8">
                <span
                  aria-hidden="true"
                  className="absolute -top-3 -left-2.5 size-5 rounded-full bg-wine"
                />
                <span
                  aria-hidden="true"
                  className="absolute -top-3 -right-2.5 size-5 rounded-full bg-wine"
                />
                <p className="font-display text-3xl font-black uppercase">{t('owners.question')}</p>
                <p className="mt-2 leading-relaxed">
                  {t('owners.answer', { price: formatEuros(18, locale) })}
                </p>
              </div>
            </div>
          </figure>
        </div>

        <Steps locale={locale} title={t('owners.how')} steps={steps} />

        <section
          aria-labelledby="fair"
          className="mt-16 grid gap-6 border-t-[3px] border-dashed border-plum pt-12 md:grid-cols-2">
          <h2
            id="fair"
            className="font-display text-5xl leading-none font-black text-butter uppercase text-balance sm:text-6xl">
            {t('owners.fair')}
          </h2>
          <div className="max-w-prose leading-relaxed text-mauve">
            <p className="font-bold text-blush">{t('owners.guarantee')}</p>
            <p className="mt-3">{t('owners.constraints')}</p>
          </div>
        </section>

        <section
          aria-labelledby="next"
          className="mt-16 flex flex-col gap-8 rounded-3xl bg-plum p-6 sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2
              id="next"
              className="font-display text-4xl font-black text-butter uppercase sm:text-5xl">
              {t('owners.interested')}
            </h2>
            <p className="mt-4 max-w-[32rem] leading-relaxed text-mauve">{t('owners.closed')}</p>
          </div>
          <Link href="/#example-night" className={`${buttonClass} self-start lg:self-center`}>
            {t('owners.cta')}
          </Link>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
