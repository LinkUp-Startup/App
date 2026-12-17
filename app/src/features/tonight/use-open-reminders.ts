import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { ratingNoticeGroupId } from '@/features/groups/group-rating-alerts';
import { reminderPlanId } from '@/features/tonight/reminders';

// Reminders also show while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Tapping a reminder opens Tonight mode for its plan, and tapping a group's rating (#417) opens the group, also when
 * the tap started the app.
 */
export function useOpenReminders() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const planId = reminderPlanId(response);
    const groupId = ratingNoticeGroupId(response);
    if (!planId && !groupId) return;
    // Handled once: without this, the same tap would open the screen again after a restart.
    Notifications.clearLastNotificationResponse();
    if (planId) router.push({ pathname: '/tonight/[id]', params: { id: planId } });
    else if (groupId) router.push({ pathname: '/group/[id]', params: { id: groupId } });
  }, [response]);
}
