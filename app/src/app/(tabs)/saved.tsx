import { useI18n } from '@/i18n';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { listReceivedPlans } from '@/api/received-plans';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CountBadge } from '@/components/count-badge';
import { Icon, type IconName } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { AdBox } from '@/features/ads/ad-box';
import { useAuth } from '@/features/auth/auth-context';
import { useMoney } from '@/features/currency/money-context';
import { formatNightDate } from '@/features/plans/format';
import { splitByNight } from '@/features/plans/nights';
import { SummaryStrip } from '@/features/plans/plan-card';
import { PlanTabs, type PlanTab } from '@/features/plans/plan-tabs';
import { FreeSavedPlanLimit } from '@/features/plans/saved-plan-limit';
import { syncSavedPlans } from '@/features/plans/saved-plans-sync';
import { venueLabel } from '@/features/plans/sponsored-label';
import { WeatherLine, weatherText } from '@/features/plans/weather-line';
import { isTonight } from '@/features/tonight/night';
import { TonightView } from '@/features/tonight/tonight-view';
import { useNow } from '@/features/tonight/use-now';
import { useTheme } from '@/hooks/use-theme';
import { getSavedPlans, type SavedPlan } from '@/storage/saved-plans';

/**
 * My plans (#408): the plans saved on this device, shown from local storage first so it works offline (#74). When signed in, they
 * are then synced with the account, which adds plans saved on other devices (#88). On the day of a plan, Tonight mode is at the top.
 */
