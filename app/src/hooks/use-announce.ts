import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Says a message out loud to a screen reader, for a change on screen that has no text of its own to focus, such as
 * "Request sent" or a new page. Does nothing on the web.
 */
export function announce(message: string) {
  if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(message);
}

/**
 * Announces `message` each time it changes to something other than empty, on an iPhone only. For text that is
 * already an `accessibilityLiveRegion`: that works on Android alone, so an iPhone never speaks it unless the app
 * does, and Android would speak it twice if this did too.
 */
export function useAnnounce(message: string | undefined | null) {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
