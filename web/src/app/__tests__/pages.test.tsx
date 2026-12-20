import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Home from '../page';
import NotFound from '../not-found';
import PremiumPage from '../premium/page';

describe('home page', () => {
  it('explains LinkUp and shows an example night', async () => {
    render(await Home());

    expect(
      screen.getByRole('heading', { level: 1, name: 'Your whole night, planned.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('An example Friday night')).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').filter((item) => item.textContent === '€40 each'),
    ).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'La Casa del Vermut' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Send it to your friends' })).toBeInTheDocument();
  });
});

describe('not found page', () => {
  it('says the page does not exist and links home', () => {
    render(<NotFound />);

    expect(screen.getByRole('heading', { name: 'This page doesn’t exist.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
  });
});

describe('premium page', () => {
  it.each([
    ['paid', 'You’re premium.'],
    ['cancelled', 'No payment made.'],
    [undefined, 'No payment made.'],
  ])('tells the user how Checkout ended (%s)', async (status, heading) => {
    render(await PremiumPage({ searchParams: Promise.resolve({ status }) }));

    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByText(/Go back to the LinkUp app/)).toBeInTheDocument();
  });
});
