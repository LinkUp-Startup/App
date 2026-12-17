import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import {
  castVote,
  closeVote,
  getGroup,
  getVoteResults,
  listGroupPlans,
  swapGroupStop,
} from '@/api/groups';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { Icon, type IconName } from '@/components/icon';
import { Pill } from '@/components/pill';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { describeGroupError } from '@/features/groups/errors';
import { turnout, voteCount } from '@/features/groups/format';
import { FollowPlanButton } from '@/features/groups/follow-plan-button';
import { OutcomeCard } from '@/features/groups/outcome-card';
import { standingOf, voteOutcome } from '@/features/groups/vote-outcome';
import { decidedPlan } from '@/features/groups/winning-plan';
import { PlanCard } from '@/features/plans/plan-card';
import { SwapStopSheet, type SwapContext } from '@/features/plans/swap-stop';
import type { Group, GroupPlanRound, GroupVoteResults, Plan } from '@/types/api';

type Loaded = { group: Group; round?: GroupPlanRound; results?: GroupVoteResults };

/** What a vote or the closing is about. */
type VoteTarget = { accessToken: string; groupId: string; roundId: string };

/**
 * Members vote for one of the plans of the group's newest round (#175). Everyone sees how the vote stands and which
 * plan they voted for; the owner can close the vote. While the vote is open, any member can swap a stop in a plan;
 * everyone then sees the changed plan.
 */
