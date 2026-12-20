import { render, screen } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';

import Account from '@/app/(tabs)/account';
import Planner from '@/app/(tabs)/index';
import Saved from '@/app/(tabs)/saved';
import AddMembers from '@/app/add-group-members';
import Currency from '@/app/currency';
import Preferences from '@/app/default-preferences';
import FindFriends from '@/app/friends';
import Group from '@/app/group/[id]';
import GroupPlan from '@/app/group-plan';
import Vote from '@/app/group-vote';
import Groups from '@/app/groups';
import Login from '@/app/login';
import Friends from '@/app/my-friends';
import NewGroup from '@/app/new-group';
import Plans from '@/app/plans';
import Received from '@/app/received-plans';
import Register from '@/app/register';
import SavedPlan from '@/app/saved-plan/[id]';
import Shared from '@/app/shared-plan';
import Tonight from '@/app/tonight/[id]';
import Welcome from '@/app/welcome';
import WelcomePreferences from '@/app/welcome-preferences';
import { LocalizationProvider } from '@/i18n';
import en from '@/i18n/locales/en.json';
import ca from '@/i18n/locales/ca.json';
import es from '@/i18n/locales/es.json';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useLocalSearchParams: () => ({ id: 'missing' }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ user: null, status: 'ready', accessToken: null }),
}));
jest.mock('@/features/welcome/welcome-context', () => ({
  useWelcome: () => ({ finish: jest.fn() }),
}));
jest.mock('@/components/api-status', () => ({ ApiStatus: () => null }));
jest.mock('expo-location', () => ({ reverseGeocodeAsync: jest.fn().mockResolvedValue([]) }));

// Guest entry points exercise the real screens without requiring an account or a live server.
const routes: [React.ComponentType, (bundle: typeof en) => string][] = [
  [Account, (b) => b.navigation.account],
  [Planner, (b) => b.planner.generate],
  [Saved, (b) => b.saved.empty],
  [AddMembers, (b) => b.invite.loginToAdd],
  [Currency, (b) => b.currency.title],
  [Preferences, (b) => b.account.defaults],
  [FindFriends, (b) => b.friends.login],
  [Group, (b) => b.groups.login],
  [GroupPlan, (b) => b.groupPlan.open],
  [Vote, (b) => b.voting.login],
  [Groups, (b) => b.groups.loginPlan],
  [Login, (b) => b.auth.welcome],
  [Friends, (b) => b.friends.signIn],
  [NewGroup, (b) => b.newGroup.login],
  [Plans, (b) => b.results.first],
  [Received, (b) => b.received.login],
  [Register, (b) => b.auth.join],
  [SavedPlan, (b) => b.savedPlan.gone],
  [Shared, (b) => b.shared.intro],
  [Tonight, (b) => b.savedPlan.gone],
  [Welcome, (b) => b.welcome.title],
  [WelcomePreferences, (b) => b.defaults.usual],
];

describe.each([
  ['en', en],
  ['es', es],
  ['ca', ca],
] as const)('app routes in %s', (languageTag, bundle) => {
  it.each(routes.map(([Page, label]) => ({ Page, name: Page.name, label })))(
    'renders $name in the device language',
    async ({ Page, label }) => {
      jest.mocked(getLocales).mockReturnValue([{ ...getLocales()[0], languageTag }]);
      await render(<Page />, { wrapper: LocalizationProvider });
      expect(await screen.findByText(label(bundle))).toBeVisible();
      if (label(bundle) !== label(en)) expect(screen.queryByText(label(en))).toBeNull();
      expect(screen.queryAllByLabelText(/\[missing |%\{\w+\}/)).toHaveLength(0);
      expect(screen.queryAllByText(/\[missing |%\{\w+\}/)).toHaveLength(0);
    },
  );
});
