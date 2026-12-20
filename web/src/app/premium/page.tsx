import { requestLocale } from '@/i18n/server';
import { translations } from '@/i18n';
import type { Metadata } from 'next';
import { SiteHeader } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'Premium',
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ status?: string | string[] }> };

/** Where Stripe Checkout sends someone after paying for premium in the app, or after cancelling. */
export default async function PremiumPage({ searchParams }: Props) {
  const locale = await requestLocale();
  const t = translations(locale);
  const paid = (await searchParams).status === 'paid';

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 pt-16 sm:px-8 sm:pt-24">
        <h1 className="max-w-4xl font-display text-6xl leading-none font-black text-butter uppercase text-balance sm:text-8xl">
          {paid ? t('premium.paid') : t('premium.cancel')}
        </h1>
        <p className="mt-6 max-w-prose text-lg leading-relaxed text-mauve">
          {paid ? t('premium.thanks') : t('premium.return')}
        </p>
      </main>
    </>
  );
}
