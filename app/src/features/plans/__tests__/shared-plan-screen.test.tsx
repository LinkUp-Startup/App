import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';

import { ApiError, NetworkError } from '@/api/client';
import { putSavedPlan } from '@/api/saved-plans';
import { getSharedPlan } from '@/api/shared-plans';
import SharedPlanScreen from '@/app/shared-plan';
import * as savedPlans from '@/storage/saved-plans';
import { getSavedPlans, savePlan } from '@/storage/saved-plans';

import { tapasPlan } from './fixtures/plans';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn() }));
jest.mock('@/api/shared-plans');
jest.mock('@/api/saved-plans');
const mockAuth = { accessToken: null as string | null };
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ accessToken: mockAuth.accessToken }),
}));

const token = 'AbC_dEf-0123456789xyzQ';
const link = `https://linkup.th7bo.dev/plan/${token}`;

afterEach(() => {
  jest.clearAllMocks();
  mockAuth.accessToken = null;
});

async function openLink(text = link) {
  const user = userEvent.setup();
  await render(<SharedPlanScreen />);
  await user.type(screen.getByLabelText('Share link'), text);
  await user.press(screen.getByRole('button', { name: 'Open plan' }));
  return user;
}

describe('SharedPlanScreen', () => {
  it('updates the label when the same shared plan is opened again with a different promotion', async () => {
    const [first, last] = tapasPlan.items;
    const initial = [{ ...first, venue: { ...first.venue, isPromoted: true } }, last];
    const updated = [first, { ...last, venue: { ...last.venue, isPromoted: true } }];
    jest
      .mocked(getSharedPlan)
      .mockResolvedValueOnce({ plan: { ...tapasPlan, items: initial } })
      .mockResolvedValueOnce({ plan: { ...tapasPlan, items: updated } })
      .mockResolvedValueOnce({ plan: tapasPlan });
    const user = await openLink();
    expect(await screen.findByLabelText(/^Stop 1: Teresa Carles \(Sponsored\)/)).toBeOnTheScreen();
    expect(screen.getAllByText('Sponsored')).toHaveLength(1);

    await user.press(screen.getByRole('button', { name: 'Open plan' }));
    expect(await screen.findByLabelText(/^Stop 2: Pub Legend \(Sponsored\)/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Stop 1: Teresa Carles, Dinner/)).toBeOnTheScreen();
    expect(screen.getAllByText('Sponsored')).toHaveLength(1);

    await user.press(screen.getByRole('button', { name: 'Open plan' }));
    expect(await screen.findByLabelText(/^Stop 2: Pub Legend, Drinks/)).toBeOnTheScreen();
    expect(screen.queryByText('Sponsored')).toBeNull();
  });

  it('opens the plan behind a pasted link', async () => {
    jest.mocked(Clipboard.getStringAsync).mockResolvedValue(`Tapas, Fri 30 Oct\n${link}`);
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });
    const user = userEvent.setup();
    await render(<SharedPlanScreen />);

    await user.press(screen.getByRole('button', { name: 'Paste' }));
    await user.press(screen.getByRole('button', { name: 'Open plan' }));

    expect(await screen.findByRole('header', { name: 'Tapas and drinks' })).toBeOnTheScreen();
    expect(getSharedPlan).toHaveBeenCalledWith(token);
  });

  it('says when the text is not a share link, without asking the server', async () => {
    await openLink('https://example.com/hello');

    expect(await screen.findByText(/isn’t a LinkUp share link/)).toBeOnTheScreen();
    expect(getSharedPlan).not.toHaveBeenCalled();
  });

  it('says when the plan is no longer shared', async () => {
    jest.mocked(getSharedPlan).mockRejectedValue(new ApiError(404, 'gone'));

    await openLink();

    expect(await screen.findByText(/isn’t shared anymore/)).toBeOnTheScreen();
  });

  it('says when the server cannot be reached', async () => {
    jest.mocked(getSharedPlan).mockRejectedValue(new NetworkError('offline'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    await openLink();

    expect(await screen.findByText(/Couldn’t open the plan/)).toBeOnTheScreen();
  });

  it('saves a guest copy on the phone and opens it from saved plans', async () => {
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });
    const user = await openLink();

    await user.press(await screen.findByRole('button', { name: 'Save to my plans' }));

    expect(await screen.findByText(/Saved on this phone/)).toBeOnTheScreen();
    expect((await getSavedPlans()).map((p) => p.id)).toEqual([tapasPlan.id]);
    await user.press(screen.getByRole('button', { name: 'Open in My plans' }));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/saved-plan/[id]',
      params: { id: tapasPlan.id },
    });
  });

  it('saves a copy to the account when signed in', async () => {
    mockAuth.accessToken = 'token-1';
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });
    jest.mocked(putSavedPlan).mockResolvedValue({
      plan: tapasPlan,
      savedAt: '2026-11-08T10:00:00.000Z',
      shareUrl: null,
    });
    const user = await openLink();

    await user.press(await screen.findByRole('button', { name: 'Save to my plans' }));

    expect(await screen.findByText(/Saved to your plans/)).toBeOnTheScreen();
    expect(putSavedPlan).toHaveBeenCalledWith('token-1', tapasPlan);
    await waitFor(async () => expect((await getSavedPlans())[0].synced).toBe(true));
  });

  it('says so when saving fails, and lets the person try again instead of staying on "Saving…"', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });
    const user = await openLink();
    const saveStorage = jest.spyOn(savedPlans, 'savePlan');
    saveStorage.mockRejectedValueOnce(new Error('disk full'));

    await user.press(await screen.findByRole('button', { name: 'Save to my plans' }));

    expect(await screen.findByText('Couldn’t save the plan. Try again.')).toBeOnTheScreen();
    const retry = screen.getByRole('button', { name: 'Save to my plans' });
    expect(retry).toBeEnabled();

    saveStorage.mockRestore();
    await user.press(retry);
    expect(await screen.findByText(/Saved on this phone/)).toBeOnTheScreen();
  });

  it('says when a free account is full and keeps the copy on the phone', async () => {
    mockAuth.accessToken = 'token-1';
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });
    jest
      .mocked(putSavedPlan)
      .mockRejectedValue(
        new ApiError(409, JSON.stringify({ code: 'saved_plan_limit', limit: 20 })),
      );
    const user = await openLink();

    await user.press(await screen.findByRole('button', { name: 'Save to my plans' }));

    expect(
      await screen.findByText(/Saved on this phone only: free accounts keep up to 20 plans/),
    ).toBeOnTheScreen();
    expect((await getSavedPlans())[0].synced).toBeUndefined();
  });

  it('says when the plan is already saved', async () => {
    await savePlan(tapasPlan);
    jest.mocked(getSharedPlan).mockResolvedValue({ plan: tapasPlan });

    await openLink();

    expect(await screen.findByText('This plan is already in My plans.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save to my plans' })).not.toBeOnTheScreen();
  });
});
