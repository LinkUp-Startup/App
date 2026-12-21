import { useI18n } from '@/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { PlanTweak } from '@/api/plans';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { AdBox } from '@/features/ads/ad-box';
import { useAuth } from '@/features/auth/auth-context';
import { currencyName, formatBudget, Euro, formatRateDay } from '@/features/currency/currencies';
import { useMoney } from '@/features/currency/money-context';
import { GeneratingNight } from '@/features/plans/generating-night';
import { PlanCard } from '@/features/plans/plan-card';
import { SavedPlanLimitNote } from '@/features/plans/saved-plan-limit-note';
import { savePlanFor } from '@/features/plans/saved-plans-sync';
import { SwapStopSheet, type SwapContext } from '@/features/plans/swap-stop';
import {
  FreeChangeTokens,
  PremiumChangeTokens,
  TweakButtons,
  TweakLimitNote,
} from '@/features/plans/tweak-buttons';
import { MinGeneratingMs, useGeneratePlans } from '@/features/plans/use-generate-plans';
import { useTheme } from '@/hooks/use-theme';
import { getSavedPlans } from '@/storage/saved-plans';
import type { NightPreferences, Plan } from '@/types/api';

export default function PlanResultsScreen() {
  const i18n = useI18n();
  const params = useLocalSearchParams<{ preferences?: string }>();
  const preferences = useMemo(() => parsePreferences(params.preferences), [params.preferences]);

  return (
    <Screen edges={['bottom']} gap={Spacing.four}>
      {preferences ? (
        <Results preferences={preferences} />
      ) : (
        <ThemedText themeColor="textSecondary">{i18n.t('results.first')}</ThemedText>
      )}

      <Button
        title={i18n.t('common.changePreferences')}
        icon="options-outline"
        variant="secondary"
        onPress={() => router.back()}
      />
      <Button
        title={i18n.t('results.mine')}
        icon="bookmark-outline"
        variant="secondary"
        onPress={() => router.navigate('/saved')}
      />
    </Screen>
  );
}

function Results({ preferences }: { preferences: NightPreferences }) {
  const i18n = useI18n();
  const { accessToken, user, refreshUser } = useAuth();
  // The animation stays at least 5 s, even when the plans come back sooner (#413).
  const { state, retry, regenerate } = useGeneratePlans(preferences, accessToken, MinGeneratingMs);
  // Every venue shown since the first plans, so new plans don't bring back one from an earlier round (#361).
  // The API takes at most 30, so the oldest go first.
  const seenVenueIds = useRef<string[]>([]);
  const [asked, setAsked] = useState<PlanTweak['tweak']>();
  // Changing the plans costs a change token (#449). An account keeps its tokens on the server and sends none: they are
  // counted again from the account after every change. A guest has one free change per set of plans, counted here (#362).
  const [tweaksUsed, setTweaksUsed] = useState(0);
  // How many of the changes made here the account's count already includes.
  const [synced, setSynced] = useState(0);
  const status = state.status;
  // Once a change has come back, with plans or with an error that gives the token back, read the account's count.
  useEffect(() => {
    if (!accessToken || status === 'loading' || tweaksUsed === 0) return;
    let stale = false;
    void refreshUser().then(() => {
      if (!stale) setSynced(tweaksUsed);
    });
    return () => {
      stale = true;
    };
  }, [accessToken, status, tweaksUsed, refreshUser]);
  // A session saved before change tokens existed has no count until the account is fetched again at launch.
  const accountTokens =
    user?.changeTokensLeft ?? (user?.isPremium ? PremiumChangeTokens : FreeChangeTokens);
  const tokensLeft = user
    ? Math.max(0, accountTokens - (tweaksUsed - synced))
    : Math.max(0, FreeChangeTokens - tweaksUsed);
  const tweaksLocked = tokensLeft === 0;

  switch (state.status) {
    case 'loading':
      return (
        <>
          <GeneratingNight activities={preferences.activities} />
          <AdBox size="tall" />
        </>
      );
    case 'error':
      return (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <ThemedText type="smallBold" themeColor="danger">
            {i18n.t('common.generationFailed')}
          </ThemedText>
          <ThemedText>{state.message}</ThemedText>
          <Button title={i18n.t('common.retry')} onPress={retry} />
        </View>
      );
    case 'success':
      return state.plans.length === 0 ? (
        <ThemedText themeColor="textSecondary">{i18n.t('results.none')}</ThemedText>
      ) : (
        <SaveablePlans
          plans={state.plans}
          preferences={preferences}
          tweakNote={tweakNote(asked, state)}
          tokensLeft={tokensLeft}
          tweaksLocked={tweaksLocked}
          isPremium={user?.isPremium === true}
          onTweak={(tweak) => {
            // New plans leave out the venues shown so far and have to beat the ones on screen (#361).
            const shown = shownPlans(state.plans);
            setAsked(tweak);
            setTweaksUsed(tweaksUsed + 1);
            if (tweak === 'different') {
              // A fresh start: only the plans on screen are left out, with nothing carried over from the
              // cheaper and less walking rounds before, neither their venues nor their numbers.
              seenVenueIds.current = shown.avoidVenueIds ?? [];
              regenerate({ tweak, avoidVenueIds: seenVenueIds.current, tweaksUsed });
              return;
            }
            seenVenueIds.current = [
              ...new Set([...seenVenueIds.current, ...(shown.avoidVenueIds ?? [])]),
            ].slice(-MaxAvoidedVenues);
            regenerate({ tweak, ...shown, avoidVenueIds: seenVenueIds.current, tweaksUsed });
          }}
        />
      );
  }
}

