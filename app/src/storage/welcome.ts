import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'linkup.welcomeSeen.v1';

/** Whether the welcome screens (#369) were already shown on this phone. */
export async function loadWelcomeSeen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'true';
  } catch {
    // Unreadable storage: don't make anyone sit through the welcome again.
    return true;
  }
}

export function saveWelcomeSeen(): Promise<void> {
  return AsyncStorage.setItem(KEY, 'true');
}
