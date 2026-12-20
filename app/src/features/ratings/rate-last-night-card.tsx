import { useI18n } from '@/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { SponsoredLabel } from '@/features/plans/sponsored-label';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { activityName, formatNightDate } from '@/features/plans/format';
import { allRated } from '@/features/ratings/last-night';
import { useLastNight } from '@/features/ratings/use-last-night';
import { useAnnounce } from '@/hooks/use-announce';
import { useTheme } from '@/hooks/use-theme';
import type { PlanItem } from '@/types/api';

/** How long "Thanks!" stays on the screen before the card flies away. */
export const ThanksMs = 1200;
/** How long the card takes to fly up and off the screen. */
export const SwooshMs = 450;
/** The same, shortened to a quick fade for people who have reduced motion turned on. */
const ReducedSwooshMs = 150;

type LastNight = NonNullable<ReturnType<typeof useLastNight>['night']>;

/**
 * "How was last night?" on top of the home screen (#339): a thumbs up or down for each stop of the plan from the
 * night before, so the next plans fit what the person liked. Shown only to a signed-in person with a recent night
 * that is not fully rated and not dismissed; every stop can be skipped. It covers the screen with a dimmed backdrop,
 * says thanks once every stop is rated (or "Not now" is pressed) and then swooshes up out of the way.
 */
export function RateLastNightCard() {
  const { accessToken } = useAuth();
  const { night, error, rate, dismiss } = useLastNight(accessToken);
  if (!night) return null;
  // Keyed by the plan, so every night starts with a fresh card.
  return (
    <NightOverlay key={night.plan.id} night={night} error={error} rate={rate} dismiss={dismiss} />
  );
}

type NightOverlayProps = {
  night: LastNight;
  error: string | undefined;
  rate: (position: number, liked: boolean) => Promise<void>;
  dismiss: () => Promise<void>;
};

function NightOverlay({ night, error, rate, dismiss }: NightOverlayProps) {
  const i18n = useI18n();
  const { plan, ratings } = night;
  const { height } = useWindowDimensions();
  const [skipped, setSkipped] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  // The height of the questions, to make the card a third smaller for the thanks.
  const [questionsHeight, setQuestionsHeight] = useState<number>();
  // 0 while the card is shown, 1 once it is gone.
  const [gone] = useState(() => new Animated.Value(0));
  const thanks = skipped || allRated(plan, ratings);
  const firstStop = plan.items[0];
  // The questions are hidden when the thanks shows, and a live region speaks on Android only.
  useAnnounce(thanks ? i18n.t('feedback.thanks') : undefined);

  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current) setReduceMotion(enabled);
    });
    return () => {
      current = false;
    };
  }, []);

  // Thanks, then away. Rating another stop within the wait starts the wait over.
  useEffect(() => {
    if (!thanks) return;
    const timer = setTimeout(() => setLeaving(true), ThanksMs);
    return () => clearTimeout(timer);
  }, [thanks, ratings]);

  // The latest dismiss, so the swoosh isn't restarted whenever the card's data changes.
  const dismissRef = useRef(dismiss);
  useEffect(() => {
    dismissRef.current = dismiss;
  }, [dismiss]);

  useEffect(() => {
    if (!leaving) return;
    const duration = reduceMotion ? ReducedSwooshMs : SwooshMs;
    const swoosh = Animated.timing(gone, {
      toValue: 1,
      duration,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    swoosh.start();
    // Removed on a timer, not when the animation reports it is done: that doesn't happen if it is interrupted.
    const timer = setTimeout(() => void dismissRef.current(), duration);
    return () => {
      swoosh.stop();
      clearTimeout(timer);
    };
  }, [leaving, reduceMotion, gone]);

  const cardStyle = {
    opacity: gone.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
    transform: [
      {
        translateY: reduceMotion
          ? 0
          : gone.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }),
      },
    ],
  };
  const backdropStyle = { opacity: gone.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) };

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => setSkipped(true)}>
      <Animated.View style={[styles.backdrop, backdropStyle]} pointerEvents="none" />
      <View style={styles.center} pointerEvents={leaving ? 'none' : 'box-none'}>
        {/* A reader on an iPhone stays inside the card instead of moving on to the screen behind it. */}
        <Animated.View style={[styles.sheet, cardStyle]} accessibilityViewIsModal>
          <Card accessibilityLabel={i18n.t('feedback.rate')} style={styles.fit}>
            {/* Stays in place after the thanks, only unseen, so the card keeps its size. */}
            <View
              style={[
                styles.content,
                thanks && styles.unseen,
                thanks && questionsHeight !== undefined && { height: (questionsHeight * 2) / 3 },
              ]}
              onLayout={(event) => {
                if (!thanks) setQuestionsHeight(event.nativeEvent.layout.height);
              }}
              pointerEvents={thanks ? 'none' : 'auto'}
              accessibilityElementsHidden={thanks}
              importantForAccessibility={thanks ? 'no-hide-descendants' : 'auto'}>
              <ThemedText type="small" themeColor="textSecondary">
                {firstStop ? `${plan.title} · ${formatNightDate(firstStop.startTime)}` : plan.title}
              </ThemedText>
              <ThemedText type="subtitle" accessibilityRole="header">
                {i18n.t('feedback.question')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {i18n.t('feedback.hint')}
              </ThemedText>

              <ScrollView style={styles.stopsScroll} contentContainerStyle={styles.stops}>
                {plan.items.map((item, position) => (
                  <StopRow
                    key={`${item.venue.id}-${item.startTime}`}
                    item={item}
                    liked={ratings[position]}
                    onRate={(liked) => void rate(position, liked)}
                  />
                ))}
              </ScrollView>

              {error && <ErrorNote>{error}</ErrorNote>}
              <Button
                title={i18n.t('feedback.later')}
                variant="secondary"
                accessibilityHint={i18n.t('feedback.hide')}
                onPress={() => setSkipped(true)}
              />
              {error && !thanks && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={i18n.t('common.close')}
                  hitSlop={Spacing.three}
                  onPress={() => setLeaving(true)}
                  style={styles.close}>
                  <Icon name="close" size={20} color="textSecondary" />
                </Pressable>
              )}
            </View>

            {thanks && (
              <View style={styles.thanks} accessibilityLiveRegion="polite">
                <Icon name="checkmark-circle" size={56} color="tint" />
                <ThemedText type="subtitle" accessibilityRole="header">
                  {i18n.t('feedback.thanks')}
                </ThemedText>
              </View>
            )}
          </Card>
        </Animated.View>
      </View>
    </Modal>
  );
}

