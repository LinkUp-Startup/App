import { LocalizationProvider, useI18n } from '@/i18n';
import { BigShoulders_800ExtraBold, BigShoulders_900Black } from '@expo-google-fonts/big-shoulders';
import {
  Figtree_400Regular,
  Figtree_500Medium,
  Figtree_600SemiBold,
  Figtree_700Bold,
} from '@expo-google-fonts/figtree';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Colors, FontFamily } from '@/constants/theme';
import { ColorSchemeProvider } from '@/features/appearance/color-scheme-context';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { MoneyProvider } from '@/features/currency/money-context';
import { useGroupRatingAlerts } from '@/features/groups/use-group-rating-alerts';
import { initSentry, wrapRoot } from '@/features/monitoring/sentry';
import { useSyncSavedPlans } from '@/features/plans/use-sync-saved-plans';
import { useOpenReminders } from '@/features/tonight/use-open-reminders';
import { useWelcome, WelcomeProvider } from '@/features/welcome/welcome-context';
import { useTheme } from '@/hooks/use-theme';

// Rejects if the splash screen was already hidden (e.g. after a fast refresh); safe to ignore.
SplashScreen.preventAutoHideAsync().catch(() => {});

const sentryOn = initSentry();

function RootLayout() {
  return (
    <LocalizationProvider>
      <ColorSchemeProvider>
        <ThemedRoot />
      </ColorSchemeProvider>
    </LocalizationProvider>
  );
}

// Wrapped so crashes during rendering are reported too.
export default sentryOn ? wrapRoot(RootLayout) : RootLayout;

function ThemedRoot() {
  const colors = useTheme();
  const dark = colors === Colors.dark;
  const base = dark ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.tint,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <AuthProvider>
        {/* Prices in the account's currency (#317); needs the account, so inside AuthProvider. */}
        <MoneyProvider>
          <WelcomeProvider>
            <RootNavigator />
          </WelcomeProvider>
        </MoneyProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function RootNavigator() {
  const i18n = useI18n();
  const { status, accessToken } = useAuth();
  const colors = useTheme();
  const { seen: welcomeSeen } = useWelcome();
  useSyncSavedPlans(accessToken);
  useOpenReminders();
  useGroupRatingAlerts(accessToken);

  // A font that fails to load falls back to the system font, so errors never block the app.
  const [fontsLoaded, fontError] = useFonts({
    [FontFamily.display]: BigShoulders_900Black,
    [FontFamily.headline]: BigShoulders_800ExtraBold,
    [FontFamily.headlineSemi]: Figtree_700Bold,
    [FontFamily.body]: Figtree_400Regular,
    [FontFamily.bodyMedium]: Figtree_500Medium,
    [FontFamily.bodySemi]: Figtree_600SemiBold,
  });
  const fontsReady = fontsLoaded || fontError !== null;

  // Keep the splash screen up until the saved session, the fonts and whether the welcome was seen have been read,
  // so a signed-in user never sees the app flash as a guest first, text never swaps fonts under the user's eyes,
  // and a first launch doesn't flash the app before the welcome.
  const welcomeKnown = welcomeSeen !== undefined;
  useEffect(() => {
    if (status === 'ready' && fontsReady && welcomeKnown) SplashScreen.hideAsync().catch(() => {});
  }, [status, fontsReady, welcomeKnown]);

  if (!fontsReady || !welcomeKnown) return null;

  return (
    // Without a back title iOS shows the previous route's name, which for the tabs is "(tabs)".
    <Stack
      screenOptions={{
        headerBackTitle: i18n.t('navigation.back'),
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: FontFamily.display, fontSize: 22 },
      }}>
      {/* The first time the app opens, the welcome screens (#369) are the only screen; afterwards, never again. */}
      <Stack.Protected guard={!welcomeSeen}>
        <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
        {/* Then the default preferences (#370), which can be skipped */}
        <Stack.Screen
          name="welcome-preferences"
          options={{ title: i18n.t('navigation.preferences') }}
        />
      </Stack.Protected>
      <Stack.Protected guard={welcomeSeen}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="plans" options={{ title: i18n.t('navigation.results') }} />
        <Stack.Screen name="saved-plan/[id]" options={{ title: i18n.t('navigation.savedPlan') }} />
        <Stack.Screen name="tonight/[id]" options={{ title: i18n.t('navigation.tonight') }} />
        <Stack.Screen name="shared-plan" options={{ title: i18n.t('navigation.shared') }} />
        <Stack.Screen name="login" options={{ title: i18n.t('account.login') }} />
        <Stack.Screen name="register" options={{ title: i18n.t('account.register') }} />
        <Stack.Screen name="my-friends" options={{ title: i18n.t('account.friends') }} />
        <Stack.Screen name="friends" options={{ title: i18n.t('navigation.addFriends') }} />
        <Stack.Screen name="groups" options={{ title: i18n.t('account.groups') }} />
        <Stack.Screen name="new-group" options={{ title: i18n.t('navigation.newGroup') }} />
        <Stack.Screen name="group/[id]" options={{ title: i18n.t('navigation.group') }} />
        <Stack.Screen name="group-plan" options={{ title: i18n.t('navigation.groupPlan') }} />
        <Stack.Screen name="group-vote" options={{ title: i18n.t('navigation.vote') }} />
        <Stack.Screen
          name="add-group-members"
          options={{ title: i18n.t('navigation.addFriends') }}
        />
        <Stack.Screen name="received-plans" options={{ title: i18n.t('navigation.inbox') }} />
        <Stack.Screen name="default-preferences" options={{ title: i18n.t('account.defaults') }} />
        <Stack.Screen name="currency" options={{ title: i18n.t('account.currency') }} />
      </Stack.Protected>
    </Stack>
  );
}
