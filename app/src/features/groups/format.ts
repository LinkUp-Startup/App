import { translate, displayLocale } from '@/i18n';
import { formatNightDate } from '@/features/plans/format';
import type { GroupPlanRound, GroupSummary } from '@/types/api';

export function memberCount(count: number) {
  return translate('groups.memberCount', { count: count });
}

export function voteCount(count: number) {
  return translate('groups.voteCount', { count: count });
}

/* "2 of 4 voted" */
export function turnout(votesCast: number, memberCount: number) {
  return translate('groups.turnout', { votes: votesCast, members: memberCount });
}

/* "3 members · You own it" */
export function groupSummaryLine(group: GroupSummary) {
  return group.myRole === 'owner'
    ? translate('groups.owned', { name: memberCount(group.memberCount) })
    : memberCount(group.memberCount);
}

export function people(count: number) {
  return translate('common.people', { count: count });
}

/* "By Ann · Wed 18 Nov, 19:30 · for 3 people" */
export function roundLine(round: GroupPlanRound, myUserId: string | undefined) {
  const author =
    round.createdBy == null
      ? translate('groups.former')
      : round.createdBy.userId === myUserId
        ? translate('groups.byYou')
        : translate('groups.by', { name: round.createdBy.displayName });
  const time = new Date(round.createdAt).toLocaleTimeString(displayLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  });
  return translate('groups.details', {
    author: author,
    date: formatNightDate(round.createdAt),
    time: time,
    people: people(round.groupSize),
  });
}
