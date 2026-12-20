import { apiRequest } from '@/api/client';
import { castVote, closeVote, getVoteResults } from '@/api/groups';
import { getHealth } from '@/api/health';
import { generatePlans, swapOptions } from '@/api/plans';
import {
  deleteSavedPlan,
  listSavedPlans,
  putSavedPlan,
  sharePlan,
  unsharePlan,
} from '@/api/saved-plans';
import { getSharedPlan } from '@/api/shared-plans';
import type { NightPreferences } from '@/types/api';

jest.mock('@/api/client', () => ({ apiRequest: jest.fn() }));

const preferences: NightPreferences = {
  budgetPerPerson: 30,
  groupSize: 4,
  activities: ['dinner', 'drinks'],
  startTime: '2026-10-30T20:00:00Z',
  endTime: '2026-10-31T02:00:00Z',
  maxDistanceKm: 3,
  transport: ['walking'],
};

describe('endpoints', () => {
  it('getHealth calls GET /health with a short timeout', async () => {
    await getHealth();
    expect(apiRequest).toHaveBeenCalledWith('/health', { signal: undefined, timeoutMs: 5000 });
  });

  it('generatePlans posts the preferences', async () => {
    await generatePlans(preferences);
    expect(apiRequest).toHaveBeenCalledWith('/api/plans/generate', {
      method: 'POST',
      body: { preferences },
      signal: undefined,
      timeoutMs: 60000,
    });
  });

  it('generatePlans adds the tweak and the venues already shown when plans are made again', async () => {
    await generatePlans(preferences, undefined, null, {
      tweak: 'lessWalking',
      avoidVenueIds: ['22', '6'],
    });
    expect(apiRequest).toHaveBeenCalledWith('/api/plans/generate', {
      method: 'POST',
      body: { preferences, tweak: 'lessWalking', avoidVenueIds: ['22', '6'] },
      signal: undefined,
      timeoutMs: 60000,
    });
  });

  it('swapOptions posts the plan and the stop to swap', async () => {
    const request = {
      plan: {
        id: 'p1',
        title: 'Night',
        summary: '',
        items: [],
        estimatedCostPerPerson: null,
        estimatedTotalCost: null,
        totalDistanceKm: 0,
      },
      stopIndex: 1,
      budgetPerPerson: 30,
    };
    await swapOptions(request);
    expect(apiRequest).toHaveBeenCalledWith('/api/plans/swap-options', {
      method: 'POST',
      body: request,
      signal: undefined,
    });
  });

  describe('saved plans', () => {
    const plan = {
      id: 'a b/c',
      title: 'Tapas',
      summary: '',
      items: [],
      estimatedCostPerPerson: 20,
      estimatedTotalCost: 40,
      totalDistanceKm: 1,
    };
    const headers = { Authorization: 'Bearer token-1' };

    it('listSavedPlans sends the account token', async () => {
      await listSavedPlans('token-1');
      expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans', { headers, signal: undefined });
    });

    it('putSavedPlan puts the plan under its id, escaped for the URL', async () => {
      await putSavedPlan('token-1', plan);
      expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/a%20b%2Fc', {
        method: 'PUT',
        headers,
        body: plan,
        signal: undefined,
      });
    });

    it('deleteSavedPlan deletes by id, escaped for the URL', async () => {
      await deleteSavedPlan('token-1', 'a b/c');
      expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/a%20b%2Fc', {
        method: 'DELETE',
        headers,
        signal: undefined,
      });
    });

    it("sharePlan posts to the plan's share link", async () => {
      await sharePlan('token-1', 'a b/c');
      expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/a%20b%2Fc/share', {
        method: 'POST',
        headers,
        signal: undefined,
      });
    });

    it("unsharePlan deletes the plan's share link", async () => {
      await unsharePlan('token-1', 'a b/c');
      expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/a%20b%2Fc/share', {
        method: 'DELETE',
        headers,
        signal: undefined,
      });
    });
  });

  describe('group voting', () => {
    const headers = { Authorization: 'Bearer token-1' };

    it('getVoteResults gets the votes of the round', async () => {
      await getVoteResults('token-1', 'g/1', 'r 1');
      expect(apiRequest).toHaveBeenCalledWith('/api/groups/g%2F1/rounds/r%201/votes', {
        headers,
        signal: undefined,
      });
    });

    it('castVote puts the plan voted for under "my vote"', async () => {
      await castVote('token-1', 'g1', 'r1', 'p1');
      expect(apiRequest).toHaveBeenCalledWith('/api/groups/g1/rounds/r1/votes/me', {
        method: 'PUT',
        body: { planId: 'p1' },
        headers,
        signal: undefined,
      });
    });

    it('closeVote posts to the round', async () => {
      await closeVote('token-1', 'g1', 'r1');
      expect(apiRequest).toHaveBeenCalledWith('/api/groups/g1/rounds/r1/close', {
        method: 'POST',
        headers,
        signal: undefined,
      });
    });
  });

  it('getSharedPlan opens a shared plan without an account, token escaped for the URL', async () => {
    await getSharedPlan('a/b');
    expect(apiRequest).toHaveBeenCalledWith('/api/shared-plans/a%2Fb', { signal: undefined });
  });
});
