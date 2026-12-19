// Runs before each test file.
process.env.EXPO_PUBLIC_API_URL = 'http://api.test/';

jest.mock('expo-localization', () => ({ getLocales: jest.fn(() => [{ languageTag: 'en-GB' }]) }));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// A working in-memory stand-in for the device's secure storage (the real one is native code). The functions
// are jest mocks so tests can check the calls or make them fail; `jest.after-env.ts` empties it per test.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  const implementation = {
    getItemAsync: async (key: string) => store.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => {
      store.set(key, value);
    },
    deleteItemAsync: async (key: string) => {
      store.delete(key);
    },
  };
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    getItemAsync: jest.fn(implementation.getItemAsync),
    setItemAsync: jest.fn(implementation.setItemAsync),
    deleteItemAsync: jest.fn(implementation.deleteItemAsync),
    __store: store,
    __implementation: implementation,
  };
});

// Closing the keyboard when a screen loses focus needs a navigator to say when that happens. Tests render screens
// without one, so it does nothing by default; hooks/__tests__/use-dismiss-keyboard-on-blur.test.tsx tests it.
jest.mock('@/hooks/use-dismiss-keyboard-on-blur', () => ({ useDismissKeyboardOnBlur: () => {} }));

// The icon font is a native asset the test environment cannot load. The stand-in renders the icon's name as a
// plain text, so tests never depend on the font, and icons stay out of the way of the labels around them.
jest.mock('@expo/vector-icons/Ionicons', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  // The real icon passes its extra props (such as the accessibility ones) on to its text, so this does too.
  const Ionicons = ({ name, size: _size, color: _color, ...rest }: Record<string, unknown>) =>
    React.createElement(Text, rest, `[${String(name)}]`);
  return { __esModule: true, default: Ionicons };
});

// The map is native code. Stand-ins render plain views with the props, so tests can press the map and read the
// marker, circle and line; `animateToRegion` is a mock so tests can check the map follows the start point.
jest.mock('react-native-maps', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const animateToRegion = jest.fn();
  const MapView = React.forwardRef((props: object, ref) => {
    React.useImperativeHandle(ref, () => ({ animateToRegion }));
    return React.createElement(View, props);
  });
  const Marker = (props: object) => React.createElement(View, { testID: 'map-marker', ...props });
  const Circle = (props: object) => React.createElement(View, { testID: 'map-circle', ...props });
  const Polyline = (props: object) => React.createElement(View, { testID: 'map-line', ...props });
  return {
    __esModule: true,
    default: MapView,
    Marker,
    Circle,
    Polyline,
    __animateToRegion: animateToRegion,
  };
});

// Local notifications are native code. This stand-in keeps the schedule in memory so tests can read it back,
// and grants permission unless a test says otherwise; `jest.after-env.ts` resets it per test.
jest.mock('expo-notifications', () => {
  const scheduled = new Map<string, { identifier: string; content: object; trigger: object }>();
  const granted = { granted: true, canAskAgain: true, status: 'granted' };
  return {
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler: jest.fn(),
    useLastNotificationResponse: jest.fn(() => undefined),
    clearLastNotificationResponse: jest.fn(),
    getPermissionsAsync: jest.fn(async () => granted),
    requestPermissionsAsync: jest.fn(async () => granted),
    getAllScheduledNotificationsAsync: jest.fn(async () => [...scheduled.values()]),
    scheduleNotificationAsync: jest.fn(
      async (request: { identifier: string; content: object; trigger: object }) => {
        scheduled.set(request.identifier, request);
        return request.identifier;
      },
    ),
    cancelScheduledNotificationAsync: jest.fn(async (identifier: string) => {
      scheduled.delete(identifier);
    }),
    __scheduled: scheduled,
    __granted: granted,
  };
});
