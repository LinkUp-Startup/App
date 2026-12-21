import { ApiError, NetworkError } from '@/api/client';
import { describeApiError } from '@/api/errors';

describe('describeApiError', () => {
  it('explains connection problems', () => {
    expect(describeApiError(new NetworkError('down'))).toMatch(/Can't reach LinkUp/);
  });

  it('explains that advanced filters need premium', () => {
    const body = JSON.stringify({
      status: 403,
      title: 'Advanced filters are a premium feature.',
      code: 'premium_required',
    });

    expect(describeApiError(new ApiError(403, body))).toMatch(
      /^Advanced filters are part of premium\./,
    );
    expect(describeApiError(new ApiError(401, body))).toMatch(/turn the filters off/);
    // Any other 403 isn't about premium.
    expect(describeApiError(new ApiError(403, '{}'))).not.toMatch(/premium/);
  });

  it('explains that changing plans again needs premium, not the advanced filters', () => {
    const body = JSON.stringify({
      status: 403,
      title: 'Changing plans again is a premium feature.',
      code: 'premium_required',
      feature: 'plan_tweak',
    });

    expect(describeApiError(new ApiError(403, body))).toBe(
      'You have no changes left. Go premium on the Account tab.',
    );
    expect(describeApiError(new ApiError(401, body))).not.toMatch(/filters/);
  });

  it('tells a premium account that spent its change tokens they come back next month (#449)', () => {
    const body = JSON.stringify({
      status: 403,
      code: 'change_tokens_used_up',
      feature: 'plan_tweak',
    });

    expect(describeApiError(new ApiError(403, body))).toBe(
      'You used all your changes this month. They come back next month.',
    );
  });

  it('lists validation messages from a 400 response', () => {
    const body = JSON.stringify({
      title: 'One or more validation errors occurred.',
      errors: {
        'Preferences.Activities': ['Pick at least one activity.'],
        'Preferences.GroupSize': ['The field GroupSize must be between 1 and 20.'],
      },
    });

    expect(describeApiError(new ApiError(400, body))).toBe(
      "Some preferences weren't accepted: Pick at least one activity. The field GroupSize must be between 1 and 20.",
    );
  });

  it('falls back to a generic 400 message when the body is not a validation problem', () => {
    expect(describeApiError(new ApiError(400, 'Bad request'))).toBe(
      "Some preferences weren't accepted. Check the form and try again.",
    );
    expect(describeApiError(new ApiError(400, '{}'))).toMatch(/Check the form/);
  });

  it('asks the user to wait when rate limited', () => {
    expect(describeApiError(new ApiError(429, ''))).toBe(
      'Too many requests right now. Wait a minute and try again.',
    );
  });

  it('explains server errors', () => {
    expect(describeApiError(new ApiError(503, ''))).toMatch(/on our side/);
  });

  it.each(['no_candidates', 'insufficient_candidates'])(
    'shows the explanation and actionable suggestion for %s',
    (code) => {
      const body = JSON.stringify({
        code,
        detail: 'Only 1 matching venue was found; at least 3 are needed to build a plan.',
        suggestion: 'Try different activities or a wider time window.',
      });

      expect(describeApiError(new ApiError(422, body))).toBe(
        'Only 1 matching venue was found; at least 3 are needed to build a plan. Try different activities or a wider time window.',
      );
    },
  );

  it.each([
    'not json',
    'null',
    '{}',
    JSON.stringify({ code: 'another_problem', detail: 'Other', suggestion: 'Other' }),
    JSON.stringify({ code: 'no_candidates', suggestion: 'Try another activity.' }),
    JSON.stringify({ code: 'insufficient_candidates', detail: 'Too few venues.' }),
  ])('uses a safe fallback for an unrelated or incomplete 422 body: %s', (body) => {
    expect(describeApiError(new ApiError(422, body))).toMatch(/unexpected/);
  });

  it('has a fallback for anything else', () => {
    expect(describeApiError(new ApiError(404, ''))).toMatch(/unexpected/);
    expect(describeApiError(new Error('boom'))).toMatch(/unexpected/);
  });
});
