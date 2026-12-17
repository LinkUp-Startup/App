import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { useWelcome, WelcomeProvider } from '@/features/welcome/welcome-context';

function Probe() {
  const { seen, finish } = useWelcome();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Finish" onPress={finish}>
      <Text>{`seen: ${seen}`}</Text>
    </Pressable>
  );
}

async function mount() {
  return render(
    <WelcomeProvider>
      <Probe />
    </WelcomeProvider>,
  );
}

beforeEach(() => AsyncStorage.clear());
afterEach(() => jest.restoreAllMocks());

describe('WelcomeProvider', () => {
  it('is unknown until the phone has been read, then not seen on a new install', async () => {
    let answer: (value: string | null) => void = () => {};
    jest
      .spyOn(AsyncStorage, 'getItem')
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await mount();
    expect(screen.getByText('seen: undefined')).toBeOnTheScreen();

    await act(async () => answer(null));

    expect(screen.getByText('seen: false')).toBeOnTheScreen();
  });

  it('remembers on the phone once finished', async () => {
    await mount();
    await screen.findByText('seen: false');

    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));

    expect(screen.getByText('seen: true')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('linkup.welcomeSeen.v1')).toBe('true');
  });

  it('still lets you into the app when that cannot be saved; it just shows again next time', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const setItem = jest.mocked(AsyncStorage.setItem);
    const write = setItem.getMockImplementation()!;
    setItem.mockImplementation(() => Promise.reject(new Error('full')));
    try {
      await mount();
      await screen.findByText('seen: false');

      await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));

      expect(screen.getByText('seen: true')).toBeOnTheScreen();
      expect(warn).toHaveBeenCalledWith(
        'Could not remember that the welcome was seen',
        expect.any(Error),
      );
    } finally {
      setItem.mockImplementation(write);
    }
    expect(await AsyncStorage.getItem('linkup.welcomeSeen.v1')).toBeNull();
  });

  it('is only used inside the provider', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(renderHook(() => useWelcome())).rejects.toThrow(
      'useWelcome must be used inside WelcomeProvider',
    );
  });
});
