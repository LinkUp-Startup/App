import { render, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AdBox } from '@/features/ads/ad-box';
import type { User } from '@/types/api';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));

const mockAuth: { user: User | null } = { user: null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));

const free: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  isPremium: false,
  premiumUntil: null,
  currency: 'EUR',
  changeTokensLeft: 1,
};
const placeholder = () => screen.queryByLabelText('Advertisement placeholder: ads go here');

beforeEach(() => {
  mockAuth.user = null;
  jest.mocked(router.navigate).mockClear();
});

describe('AdBox', () => {
  it('shows "Ads go here" to a guest, without the premium link', async () => {
    await render(<AdBox />);

    expect(placeholder()).toBeOnTheScreen();
    expect(screen.getByText('Ads go here')).toBeOnTheScreen();
    expect(screen.queryByText('Remove ads with premium')).not.toBeOnTheScreen();
  });

  it('offers a free account premium to remove the ads', async () => {
    mockAuth.user = free;
    await render(<AdBox />);

    await userEvent.setup().press(screen.getByRole('link', { name: 'Remove ads with premium' }));

    expect(router.navigate).toHaveBeenCalledWith('/account');
  });

  it('shows nothing to a premium account', async () => {
    mockAuth.user = { ...free, isPremium: true, premiumUntil: '2027-01-06T12:00:00Z' };
    await render(<AdBox size="tall" />);

    expect(placeholder()).not.toBeOnTheScreen();
  });
});
