import { useI18n } from '@/i18n';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-context';
import { DefaultPreferencesEditor } from '@/features/preferences/default-preferences-editor';
import { useWelcome } from '@/features/welcome/welcome-context';

/**
 * The last step of the onboarding (#370): the default preferences, after the welcome screens. Saving or skipping
 * ends the onboarding, and the app opens.
 */
export default function WelcomePreferencesScreen() {
  const i18n = useI18n();
  const { user, accessToken, status } = useAuth();
  const { finish } = useWelcome();
  if (status === 'loading')
    return (
      <Screen edges={[]}>
        <ThemedText>{i18n.t('common.loadingPreferences')}</ThemedText>
      </Screen>
    );
  return (
    <DefaultPreferencesEditor
      key={`${user?.id ?? 'guest'}:${accessToken}`}
      accessToken={accessToken}
      onboarding={{ onDone: finish }}
    />
  );
}
