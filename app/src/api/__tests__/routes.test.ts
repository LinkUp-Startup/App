import { apiRequest } from '@/api/client';
import { getWalkingRoute } from '@/api/routes';

jest.mock('@/api/client', () => ({ apiRequest: jest.fn() }));

afterEach(() => jest.clearAllMocks());

describe('routes api', () => {
  it('asks for the walking route of the stops in order, with the access token', async () => {
    const response = { legs: [] };
    jest.mocked(apiRequest).mockResolvedValue(response);
    const signal = new AbortController().signal;

    await expect(getWalkingRoute('token-1', [22, 6, 9], { signal })).resolves.toBe(response);

    expect(apiRequest).toHaveBeenCalledWith('/api/routes/walking', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-1' },
      body: { venueIds: [22, 6, 9] },
      signal,
    });
  });

  it('sends where the person is when it is known, and only then', async () => {
    jest.mocked(apiRequest).mockResolvedValue({ legs: [] });
    const origin = { latitude: 41.61, longitude: 0.62 };

    await getWalkingRoute('token-1', [22], { origin });
    await getWalkingRoute('token-1', [22, 6]);

    expect(apiRequest).toHaveBeenNthCalledWith(1, '/api/routes/walking', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-1' },
      body: { venueIds: [22], origin },
      signal: undefined,
    });
    expect(apiRequest).toHaveBeenNthCalledWith(2, '/api/routes/walking', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-1' },
      body: { venueIds: [22, 6] },
      signal: undefined,
    });
  });

  it('lets the error of a failed request through', async () => {
    jest.mocked(apiRequest).mockRejectedValue(new Error('503'));

    await expect(getWalkingRoute('token-1', [1, 2])).rejects.toThrow('503');
  });
});
