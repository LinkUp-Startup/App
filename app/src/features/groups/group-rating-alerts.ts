import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { ApiError } from '@/api/client';
import { getGroupRating, listGroupPlans, listGroups } from '@/api/groups';
import { getPlanRatings } from '@/api/ratings';
import { ratingNotice, recentGroupNights } from '@/features/groups/group-rating';
import { notifiedRatings } from '@/storage/group-rating-counts';
import type { GroupPlanRound, GroupRating, GroupSummary, Plan } from '@/types/api';

// Tells the owner of a group how the group liked the night (#417). Remote push notifications can't reach Expo Go,
// so the phone checks instead, whenever the app is opened, and shows a local notification when other members
// have rated one of the group's recent nights since the owner was last told. The ratings stay on the group's page.

const NoticeKind = 'group-rating';

/** How other members rated a recent night of a group the account owns. */
export type GroupRatingNews = {
  group: GroupSummary;
  round: GroupPlanRound;
  plan: Plan;
  rating: GroupRating;
  /** How many members other than the owner rated it: the owner's own rating is no news to them. */
  othersRated: number;
};

/** Whether the owner rated the night themselves. */
async function ratedItMyself(accessToken: string, planId: string, signal?: AbortSignal) {
  try {
    const { ratings } = await getPlanRatings(accessToken, planId, signal);
    return ratings.length > 0;
  } catch (caught) {
    // The owner never saved the night, so they can't have rated it
    if (caught instanceof ApiError && caught.status === 404) return false;
    throw caught;
  }
}

async function newsOf(
  accessToken: string,
  group: GroupSummary,
  now: Date,
  signal?: AbortSignal,
): Promise<GroupRatingNews[]> {
  const { rounds } = await listGroupPlans(accessToken, group.id, signal);
  return Promise.all(
    recentGroupNights(rounds, now).map(async ({ round, plan }) => {
      const [rating, mine] = await Promise.all([
        getGroupRating(accessToken, group.id, round.id, signal),
        ratedItMyself(accessToken, plan.id, signal),
      ]);
      return { group, round, plan, rating, othersRated: rating.ratedCount - (mine ? 1 : 0) };
    }),
  );
}

/**
 * The recent nights of the groups the account owns that other members have rated, the most recent first. A group
 * that can't be loaded is skipped, and tried again the next time.
 */
export async function groupRatingNews(
  accessToken: string,
  now = new Date(),
  signal?: AbortSignal,
): Promise<GroupRatingNews[]> {
  const { groups } = await listGroups(accessToken, signal);
  const owned = groups.filter((group) => group.myRole === 'owner');
  const perGroup = await Promise.all(
    owned.map((group) =>
      newsOf(accessToken, group, now, signal).catch((caught: unknown) => {
        if (!signal?.aborted) console.warn('Could not check how the group rated its night', caught);
        return [];
      }),
    ),
  );
  const end = (news: GroupRatingNews) => new Date(news.plan.items.at(-1)!.endTime).getTime();
  return perGroup
    .flat()
    .filter((news) => news.othersRated > 0)
    .sort((a, b) => end(b) - end(a));
}

async function mayNotify(): Promise<boolean> {
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync();
  return permission.granted;
}

/** Notifies the owner about the ratings other members gave the recent nights of their groups since the last time. */
export async function announceGroupRatings(
  accessToken: string,
  now = new Date(),
  signal?: AbortSignal,
): Promise<void> {
  // The browser can't show these notifications
  if (Platform.OS === 'web') return;
  const news = await groupRatingNews(accessToken, now, signal);
  const notified = await notifiedRatings.get();
  for (const { group, round, plan, rating, othersRated } of news) {
    if (signal?.aborted) return;
    if (othersRated <= (notified[round.id] ?? 0)) continue;
    // Without permission nothing can be shown: stop asking until the next time
    if (!(await mayNotify())) return;
    await Notifications.scheduleNotificationAsync({
      // One per night: newer ratings replace the earlier notification
      identifier: `linkup-group-rating:${round.id}`,
      content: {
        ...ratingNotice(group.name, plan, rating),
        data: { kind: NoticeKind, groupId: group.id },
      },
      trigger: null,
    });
    await notifiedRatings.remember(round.id, othersRated);
  }
}

/** The group a tapped rating notification is about, if it is one. */
export function ratingNoticeGroupId(
  response: Notifications.NotificationResponse | null | undefined,
) {
  const data = response?.notification.request.content.data;
  return data?.kind === NoticeKind && typeof data.groupId === 'string' ? data.groupId : null;
}