type StopRowProps = {
  item: PlanItem;
  /** True for a like, false for a dislike, undefined while the stop isn't rated. */
  liked: boolean | undefined;
  onRate: (liked: boolean) => void;
};

function StopRow({ item, liked, onRate }: StopRowProps) {
  const i18n = useI18n();
  const { name, category } = item.venue;
  return (
    <View style={styles.row}>
      <View style={styles.stopName}>
        <ThemedText type="smallBold">{name}</ThemedText>
        <SponsoredLabel venue={item.venue} />
        <ThemedText type="caption" themeColor="textSecondary">
          {activityName(category)}
        </ThemedText>
      </View>
      <ThumbButton
        up
        label={i18n.t('feedback.like', { value: name })}
        selected={liked === true}
        onPress={() => onRate(true)}
      />
      <ThumbButton
        up={false}
        label={i18n.t('feedback.dislike', { value: name })}
        selected={liked === false}
        onPress={() => onRate(false)}
      />
    </View>
  );
}

type ThumbButtonProps = {
  up: boolean;
  label: string;
  selected: boolean;
  onPress: () => void;
};

function ThumbButton({ up, label, selected, onPress }: ThumbButtonProps) {
  const theme = useTheme();
  const glyph = up ? 'thumbs-up' : 'thumbs-down';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.thumb,
        {
          backgroundColor: selected ? theme.backgroundSelected : 'transparent',
          borderColor: selected ? theme.tint : theme.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <Icon
        name={selected ? glyph : `${glyph}-outline`}
        size={22}
        color={selected ? 'tint' : 'text'}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  center: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    justifyContent: 'center',
    padding: Spacing.three,
  },
  sheet: {
    alignSelf: 'center',
    maxHeight: '85%',
    maxWidth: 480,
    width: '100%',
  },
  // Each level shrinks to the sheet's maximum height, so with larger text the list of stops scrolls and the
  // buttons below it stay on the screen. Without this the card grew past the screen.
  fit: {
    flexShrink: 1,
  },
  content: {
    flexShrink: 1,
    gap: Spacing.two,
  },
  unseen: {
    opacity: 0,
    overflow: 'hidden',
  },
  thanks: {
    alignItems: 'center',
    bottom: 0,
    gap: Spacing.two,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  close: {
    position: 'absolute',
    right: Spacing.three,
    top: Spacing.three,
  },
  stopsScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  stops: {
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stopName: {
    flex: 1,
    gap: 2,
  },
  thumb: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 1,
    height: MinTapTarget,
    justifyContent: 'center',
    width: MinTapTarget,
  },
});
