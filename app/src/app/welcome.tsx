import { translate, useI18n } from '@/i18n';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import { announce } from '@/hooks/use-announce';
import { useTheme } from '@/hooks/use-theme';

type Page = { icon: IconName; title: string; text: string };

export const WelcomePages: Page[] = [
  {
    icon: 'sparkles',
    get title() {
      return translate('welcome.title');
    },
    get text() {
      return translate('welcome.intro');
    },
  },
  {
    icon: 'people',
    get title() {
      return translate('welcome.friends');
    },
    get text() {
      return translate('welcome.together');
    },
  },
  {
    icon: 'moon',
    get title() {
      return translate('welcome.ready');
    },
    get text() {
      return translate('welcome.offline');
    },
  },
];

/**
 * Three short screens that explain LinkUp, shown the first time the app opens (#369). Swipe or tap Next; Skip
 * or Get started goes on to the default preferences, the onboarding's last step (#370).
 */
export default function WelcomeScreen() {
  const i18n = useI18n();
  const theme = useTheme();
  // The onboarding ends on the default preferences (#370); Skip leaves out these pages, not that.
  const toPreferences = () => router.push('/welcome-preferences');
  const { width } = useWindowDimensions();
  const scroller = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const last = page === WelcomePages.length - 1;

  function goTo(index: number) {
    setPage(index);
    scroller.current?.scrollTo({ x: index * width, animated: true });
    // Focus stays on the Next button when the page changes: say what the new page is about.
    announce(WelcomePages[index].title);
  }

  function onSwiped(event: NativeSyntheticEvent<NativeScrollEvent>) {
    setPage(Math.round(event.nativeEvent.contentOffset.x / width));
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.top}>
        {!last && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={i18n.t('welcome.skipLabel')}
            onPress={toPreferences}
            hitSlop={12}
            style={({ pressed }) => [styles.skip, { opacity: pressed ? 0.6 : 1 }]}>
            <ThemedText type="smallBold" themeColor="highlight">
              {i18n.t('welcome.skip')}
            </ThemedText>
          </Pressable>
        )}
      </View>

      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onSwiped}
        testID="welcome-pages">
        {WelcomePages.map((item, index) => (
          <View
            key={item.icon}
            style={{ width }}
            // Only the page on screen is read out.
            accessibilityElementsHidden={index !== page}
            importantForAccessibility={index === page ? 'auto' : 'no-hide-descendants'}>
            <ScrollView contentContainerStyle={styles.page}>
              <View style={[styles.art, { backgroundColor: theme.tint }]}>
                <Icon name={item.icon} size={56} color="onTint" />
              </View>
              <ThemedText type="subtitle" accessibilityRole="header" style={styles.centered}>
                {item.title}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.centered}>
                {item.text}
              </ThemedText>
            </ScrollView>
          </View>
        ))}
      </ScrollView>

      <View style={styles.bottom}>
        <View
          style={styles.dots}
          accessible
          accessibilityLabel={i18n.t('welcome.page', {
            page: page + 1,
            total: WelcomePages.length,
          })}>
          {WelcomePages.map((item, index) => (
            <View
              key={item.icon}
              style={[
                styles.dot,
                index === page
                  ? [styles.dotCurrent, { backgroundColor: theme.tint }]
                  : { backgroundColor: theme.border },
              ]}
            />
          ))}
        </View>
        {last ? (
          <Button title={i18n.t('welcome.start')} icon="sparkles" onPress={toPreferences} />
        ) : (
          <Button
            title={i18n.t('common.next')}
            trailingIcon="arrow-forward"
            onPress={() => goTo(page + 1)}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  top: {
    alignItems: 'flex-end',
    minHeight: 48,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  skip: {
    justifyContent: 'center',
    minHeight: MinTapTarget,
  },
  page: {
    alignItems: 'center',
    flexGrow: 1,
    gap: Spacing.four,
    justifyContent: 'center',
    paddingHorizontal: Spacing.five,
    paddingVertical: Spacing.three,
  },
  art: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 128,
    justifyContent: 'center',
    marginBottom: Spacing.three,
    width: 128,
  },
  centered: {
    textAlign: 'center',
  },
  bottom: {
    gap: Spacing.four,
    paddingBottom: Spacing.four,
    paddingHorizontal: Spacing.four,
  },
  dots: {
    alignSelf: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  dot: {
    borderRadius: Radius.full,
    height: 8,
    width: 8,
  },
  dotCurrent: {
    width: 24,
  },
});
