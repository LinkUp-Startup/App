import { useI18n } from '@/i18n';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { voteCount } from '@/features/groups/format';
import { joinNames, type VoteOutcome } from '@/features/groups/vote-outcome';

type OutcomeCardProps = {
  outcome: VoteOutcome;
  /** The owner closed the vote: the outcome is final. */
  closed: boolean;
  /** Starts another round of plans, for a vote that has no winner. */
  onPlanAgain: () => void;
};

/** How the vote came out: the winner, a tie and what happens next, or that nobody voted. Nothing before an outcome. */
export function OutcomeCard({ outcome, closed, onPlanAgain }: OutcomeCardProps) {
  const i18n = useI18n();
  if (outcome.kind === 'pending') return null;

  const { icon, title, text } = describe(outcome, closed, i18n);
  // A closed vote that nobody won leaves the group without a plan, so it is offered another round.
  const planAgain = closed && outcome.kind !== 'winner';

  return (
    // Read out when the outcome appears or changes, e.g. after the last member votes
    <Card accessibilityLiveRegion="polite" style={styles.card}>
      <View style={styles.title}>
        <Icon name={icon} size={22} color="highlight" />
        <ThemedText type="subtitle" accessibilityRole="header" style={styles.titleText}>
          {title}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {text}
      </ThemedText>
      {planAgain && (
        <Button title={i18n.t('groupPlan.another')} icon="sparkles-outline" onPress={onPlanAgain} />
      )}
    </Card>
  );
}

function describe(
  outcome: Exclude<VoteOutcome, { kind: 'pending' }>,
  closed: boolean,
  i18n: ReturnType<typeof useI18n>,
): { icon: IconName; title: string; text: string } {
  switch (outcome.kind) {
    case 'winner':
      return {
        icon: 'trophy',
        title: i18n.t('outcome.winner', { value: outcome.plan.title }),
        text: closed
          ? i18n.t('outcome.chosen', { value: voteCount(outcome.votes) })
          : i18n.t('outcome.leading', { value: voteCount(outcome.votes) }),
      };
    case 'tie':
      return {
        icon: 'trophy',
        title: i18n.t('outcome.tie'),
        text: i18n.t('outcome.tied', {
          plans: joinNames(outcome.plans.map((plan) => plan.title)),
          votes: voteCount(outcome.votes),
          hint: closed ? i18n.t('outcome.finalTie') : i18n.t('outcome.openTie'),
        }),
      };
    case 'nobody':
      return {
        icon: 'remove-circle-outline',
        title: i18n.t('outcome.none'),
        text: i18n.t('outcome.noVotes'),
      };
  }
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
  },
  title: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  titleText: {
    flex: 1,
  },
});
