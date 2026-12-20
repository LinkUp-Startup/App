import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { FontFamily, Fonts, ThemeColor, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?:
    | 'default'
    | 'title'
    | 'headline'
    | 'small'
    | 'smallBold'
    | 'subtitle'
    | 'label'
    | 'caption'
    | 'micro'
    | 'heading'
    | 'value'
    | 'link'
    | 'linkPrimary'
    | 'code';
  themeColor?: ThemeColor;
};

/**
 * How far a type may grow with the system font size. The poster capitals are large to begin with: at the largest
 * setting a 48 px title would be 150 px and push everything else off the screen. The small labels sit in badges,
 * pills and buttons of a fixed shape. Text people read, such as the body, hints and errors, is never capped.
 */
const MaxFontScale: Partial<Record<NonNullable<ThemedTextProps['type']>, number>> = {
  title: 1.3,
  subtitle: 1.3,
  headline: 1.3,
  label: 1.6,
  micro: 1.6,
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();

  return (
    <Text
      maxFontSizeMultiplier={MaxFontScale[type]}
      style={[
        { color: theme[themeColor ?? (type === 'linkPrimary' ? 'tint' : 'text')] },
        type === 'default' && styles.default,
        type === 'title' && styles.title,
        type === 'headline' && styles.headline,
        type === 'small' && styles.small,
        type === 'smallBold' && styles.smallBold,
        type === 'subtitle' && styles.subtitle,
        type === 'label' && styles.label,
        type === 'caption' && styles.caption,
        type === 'micro' && styles.micro,
        type === 'heading' && styles.heading,
        type === 'value' && styles.value,
        type === 'link' && styles.link,
        type === 'linkPrimary' && styles.linkPrimary,
        type === 'code' && styles.code,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  default: Type.bodyLg,
  title: Type.display,
  subtitle: Type.headlineLg,
  headline: Type.headlineMd,
  small: Type.bodyMd,
  smallBold: Type.labelLg,
  label: Type.labelMd,
  caption: Type.bodySm,
  // The design's smallest label: 10px, for hints and units.
  micro: Type.labelSm,
  // 18px section and card titles.
  heading: Type.headlineSm,
  // 18px bold figures: a budget, a group size, a time.
  value: { fontFamily: FontFamily.headline, fontSize: 18, lineHeight: 24 },
  link: {
    ...Type.bodyMd,
    lineHeight: 30,
  },
  linkPrimary: {
    ...Type.labelLg,
    lineHeight: 30,
  },
  code: {
    fontFamily: Fonts.mono,
    fontWeight: Platform.select({ android: 700 }) ?? 500,
    fontSize: 12,
  },
});