export default function SavedPlansScreen() {
  const i18n = useI18n();
  const { accessToken, user } = useAuth();
  const [plans, setPlans] = useState<SavedPlan[]>();
  // A free account keeps up to 20 plans (#308); the ones it holds are the synced ones.
  const freeAccount = !!accessToken && !!user && !user.isPremium;
  const inAccount = plans?.filter((plan) => plan.synced).length ?? 0;
  const accountFull = freeAccount && inAccount >= FreeSavedPlanLimit;
  const [syncFailed, setSyncFailed] = useState(false);
  // How many plans friends sent you (#207); 0 until known
  const [receivedCount, setReceivedCount] = useState(0);
  // Every 15 s, so Tonight mode's countdown keeps up.
  const now = useNow();
  // Current: tonight and the nights to come. Past: the nights that are over (#309, #409)
  const nights = useMemo(() => plans && splitByNight(plans, now), [plans, now]);
  // On the day of a plan, Tonight mode opens at the top (#407): the one starting soonest if there are two.
  const tonight = nights?.coming.find((plan) => isTonight(plan, now));
  // Kept while the screen stays open, also when the tab is shown again
  const [tab, setTab] = useState<PlanTab>('current');
  const shown = nights && (tab === 'current' ? nights.coming : nights.past);

  // Reload whenever the tab is shown, so plans saved or deleted elsewhere appear.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const controller = new AbortController();

      // Fresh from the device on every visit, unless the account's list (newer) has already arrived.
      let synced = false;
      getSavedPlans()
        .then((local) => active && !synced && setPlans(local))
        .catch((error: unknown) => {
          console.warn('Could not load saved plans', error);
          if (active) setPlans((current) => current ?? []);
        });

      if (accessToken) {
        listReceivedPlans(accessToken, controller.signal)
          .then((received) => active && setReceivedCount(received.plans.length))
          .catch((error: unknown) => {
            if (active) console.warn('Could not load the plans friends sent', error);
          });
        syncSavedPlans(accessToken, controller.signal)
          .then((merged) => {
            if (!active) return;
            synced = true;
            setPlans(merged);
            setSyncFailed(false);
          })
          .catch((error: unknown) => {
            if (!active) return;
            console.warn('Could not sync saved plans', error);
            setSyncFailed(true);
          });
      }

      return () => {
        active = false;
        controller.abort();
      };
    }, [accessToken]),
  );

  return (
    <Screen gap={Spacing.four}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <ThemedText type="subtitle" accessibilityRole="header">
            {i18n.t('navigation.saved')}
          </ThemedText>
          {plans !== undefined && plans.length > 0 && (
            <CountBadge
              count={plans.length}
              label={i18n.t('common.plans', { count: plans.length })}
            />
          )}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('saved.intro')}
        </ThemedText>
        {freeAccount && plans !== undefined && (
          <ThemedText type="caption" themeColor="textSecondary">
            {i18n.t('saved.quota', {
              used: Math.min(inAccount, FreeSavedPlanLimit),
              limit: FreeSavedPlanLimit,
            })}
          </ThemedText>
        )}
      </View>
      {tonight && (
        <View style={styles.tonight} accessibilityLabel={i18n.t('navigation.tonightMode')}>
          <View style={styles.tonightTitle}>
            <Icon name="moon-outline" size={20} color="highlight" />
            <ThemedText type="heading" accessibilityRole="header">
              {i18n.t('navigation.tonight')}
            </ThemedText>
          </View>
          <TonightView plan={tonight} now={now} />
        </View>
      )}
      {accountFull && (
        <>
          <Notice icon="bookmark-outline" tone="highlight">
            {i18n.t('saved.full', { value: FreeSavedPlanLimit })}
          </Notice>
          <Button
            title={i18n.t('common.upgrade')}
            icon="star-outline"
            variant="secondary"
            accessibilityHint={i18n.t('common.upgradeHint')}
            onPress={() => router.navigate('/account')}
          />
        </>
      )}

      {accessToken && receivedCount > 0 && (
        <Button
          title={i18n.t('saved.received', { value: receivedCount })}
          icon="paper-plane-outline"
          accessibilityHint={i18n.t('saved.receivedHint')}
          onPress={() => router.push('/received-plans')}
        />
      )}
      {syncFailed && (
        <Notice icon="cloud-offline-outline" tone="highlight">
          {i18n.t('saved.offline')}
        </Notice>
      )}
      {nights && shown && (
        <>
          <PlanTabs
            selected={tab}
            counts={{ current: nights.coming.length, past: nights.past.length }}
            onSelect={setTab}
          />
          {shown.length === 0 ? (
            <EmptyTab tab={tab} nothingSaved={plans?.length === 0} />
          ) : (
            <View style={styles.list}>
              {shown.map((plan) => (
                <SavedPlanRow key={plan.id} plan={plan} past={tab === 'past'} />
              ))}
              <AdBox />
            </View>
          )}
        </>
      )}
      {plans !== undefined && !accessToken && (
        <Card style={styles.login}>
          <View style={styles.loginText}>
            <Icon name="cloud-upload-outline" size={22} color="highlight" />
            <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
              {i18n.t('saved.syncHint')}
            </ThemedText>
          </View>
          <Button
            title={i18n.t('account.login')}
            icon="log-in-outline"
            variant="secondary"
            onPress={() => router.push('/login')}
          />
        </Card>
      )}
    </Screen>
  );
}

/**
 * What a tab says when it has no plans. Current points to planning a night; when nothing is saved at all, it also
 * explains how saving works. Past says what will appear there.
 */
function EmptyTab({ tab, nothingSaved }: { tab: PlanTab; nothingSaved: boolean }) {
  const i18n = useI18n();
  const theme = useTheme();
  const current = tab === 'current';
  const title = current
    ? nothingSaved
      ? i18n.t('saved.empty')
      : i18n.t('saved.noUpcoming')
    : i18n.t('saved.noPast');
  const text = current
    ? nothingSaved
      ? i18n.t('saved.emptyHint')
      : i18n.t('saved.upcomingHint')
    : i18n.t('saved.pastHint');

  return (
    <Card style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: theme.backgroundSelected }]}>
        <Icon name={current ? 'bookmark' : 'time-outline'} size={28} color="highlight" />
      </View>
      <ThemedText type="heading" accessibilityRole="header">
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {text}
      </ThemedText>
      {current && (
        <Button
          title={i18n.t('saved.planNight')}
          icon="sparkles"
          onPress={() => router.navigate('/')}
          style={styles.emptyButton}
        />
      )}
    </Card>
  );
}

