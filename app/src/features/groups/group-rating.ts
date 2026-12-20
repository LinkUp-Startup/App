import { displayLocale, translate } from '@/i18n';
import { decidedPlan } from '@/features/groups/winning-plan';
import { isOver } from '@/features/plans/nights';
import type { GroupPlanRound, GroupRating, Plan } from '@/types/api';

// How the group liked the plan it chose (#417). Pure, so it can be tested with any clock.

/** The owner hears about new ratings of a group night for this many days after it ends. */
export const RatingNewsDays = 7;
const DAY = 24 * 60 * 60 * 1000;

/** "75%": the average share of the stops the members liked. */
export function likedPercent(averageLiked: number): string {
  return new Intl.NumberFormat(displayLocale(), { style: 'percent' }).format(averageLiked);
}

/** "2 of 3 members rated it" */
export function ratedLine(rating: GroupRating): string {
  return translate('ratings.participation', {
    rated: rating.ratedCount,
    members: translate('groups.memberCount', { count: rating.memberCount }),
  });
}

/** The group's nights that are over, as they come: the rounds with a chosen plan, and that plan. */
export function pastGroupNights(
  rounds: readonly GroupPlanRound[],
  now: Date,
): { round: GroupPlanRound; plan: Plan }[] {
  return rounds.flatMap((round) => {
    const plan = decidedPlan(round.closedAt, round.winnerPlanIds, round.plans);
    return plan && isOver(plan, now) ? [{ round, plan }] : [];
  });
}

/**
 * The group's rounds split into Current (nights still to come, and votes still going) and Past (nights that are
 * over), each in the order they come. A round with a chosen plan is over once that night is; any other round once
 * every one of its plans is. A round without plans with stops has no date and stays current.
 */
export function splitRounds(
  rounds: readonly GroupPlanRound[],
  now: Date,
): { current: GroupPlanRound[]; past: GroupPlanRound[] } {
  const over = (round: GroupPlanRound) => {
    const plan = decidedPlan(round.closedAt, round.winnerPlanIds, round.plans);
    const plans = plan ? [plan] : round.plans;
    return plans.length > 0 && plans.every((candidate) => isOver(candidate, now));
  };
  return { current: rounds.filter((round) => !over(round)), past: rounds.filter(over) };
}

/** The group's nights that ended in the last few days. */
export function recentGroupNights(
  rounds: readonly GroupPlanRound[],
  now: Date,
): { round: GroupPlanRound; plan: Plan }[] {
  return pastGroupNights(rounds, now).filter(({ plan }) => {
    const end = new Date(plan.items.at(-1)!.endTime).getTime();
    return now.getTime() - end <= RatingNewsDays * DAY;
  });
}

/** The notification telling the owner how the group liked the night. */
export function ratingNotice(groupName: string, plan: Plan, rating: GroupRating) {
  return {
    title: translate('ratings.title', { group: groupName, plan: plan.title }),
    body:
      rating.averageLiked === null
        ? `${ratedLine(rating)}.`
        : translate('ratings.body', {
            percent: likedPercent(rating.averageLiked),
            participation: ratedLine(rating),
          }),
  };
}