/**
 * The plans, each with a button to keep it: on this device for a guest (#73), and in the account too when
 * signed in (#88).
 */
function SaveablePlans({
  plans,
  preferences,
  onTweak,
  tweakNote,
  tokensLeft,
  tweaksLocked,
  isPremium,
}: {
  plans: Plan[];
  preferences: NightPreferences;
  onTweak: (tweak: NonNullable<PlanTweak['tweak']>) => void;
  /** The changes the person can still make (#449). */
  tokensLeft: number;
  /** No change is left (#450). */
  tweaksLocked: boolean;
  isPremium: boolean;
  /** What to tell the person about the plans a tweak found, when it is not a plain improvement (#361). */
  tweakNote?: string;
}) {
  const i18n = useI18n();
  const { accessToken } = useAuth();
  // Plans with a stop swapped (#229), by id; they replace the generated ones.
  const [swapped, setSwapped] = useState<Readonly<Record<string, Plan>>>({});
  const [swapping, setSwapping] = useState<{ plan: Plan; index: number } | null>(null);
  const swapContext = useMemo<SwapContext>(
    () => ({
      budgetPerPerson: preferences.budgetPerPerson,
      groupSize: preferences.groupSize,
      startLocation: preferences.startLocation ?? undefined,
    }),
    [preferences],
  );

  function choose(option: Plan) {
    setSwapped((current) => ({ ...current, [option.id]: option }));
    // A copy saved before the swap is the old version: offer to save the new one.
    setSaved((ids) => {
      const next = new Set(ids);
      next.delete(option.id);
      return next;
    });
    setSwapping(null);
  }
  const theme = useTheme();
  const { format, currency, ratesDate } = useMoney();
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  // Saved while signed in, but the account couldn't be reached: only on this device until the next sync.
  const [deviceOnly, setDeviceOnly] = useState<ReadonlySet<string>>(new Set());
  // Saved while signed in, but the free account already keeps its limit of plans (#308).
  const [accountFull, setAccountFull] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    getSavedPlans()
      .then((stored) => setSaved(new Set(stored.map((plan) => plan.id))))
      .catch((error: unknown) => console.warn('Could not load saved plans', error));
  }, []);

  async function save(plan: Plan) {
    try {
      const outcome = await savePlanFor(plan, accessToken);
      setSaved((ids) => new Set(ids).add(plan.id));
      if (accessToken && outcome === 'device') setDeviceOnly((ids) => new Set(ids).add(plan.id));
      if (outcome === 'limit') setAccountFull((ids) => new Set(ids).add(plan.id));
      setFailed(undefined);
    } catch (error) {
      console.warn('Could not save plan', error);
      setFailed(plan.id);
    }
  }

  const cards = plans.map((generated, position) => {
    const plan = swapped[generated.id] ?? generated;
    const isSaved = saved.has(plan.id);
    // An ad box after every second plan, never after the last one.
    const adAfter = position % 2 === 0 && position < plans.length - 1;
    return (
      <Fragment key={plan.id}>
        <PlanCard
          plan={plan}
          onSwapStop={(index) => setSwapping({ plan, index })}
          footer={
            <>
              <Button
                title={isSaved ? i18n.t('results.saved') : i18n.t('results.save')}
                icon={isSaved ? 'heart' : 'heart-outline'}
                accessibilityLabel={
                  isSaved
                    ? i18n.t('results.savedName', { title: plan.title })
                    : i18n.t('results.saveName', { title: plan.title })
                }
                accessibilityState={{ disabled: isSaved }}
                variant={isSaved ? 'secondary' : 'primary'}
                disabled={isSaved}
                onPress={() => save(plan)}
              />
              {deviceOnly.has(plan.id) && (
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  accessibilityLiveRegion="polite">
                  {i18n.t('results.local')}
                </ThemedText>
              )}
              {accountFull.has(plan.id) && <SavedPlanLimitNote />}
              {failed === plan.id && (
                <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
                  {i18n.t('results.failed')}
                </ThemedText>
              )}
            </>
          }
        />
        {adAfter && <AdBox />}
      </Fragment>
    );
  });

  return (
    <>
      <View style={styles.resultsHeader}>
        <View style={styles.headingRow}>
          <View style={[styles.headingIcon, { backgroundColor: theme.inputFill }]}>
            <Icon name="options-outline" size={16} color="tint" />
          </View>
          <ThemedText type="heading" accessibilityRole="header">
            {i18n.t('results.title')}
          </ThemedText>
        </View>
        {/* One pill: how many plans, for how many people, and the budget they were made for. */}
        <View
          accessible
          accessibilityLabel={i18n.t('results.summary', {
            plans: i18n.t('common.plans', { count: plans.length }),
            size: preferences.groupSize,
            budget:
              currency === Euro
                ? `€${preferences.budgetPerPerson}`
                : format(preferences.budgetPerPerson),
          })}
          style={[styles.summaryPill, { backgroundColor: theme.inputFill }]}>
          <Icon name="people-outline" size={14} color="highlight" />
          <ThemedText type="label" themeColor="textSecondary">
            {i18n.t('results.found', {
              plans: i18n.t('common.plans', { count: plans.length }),
              size: preferences.groupSize,
            })}
          </ThemedText>
          <ThemedText type="label" themeColor="textSecondary">
            •
          </ThemedText>
          <ThemedText type="label" style={{ color: theme.highlight }}>
            {i18n.t('results.budget', {
              budget:
                currency === Euro
                  ? formatBudget(preferences.budgetPerPerson)
                  : format(preferences.budgetPerPerson),
            })}
          </ThemedText>
        </View>
        {tweakNote && (
          <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
            {i18n.t(tweakNote)}
          </ThemedText>
        )}
        {currency !== Euro && (
          <ThemedText type="caption" themeColor="textSecondary">
            {i18n.t('results.conversion', {
              currency: currencyName(currency) ?? currency,
              date: ratesDate ? i18n.t('results.rateDate', { date: formatRateDay(ratesDate) }) : '',
            })}
          </ThemedText>
        )}
      </View>
      {cards}
      {tweaksLocked ? (
        <TweakLimitNote isPremium={isPremium} />
      ) : (
        <TweakButtons onTweak={onTweak} tokensLeft={tokensLeft} />
      )}
      {swapping && (
        <SwapStopSheet
          key={`${swapping.plan.id}-${swapping.index}`}
          plan={swapping.plan}
          stopIndex={swapping.index}
          context={swapContext}
          onChoose={choose}
          onClose={() => setSwapping(null)}
        />
      )}
    </>
  );
}

