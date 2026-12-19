import { useI18n } from '@/i18n';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type LayoutRectangle,
} from 'react-native';

import { CountBadge } from '@/components/count-badge';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type PlanTab = 'current' | 'past';

const Tabs: PlanTab[] = ['current', 'past'];

/** How long the highlight takes to slide from one tab to the other. */
export const SlideMs = 250;

type PlanTabsProps = {
  selected: PlanTab;
  /** How many plans each tab holds, shown in a round badge beside its name. */
  counts: Record<PlanTab, number>;
  onSelect: (tab: PlanTab) => void;
};

/**
 * Current or Past plans in My plans (#409) and in a group: two tabs side by side. One highlight sits behind the selected tab and
 * slides sideways to the other when you switch. With reduce motion on, it just moves.
 */
export function PlanTabs({ selected, counts, onSelect }: PlanTabsProps) {
  const i18n = useI18n();
  const theme = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  // Where each tab is, once laid out; the highlight slides between them
  const [layouts, setLayouts] = useState<Partial<Record<PlanTab, LayoutRectangle>>>({});
  // 0 under Current, 1 under Past, in between while it slides
  const [position] = useState(() => new Animated.Value(Tabs.indexOf(selected)));

  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current) setReduceMotion(enabled);
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    const target = Tabs.indexOf(selected);
    if (reduceMotion) {
      position.setValue(target);
      return;
    }
    // From wherever the highlight is, so switching again mid-slide carries on smoothly. Run in JS: it is one small
    // highlight for a quarter of a second.
    const slide = Animated.timing(position, {
      toValue: target,
      duration: SlideMs,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    });
    slide.start();
    return () => slide.stop();
  }, [selected, reduceMotion, position]);

  const { current: first, past: second } = layouts;

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.tabs, { backgroundColor: theme.inputFill, borderColor: theme.border }]}>
      {first && second && (
        <Animated.View
          testID="tab-highlight"
          pointerEvents="none"
          style={[
            styles.highlight,
            {
              backgroundColor: theme.tint,
              top: first.y,
              height: first.height,
              width: first.width,
              transform: [
                {
                  translateX: position.interpolate({
                    inputRange: [0, 1],
                    outputRange: [first.x, second.x],
                  }),
                },
              ],
            },
          ]}
        />
      )}
      {Tabs.map((tab) => {
        const isSelected = tab === selected;
        const count = counts[tab];
        const label = i18n.t('savedTabs.' + tab);
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityLabel={`${label}, ${i18n.t('common.plans', { count: count })}`}
            accessibilityState={{ selected: isSelected }}
            onPress={() => onSelect(tab)}
            onLayout={(event) => {
              const layout = event.nativeEvent.layout;
              setLayouts((all) => ({ ...all, [tab]: layout }));
            }}
            style={({ pressed }) => [
              styles.tab,
              // Until the tabs are laid out there is no highlight to slide: fill the selected one instead.
              isSelected && !(first && second) && { backgroundColor: theme.tint },
              { opacity: pressed ? 0.8 : 1 },
            ]}>
            <ThemedText
              type="smallBold"
              style={{ flexShrink: 1, color: isSelected ? theme.onTint : theme.textSecondary }}>
              {label}
            </ThemedText>
            <CountBadge count={count} inverted={isSelected} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    borderRadius: Radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.one,
    padding: Spacing.one,
  },
  highlight: {
    borderRadius: Radius.full,
    left: 0,
    position: 'absolute',
  },
  tab: {
    alignItems: 'center',
    borderRadius: Radius.full,
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: MinTapTarget,
  },
});
