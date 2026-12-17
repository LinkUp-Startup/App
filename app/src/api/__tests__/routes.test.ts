import { apiRequest } from '@/api/client';
import { getWalkingRoute } from '@/api/routes';

jest.mock('@/api/client', () => ({ apiRequest: jest.fn() }));

afterEach(() => jest.clearAllMocks());

describe('routes api', () => {
  it('asks for the walking route of the stops in order, with the access token', async () => {
    const response = { legs: [] };
    jest.mocked(apiRequest).mockResolvedValue(response);
    const signal = new AbortController().signal;

    await expect(getWalkingRoute('token-1', [22, 6, 9], signal)).resolves.toBe(response);

    expect(apiRequest).toHaveBeenCalledWith('/api/routes/walking', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-1' },
      body: { venueIds: [22, 6, 9] },
      signal,
    });
  });

  it('lets the error of a failed request through', async () => {
    jest.mocked(apiRequest).mockRejectedValue(new Error('503'));

    await expect(getWalkingRoute('token-1', [1, 2])).rejects.toThrow('503');
  });
});
