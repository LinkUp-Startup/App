import { useI18n } from '@/i18n';
import { StyleSheet, Switch, View } from 'react-native';

import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useColorSchemeChoice } from '@/features/appearance/color-scheme-context';
import { useTheme } from '@/hooks/use-theme';

/** Dark or light mode for the app, kept on this phone. */
export function DarkModeSwitch() {
  const i18n = useI18n();
  const theme = useTheme();
  const { colorScheme, setColorScheme } = useColorSchemeChoice();
  const dark = colorScheme === 'dark';

  return (
    <Card style={styles.row}>
      <View style={[styles.icon, { backgroundColor: theme.inputFill }]}>
        <Icon name={dark ? 'moon-outline' : 'sunny-outline'} size={22} color="highlight" />
      </View>
      {/* The switch has the name and the description as its hint; the text is for the eyes only. */}
      <View
        style={styles.text}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <ThemedText type="smallBold">{i18n.t('appearance.dark')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {dark ? i18n.t('appearance.darkHint') : i18n.t('appearance.lightHint')}
        </ThemedText>
      </View>
      <Switch
        accessibilityLabel={i18n.t('appearance.dark')}
        accessibilityHint={dark ? i18n.t('appearance.darkHint') : i18n.t('appearance.lightHint')}
        value={dark}
        onValueChange={(on) => setColorScheme(on ? 'dark' : 'light')}
        trackColor={{ false: theme.textSecondary, true: theme.tint }}
        thumbColor={theme.text}
        ios_backgroundColor={theme.textSecondary}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: Spacing.three },
  icon: {
    alignItems: 'center',
    borderRadius: Radius.md,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  text: { flex: 1, gap: 2 },
});
