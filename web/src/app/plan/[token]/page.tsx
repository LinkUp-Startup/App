import { weatherText } from '@/lib/weather';
import { requestLocale } from '@/i18n/server';
import { translations } from '@/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Route } from '@/components/route';
import { SiteFooter } from '@/components/site-footer';
import { AccountMenu } from '@/components/account-menu';
import { secondaryButtonClass } from '@/components/button';
import { SiteHeader } from '@/components/site-header';
import { getSharedPlan, hasSavedPlan, SessionExpiredError } from '@/lib/api';
import { formatEuros, formatKm } from '@/lib/format';
import { describeWhen, toRouteStops } from '@/lib/plan';
import { getSession, type Session } from '@/lib/session';
import { SavePlan } from './save-plan';

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const plan = await getSharedPlan(token);
  const locale = await requestLocale();
  const t = translations(locale);
  if (!plan) return { title: t('error.missing') };
  const description = `${describeWhen(plan, locale)}. ${plan.summary}`;
  return {
    title: plan.title,
    description,
    // Shared links are private to whoever got them: keep them out of search engines.
    robots: { index: false, follow: false },
    openGraph: {
      title: plan.title,
      description,
      type: 'website',
      siteName: 'LinkUp',
      images: [
        {
          url: `/plan/${encodeURIComponent(token)}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: t('plan.alt'),
        },
      ],
    },
  };
}

export default async function SharedPlanPage({ params }: Props) {
  const locale = await requestLocale();
  const t = translations(locale);
  const { token } = await params;
  const plan = await getSharedPlan(token);
  if (!plan) notFound();
  const session = await getSession();
  const alreadySaved = session ? await isSaved(session, plan.id) : false;

  return (
    <>
      <SiteHeader
        account={<AccountMenu locale={locale} session={session} here={`/plan/${token}`} />}
      />
      <main className="mx-auto max-w-6xl px-5 pt-12 sm:px-8 sm:pt-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_34rem] lg:gap-16">
          <div>
            <p className="text-mauve">{describeWhen(plan, locale)}</p>
            <h1 className="mt-3 font-display text-6xl leading-none font-black text-balance text-butter uppercase sm:text-8xl">
              {plan.title}
            </h1>
            <p className="mt-4 max-w-prose font-semibold wrap-anywhere text-butter">
              {weatherText(plan.weatherSummary, locale)}
            </p>
            {plan.summary && (
              <p className="mt-6 max-w-prose text-lg leading-relaxed text-mauve">{plan.summary}</p>
            )}

            <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
              <div>
                <dt className="text-sm text-mauve">{t('plan.person')}</dt>
                <dd className="font-display text-3xl font-black">
                  {plan.estimatedCostPerPerson === null
                    ? t('plan.unknown')
                    : t('plan.about', { price: formatEuros(plan.estimatedCostPerPerson, locale) })}
                </dd>
              </div>
              {plan.estimatedTotalCost !== null && (
                <div>
                  <dt className="text-sm text-mauve">{t('plan.group')}</dt>
                  <dd className="font-display text-3xl font-black">
                    {t('plan.about', { price: formatEuros(plan.estimatedTotalCost, locale) })}
                  </dd>
                </div>
              )}
              {plan.totalDistanceKm > 0 && (
                <div>
                  <dt className="text-sm text-mauve">{t('plan.distance')}</dt>
                  <dd className="font-display text-3xl font-black">
                    {formatKm(plan.totalDistanceKm, locale)}
                  </dd>
                </div>
              )}
            </dl>

            <SavePlan shareToken={token} loggedIn={!!session} alreadySaved={alreadySaved} />

            <a href={`/plan/${token}/calendar`} download className={`mt-4 ${secondaryButtonClass}`}>
              {t('plan.calendar')}
            </a>

            <div className="mt-10 max-w-prose space-y-3 border-t-[3px] border-dashed border-plum pt-6 text-sm leading-relaxed text-mauve">
              <p>{t('plan.shared')}</p>
              <p>{t('plan.copy')}</p>
            </div>
          </div>

          <section aria-label={t('plan.stops')} className="lg:pt-4">
            <Route locale={locale} stops={toRouteStops(plan)} />
          </section>
        </div>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}

// Only to show "already saved"; if the account can't be checked, offering to save again is harmless.
async function isSaved(session: Session, planId: string) {
  try {
    return await hasSavedPlan(session.accessToken, planId);
  } catch (error) {
    if (!(error instanceof SessionExpiredError)) console.warn('Could not check saved plans', error);
    return false;
  }
}