export default function GroupVoteScreen() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const { accessToken } = useAuth();
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState<string>();
  // A vote or the closing is on its way: the buttons wait for it
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [confirmingClose, setConfirmingClose] = useState(false);
  // The plan and stop whose swap options are open
  const [swapping, setSwapping] = useState<{ plan: Plan; index: number } | null>(null);
  // Options are priced for the round's group; the round keeps no budget, so an option costs at most the stop
  const roundGroupSize = loaded?.round?.groupSize;
  const swapContext = useMemo<SwapContext>(() => ({ groupSize: roundGroupSize }), [roundGroupSize]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!accessToken || !groupId) return;
      setError(undefined);
      try {
        const [group, { rounds }] = await Promise.all([
          getGroup(accessToken, groupId, signal),
          listGroupPlans(accessToken, groupId, signal),
        ]);
        const round = rounds[0];
        const results = round
          ? await getVoteResults(accessToken, groupId, round.id, signal)
          : undefined;
        setLoaded({ group, round, results });
      } catch (caught) {
        if (!signal?.aborted) setError(describeGroupError(caught));
      }
    },
    [accessToken, groupId],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      // Not awaited on purpose: load shows its own failures
      void load(controller.signal);
      return () => controller.abort();
    }, [load]),
  );

  // Casts a vote or closes the vote, then shows how it stands. When the vote was closed in the meantime (409),
  // the screen is reloaded to show that.
  async function run(action: (target: VoteTarget) => Promise<GroupVoteResults>) {
    const round = loaded?.round;
    if (!accessToken || !groupId || !round) return;
    setBusy(true);
    setActionError(undefined);
    try {
      const results = await action({ accessToken, groupId, roundId: round.id });
      setLoaded((current) => current && { ...current, results });
      setConfirmingClose(false);
    } catch (caught) {
      setActionError(describeGroupError(caught));
      if (caught instanceof ApiError && caught.status === 409) {
        setConfirmingClose(false);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  // Puts the chosen option in place of the stop for the whole group, then shows the changed plan.
  async function chooseSwap(plan: Plan, index: number, option: Plan) {
    const round = loaded?.round;
    setSwapping(null);
    if (!accessToken || !groupId || !round) return;
    setBusy(true);
    setActionError(undefined);
    try {
      const venueId = Number(option.items[index].venue.id);
      const changed = await swapGroupStop(accessToken, groupId, round.id, plan.id, index, venueId);
      setLoaded(
        (current) =>
          current?.round && {
            ...current,
            round: {
              ...current.round,
              plans: current.round.plans.map((p) => (p.id === changed.id ? changed : p)),
            },
          },
      );
    } catch (caught) {
      setActionError(describeGroupError(caught));
      if (caught instanceof ApiError && caught.status === 409) await load();
    } finally {
      setBusy(false);
    }
  }

  if (!accessToken) {
    return (
      <Screen edges={['bottom']} gap={Spacing.four}>
        <Message icon="lock-closed-outline">Log in to vote on your group&apos;s plans.</Message>
        <Button title="Log in" icon="log-in-outline" onPress={() => router.push('/login')} />
      </Screen>
    );
  }

  if (!groupId) {
    return (
      <Screen edges={['bottom']} gap={Spacing.four}>
        <Message icon="people-outline">Open a group to vote on its plans.</Message>
        <Button title="Go to your groups" onPress={() => router.replace('/groups')} />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen edges={['bottom']}>
        <ErrorNote>{error}</ErrorNote>
        <Button title="Try again" variant="secondary" onPress={() => load()} />
      </Screen>
    );
  }

  if (!loaded) {
    return (
      <Screen edges={['bottom']}>
        <ThemedText themeColor="textSecondary">Loading…</ThemedText>
      </Screen>
    );
  }

  const { group, round, results } = loaded;
  const planNight = () =>
    router.push({
      pathname: '/group-plan',
      params: { groupId: group.id, groupSize: String(group.members.length) },
    });

  if (!round || !results) {
    return (
      <Screen edges={['bottom']} gap={Spacing.four}>
        <Message icon="sparkles-outline">
          No plans to vote on yet. Plan a night together first, then everyone can vote.
        </Message>
        <Button title="Plan a night together" icon="sparkles-outline" onPress={planNight} />
      </Screen>
    );
  }

  const closed = results.closedAt != null;
  const isOwner = group.myRole === 'owner';
  const hasVoted = results.myVotePlanId != null;
  const outcome = voteOutcome(results, round.plans);
  const winner = decidedPlan(results.closedAt, results.winnerPlanIds, round.plans);

  return (
    <Screen edges={['bottom']}>
      <Card style={styles.header}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {closed ? 'Voting is closed' : "Vote for the night's plan"}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {closed
            ? 'The owner closed the vote, so nobody can vote or change their vote any more.'
            : 'Pick the plan you like most. You can change your vote until the owner closes the vote.'}
        </ThemedText>
        <View style={styles.pills}>
          <Pill
            icon="people-outline"
            tone="accent"
            label={turnout(results.votesCast, results.memberCount)}
          />
          {closed && <Pill icon="lock-closed-outline" tone="highlight" label="Closed" />}
        </View>
      </Card>

      <OutcomeCard outcome={outcome} closed={closed} onPlanAgain={planNight} />

      {actionError && <ErrorNote>{actionError}</ErrorNote>}

      {/* Once the vote is closed with one winner, only that plan is shown, and the group follows it */}
      {(winner ? [winner] : round.plans).map((plan) => (
        <PlanCard
          key={plan.id}
          plan={plan}
          onSwapStop={closed || busy ? undefined : (index) => setSwapping({ plan, index })}
          footer={
            <>
              <VoteFooter
                plan={plan}
                votes={results.plans.find((p) => p.planId === plan.id)?.votes ?? 0}
                mine={results.myVotePlanId === plan.id}
                standing={standingOf(outcome, plan.id, closed)}
                hasVoted={hasVoted}
                closed={closed}
                busy={busy}
                onVote={() => run((t) => castVote(t.accessToken, t.groupId, t.roundId, plan.id))}
              />
              {winner && <FollowPlanButton plan={plan} />}
            </>
          }
        />
      ))}

      {isOwner && !closed && (
        <Card style={styles.close} accessibilityLiveRegion="polite">
          {confirmingClose ? (
            <>
              <ThemedText type="smallBold">Close the vote for everyone?</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Nobody can vote or change their vote afterwards.
              </ThemedText>
              <Button
                title="Yes, close the vote"
                icon="lock-closed-outline"
                disabled={busy}
                onPress={() => run((t) => closeVote(t.accessToken, t.groupId, t.roundId))}
              />
              <Button
                title="Keep voting open"
                variant="secondary"
                disabled={busy}
                onPress={() => setConfirmingClose(false)}
              />
            </>
          ) : (
            <Button
              title="Close the vote"
              variant="secondary"
              icon="lock-closed-outline"
              onPress={() => setConfirmingClose(true)}
            />
          )}
        </Card>
      )}

      <Button
        title="Refresh the results"
        variant="secondary"
        icon="refresh"
        onPress={() => load()}
      />

      {!closed && (
        <SwapStopSheet
          key={swapping ? `${swapping.plan.id}-${swapping.index}` : 'closed'}
          plan={swapping?.plan ?? round.plans[0]}
          stopIndex={swapping?.index ?? null}
          context={swapContext}
          onChoose={(option) => swapping && chooseSwap(swapping.plan, swapping.index, option)}
          onClose={() => setSwapping(null)}
        />
      )}
    </Screen>
  );
}

type VoteFooterProps = {
  plan: Plan;
  votes: number;
  mine: boolean;
  /** "Winner", "Leading" or "Tied for first" for a plan that leads; nothing for the others. */
  standing?: string;
  hasVoted: boolean;
  closed: boolean;
  busy: boolean;
  onVote: () => void;
};

/** Under a plan: its votes, whether it leads or is yours, and the button to vote for it while the vote is open. */
function VoteFooter({
  plan,
  votes,
  mine,
  standing,
  hasVoted,
  closed,
  busy,
  onVote,
}: VoteFooterProps) {
  return (
    <View style={styles.footer}>
      <View style={styles.tally}>
        <Icon name="people-outline" size={18} color="accent" />
        <ThemedText type="smallBold">{voteCount(votes)}</ThemedText>
        {standing && <Pill icon="trophy" tone="highlight" label={standing} />}
        {mine && <Pill icon="checkmark-circle" tone="success" label="Your vote" />}
      </View>
      {!closed &&
        (mine ? (
          <Button
            title="You voted for this plan"
            variant="secondary"
            icon="checkmark"
            disabled
            accessibilityLabel={`You voted for ${plan.title}`}
          />
        ) : (
          <Button
            title={hasVoted ? 'Change my vote to this plan' : 'Vote for this plan'}
            icon="thumbs-up-outline"
            disabled={busy}
            accessibilityLabel={`${hasVoted ? 'Change my vote to' : 'Vote for'} ${plan.title}`}
            onPress={onVote}
          />
        ))}
    </View>
  );
}

function Message({ icon, children }: { icon: IconName; children: string }) {
  return (
    <Card style={styles.message}>
      <Icon name={icon} size={22} color="highlight" />
      <ThemedText themeColor="textSecondary" style={styles.messageText}>
        {children}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.two,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  footer: {
    gap: Spacing.two,
  },
  tally: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  close: {
    gap: Spacing.two,
  },
  message: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  messageText: {
    flex: 1,
  },
});