/**
 * What to say about plans a tweak found, as a translation key: that nothing was better than the plans before, or that
 * they are better at what was asked for but clearly worse at the other (#361). Nothing for an ordinary improvement.
 */
function tweakNote(
  asked: PlanTweak['tweak'],
  state: { nothingBetter?: boolean | null; tradeOff?: boolean | null },
) {
  if (!asked) return undefined;
  if (state.nothingBetter) return `results.tweak.noBetter.${asked}` as const;
  if (state.tradeOff && asked !== 'different') return `results.tweak.tradeOff.${asked}` as const;
  return undefined;
}

/** What the plans on screen are: their venues, and what they cost and walk on average. */
function shownPlans(plans: Plan[]): Omit<PlanTweak, 'tweak'> {
  const costs = plans.flatMap((plan) => plan.estimatedCostPerPerson ?? []);
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    avoidVenueIds: [...new Set(plans.flatMap((plan) => plan.items.map((item) => item.venue.id)))],
    ...(costs.length > 0 && { shownCostPerPerson: average(costs) }),
    shownWalkingKm: average(plans.map((plan) => plan.totalDistanceKm)),
  };
}

/** The most venues the API takes to avoid. */
const MaxAvoidedVenues = 30;

function parsePreferences(value: string | undefined): NightPreferences | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as NightPreferences;
  } catch {
    return undefined;
  }
}

const styles = StyleSheet.create({
  error: {
    gap: Spacing.two,
  },
  resultsHeader: {
    gap: Spacing.two,
  },
  headingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  headingIcon: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  summaryPill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one + Spacing.half,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
});
