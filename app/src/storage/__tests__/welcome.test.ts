import AsyncStorage from '@react-native-async-storage/async-storage';

import { loadWelcomeSeen, saveWelcomeSeen } from '@/storage/welcome';

describe('welcome storage', () => {
  it('is not seen on a new install, and is once saved', async () => {
    expect(await loadWelcomeSeen()).toBe(false);

    await saveWelcomeSeen();

    expect(await loadWelcomeSeen()).toBe(true);
  });

  it('counts as seen when the phone storage cannot be read, so nobody is stuck on it', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('unavailable'));

    expect(await loadWelcomeSeen()).toBe(true);
  });
});
