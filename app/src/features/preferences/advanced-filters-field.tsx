import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ChipGroup } from '@/components/form/chip-group';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import {
  DietLabels,
  hasFilters,
  PriceLevelLabels,
  SettingLabels,
  type Diet,
  type FormFilters,
  type PriceLevel,
} from '@/features/preferences/form';
import { useTheme } from '@/hooks/use-theme';

const Diets = Object.keys(DietLabels) as Diet[];
const Accessibility = { wheelchairAccessible: 'Wheelchair accessible' } as const;

type AdvancedFiltersFieldProps = {
  value: FormFilters;
  onChange: (filters: FormFilters) => void;
  /** Free accounts and guests see the section locked, with a way to premium. */
  isPremium: boolean;
  /** A guest is asked to log in first; premium is bought on the Account tab. */
  signedIn: boolean;
};

/**
 * Advanced filters in the plan form (#305): price level, indoor or outdoor, dietary options and wheelchair access.
 * The server only uses venues known to match (docs/advanced-filters.md). Premium only: everyone else sees what the
 * filters are, marked premium.
 */
export function AdvancedFiltersField({
  value,
  onChange,
  isPremium,
  signedIn,
}: AdvancedFiltersFieldProps) {
  const theme = useTheme();
  // Folded away like the notes, unless a filter is already on.
  const [open, setOpen] = useState(hasFilters(value));
  const showFilters = isPremium && (open || hasFilters(value));
  const set = (next: Partial<FormFilters>) => onChange({ ...value, ...next });

  const header = (
    <View style={styles.title}>
      <Icon name="funnel-outline" size={18} color="tint" />
      <ThemedText type="smallBold" style={styles.titleText}>
        Advanced filters
      </ThemedText>
      <View style={[styles.badge, { backgroundColor: theme.inputFill }]}>
        <Icon name="star" size={12} color="highlight" />
        <ThemedText type="micro" style={{ color: theme.highlight }}>
          Premium
        </ThemedText>
      </View>
    </View>
  );

  if (!isPremium) {
    return (
      <Card>
        {header}
        <ThemedText type="small" themeColor="textSecondary">
          Only get places that fit: price level, indoor or outdoor, vegetarian, vegan or gluten-free
          options, and wheelchair access.
        </ThemedText>
        <Button
          title={signedIn ? 'Go premium' : 'Log in to go premium'}
          icon="star-outline"
          variant="secondary"
          accessibilityHint="Opens your account, where you can get premium"
          onPress={() => router.navigate(signedIn ? '/account' : '/login')}
        />
      </Card>
    );
  }

  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Advanced filters"
        accessibilityState={{ expanded: showFilters }}
        onPress={() => setOpen(!showFilters)}
        style={styles.collapsible}>
        {header}
        <Icon name={showFilters ? 'chevron-up' : 'chevron-down'} size={20} color="textSecondary" />
      </Pressable>
      {showFilters && (
        <>
          <ThemedText type="caption" themeColor="textSecondary">
            Only places known to match are used, so fewer plans may fit.
          </ThemedText>

          <FilterGroup title="Max price level">
            <ChipGroup
              options={PriceLevelLabels}
              selected={value.maxPriceLevel ? [`${value.maxPriceLevel}`] : []}
              onToggle={(level) => {
                const picked = Number(level) as PriceLevel;
                set({ maxPriceLevel: value.maxPriceLevel === picked ? undefined : picked });
              }}
            />
          </FilterGroup>

          <FilterGroup title="Indoor or outdoor">
            <ChipGroup
              options={SettingLabels}
              selected={value.setting ? [value.setting] : []}
              onToggle={(setting) =>
                set({ setting: value.setting === setting ? undefined : setting })
              }
            />
          </FilterGroup>

          <FilterGroup title="Dietary options">
            <ChipGroup
              options={DietLabels}
              selected={Diets.filter((diet) => value[diet])}
              onToggle={(diet) => set({ [diet]: !value[diet] })}
            />
          </FilterGroup>

          <FilterGroup title="Accessibility">
            <ChipGroup
              options={Accessibility}
              selected={value.wheelchairAccessible ? ['wheelchairAccessible'] : []}
              onToggle={() => set({ wheelchairAccessible: !value.wheelchairAccessible })}
            />
          </FilterGroup>
        </>
      )}
    </Card>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <ThemedText type="label" themeColor="textSecondary">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.one,
  },
  titleText: {
    flexShrink: 1,
  },
  badge: {
    alignItems: 'center',
    borderRadius: Radius.sm,
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  collapsible: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    minHeight: MinTapTarget,
  },
  group: {
    gap: Spacing.one,
  },
});