/** A short message with an icon, e.g. that the account could not be reached. */
function Notice({
  icon,
  tone,
  children,
}: {
  icon: IconName;
  tone: 'highlight' | 'danger';
  children: string;
}) {
  const theme = useTheme();

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: theme.inputFill, borderColor: theme.border }]}>
      <Icon name={icon} size={18} color={tone} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
        {children}
      </ThemedText>
    </View>
  );
}

/** `past` dims the card a little, so nights that are over sit back behind the coming ones. */
function SavedPlanRow({ plan, past = false }: { plan: SavedPlan; past?: boolean }) {
  const i18n = useI18n();
  const theme = useTheme();
  const { format } = useMoney();
  const { locale } = useI18n();
  const night = plan.items[0] ? formatNightDate(plan.items[0].startTime, locale) : undefined;
  const route = plan.items.map((item) => venueLabel(item.venue)).join('  →  ');
  const hasPromotion = plan.items.some((item) => item.venue.isPromoted === true);
  // The whole card is one button, so its name carries what the card shows: the day, the stops in order (not the
  // arrows, which a reader would speak), the price and the weather.
  const label = [
    i18n.t('saved.open', { value: plan.title }),
    night,
    plan.items.map((item) => venueLabel(item.venue)).join(i18n.t('access.then')),
    plan.estimatedCostPerPerson == null
      ? i18n.t('common.priceUnknown')
      : i18n.t('saved.estimate', { value: format(plan.estimatedCostPerPerson) }),
    plan.weatherSummary ? weatherText(plan.weatherSummary) : undefined,
  ]
    .filter((part) => part)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push({ pathname: '/saved-plan/[id]', params: { id: plan.id } })}
      style={({ pressed }) => ({ opacity: (pressed ? 0.85 : 1) * (past ? 0.75 : 1) })}>
      <Card style={styles.row}>
        {/* The same coral edge as on the results, so a saved plan looks like the plan it was. */}
        {!past && <View style={[styles.accent, { backgroundColor: theme.tint }]} />}
        <View style={styles.rowTop}>
          {night ? (
            <View style={[styles.datePill, { backgroundColor: theme.inputFill }]}>
              <Icon name="calendar-outline" size={14} color="highlight" />
              <ThemedText type="label" style={{ color: theme.highlight }}>
                {night}
              </ThemedText>
            </View>
          ) : (
            <View />
          )}
          <Icon name="chevron-forward" size={20} color="textSecondary" />
        </View>
        <ThemedText type="heading">{plan.title}</ThemedText>
        <WeatherLine plan={plan} />
        {route !== '' && (
          <ThemedText
            type="small"
            themeColor="textSecondary"
            numberOfLines={hasPromotion ? undefined : 2}>
            {route}
          </ThemedText>
        )}
        <SummaryStrip plan={plan} />
        <View style={styles.price}>
          <Icon name="cash-outline" size={16} color="accent" />
          <ThemedText type="label" style={{ color: theme.accent }}>
            {plan.estimatedCostPerPerson == null
              ? i18n.t('common.priceUnknown')
              : i18n.t('saved.estimate', { value: format(plan.estimatedCostPerPerson) })}
          </ThemedText>
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.one,
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  list: {
    gap: Spacing.three,
  },
  tonight: {
    gap: Spacing.three,
  },
  tonightTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  centered: {
    textAlign: 'center',
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  emptyIcon: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 64,
    justifyContent: 'center',
    marginBottom: Spacing.one,
    width: 64,
  },
  emptyButton: {
    alignSelf: 'stretch',
    marginTop: Spacing.two,
  },
  notice: {
    alignItems: 'center',
    borderRadius: Radius.default,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  login: {
    gap: Spacing.three,
  },
  loginText: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  row: {
    gap: Spacing.two,
    overflow: 'hidden',
  },
  accent: {
    height: 4,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  rowTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.one,
  },
  datePill: {
    alignItems: 'center',
    borderRadius: Radius.full,
    flexDirection: 'row',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  price: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
});
