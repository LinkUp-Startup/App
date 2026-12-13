import { apiRequest } from '@/api/client';
import { getPlanRatings, ratePlanStops } from '@/api/ratings';

jest.mock('@/api/client', () => ({ apiRequest: jest.fn() }));

const headers = { Authorization: 'Bearer token-1' };

afterEach(() => jest.clearAllMocks());

describe('ratings api', () => {
  it('getPlanRatings gets the ratings of a plan, escaping the id, and returns what the server sent', async () => {
    const response = {
      ratings: [{ position: 0, venueId: 5, liked: true, updatedAt: '2026-10-31T10:00:00Z' }],
    };
    jest.mocked(apiRequest).mockResolvedValue(response);
    const signal = new AbortController().signal;

    await expect(getPlanRatings('token-1', 'p/1', signal)).resolves.toBe(response);
    expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/p%2F1/ratings', { headers, signal });
  });

  it('ratePlanStops puts the listed ratings', async () => {
    const ratings = [
      { position: 0, liked: true },
      { position: 2, liked: false },
    ];

    await ratePlanStops('token-1', 'p1', ratings);

    expect(apiRequest).toHaveBeenCalledWith('/api/saved-plans/p1/ratings', {
      method: 'PUT',
      headers,
      body: { ratings },
      signal: undefined,
    });
  });

  it('lets the error of a failed request through', async () => {
    jest.mocked(apiRequest).mockRejectedValue(new Error('offline'));

    await expect(getPlanRatings('token-1', 'p1')).rejects.toThrow('offline');
    await expect(ratePlanStops('token-1', 'p1', [])).rejects.toThrow('offline');
  });
});
