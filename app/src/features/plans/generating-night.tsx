import { english, useI18n } from '@/i18n';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Activity } from '@/types/api';

export const ActivityIcons: Record<Activity, IconName> = {
  dinner: 'restaurant-outline',
  drinks: 'wine-outline',
  club: 'disc-outline',
  concert: 'musical-notes-outline',
  cinema: 'film-outline',
  games: 'game-controller-outline',
  outdoor: 'leaf-outline',
};

/** What the planner is doing, one line at a time. */
const StepKeys = [
  'generating.budget',
  'generating.hours',
  'generating.route',
  'generating.weather',
  'generating.order',
];
export const Steps = StepKeys.map((key) => english.t(key));
export const StepMs = 2500;
/** How long each stop takes to light up. */
export const StopMs = 700;
/** At most this many stops are drawn, as a plan has 2-3. */
const MaxStops = 3;
const Fallback: Activity[] = ['dinner', 'drinks', 'club'];

/**
 * While the AI puts plans together (#413): the activities you picked as stops on a route that light up one after another,
 * and a line saying what is being worked on. Without motion when reduce motion is on.
 */
export function GeneratingNight({ activities }: { activities: Activity[] }) {
  const i18n = useI18n();
  const stops = useMemo(
    () => (activities.length > 0 ? activities : Fallback).slice(0, MaxStops),
    [activities],
  );
  const [step, setStep] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const timer = setInterval(() => setStep((current) => (current + 1) % Steps.length), StepMs);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (!active) return;
      if (reduceMotion) {
        progress.setValue(stops.length);
        return;
      }
      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: stops.length,
            duration: stops.length * StopMs,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
          Animated.delay(StopMs),
        ]),
      );
      animation.start();
    });
    return () => {
      active = false;
      animation?.stop();
    };
  }, [progress, stops.length]);

  return (
    <View style={styles.container}>
      <View
        style={styles.route}
        testID="generating-route"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {stops.map((activity, index) => (
          <Fragment key={activity}>
            {index > 0 && <Connector progress={progress} index={index} />}
            <Stop activity={activity} progress={progress} index={index} />
          </Fragment>
        ))}
      </View>
      <View style={styles.text} accessibilityLiveRegion="polite">
        <ThemedText type="smallBold">{i18n.t('generating.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('groupPlan.wait')}
        </ThemedText>
      </View>
      {/* Not a live region: read out every few seconds, it would only get in the way. */}
      <ThemedText type="caption" themeColor="highlight" testID="generating-step">
        {i18n.t(StepKeys[step])}
      </ThemedText>
    </View>
  );
}

/** A stop lights up and pops when its turn comes, then stays lit until the route starts over. */
function Stop({
  activity,
  progress,
  index,
}: {
  activity: Activity;
  progress: Animated.Value;
  index: number;
}) {
  const theme = useTheme();
  const opacity = progress.interpolate({
    inputRange: [index, index + 0.3],
    outputRange: [0.35, 1],
    extrapolate: 'clamp',
  });
  const scale = progress.interpolate({
    inputRange: [index, index + 0.15, index + 0.3],
    outputRange: [1, 1.18, 1],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      testID={`generating-stop-${activity}`}
      style={[styles.stop, { backgroundColor: theme.tint, opacity, transform: [{ scale }] }]}>
      <Icon name={ActivityIcons[activity]} size={26} color="onTint" />
    </Animated.View>
  );
}

/** The dotted way to the next stop, filling in on the way there. */
function Connector({ progress, index }: { progress: Animated.Value; index: number }) {
  const theme = useTheme();

  return (
    <View style={styles.connector}>
      {[0, 1, 2].map((dot) => (
        <Animated.View
          key={dot}
          style={[
            styles.dot,
            {
              backgroundColor: theme.highlight,
              opacity: progress.interpolate({
                inputRange: [index - 0.7 + dot * 0.2, index - 0.5 + dot * 0.2],
                outputRange: [0.2, 1],
                extrapolate: 'clamp',
              }),
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.five,
  },
  route: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  stop: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  connector: {
    flexDirection: 'row',
    gap: 5,
  },
  dot: {
    borderRadius: Radius.full,
    height: 6,
    width: 6,
  },
  text: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
