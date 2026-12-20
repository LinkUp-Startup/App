import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Home from '../page';
import VenueOwnersPage from '../for-venue-owners/page';

describe('venue sponsorship', () => {
  it('organizes the sponsorship rules under navigable headings and keeps examples unsponsored', async () => {
    const view = render(await VenueOwnersPage());
    const main = within(screen.getByRole('main'));
    expect(
      main.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['How sponsorship works', 'The group comes first', 'Interested in sponsoring?']);
    const steps = within(main.getByRole('region', { name: 'How sponsorship works' }));
    expect(
      steps.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(['Promote your venue', 'Reach the right groups', 'Keep it clear']);
    expect(main.getByRole('region', { name: 'The group comes first' })).toHaveTextContent(
      'Some nights have no sponsored stops',
    );

    view.rerender(await Home());
    const example = within(screen.getByRole('figure'));
    expect(example.getAllByRole('article')).toHaveLength(3);
    expect(example.queryByText('Sponsored')).toBeNull();
  });

  it('links from the home footer without replacing existing destinations', async () => {
    render(await Home());
    const footer = within(screen.getByRole('navigation', { name: 'Footer' }));
    expect(footer.getByRole('link', { name: 'For venue owners' })).toHaveAttribute(
      'href',
      '/for-venue-owners',
    );
    expect(footer.getByRole('link', { name: 'Source code on GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/LinkUp-Startup/App',
    );
    expect(screen.getByRole('link', { name: 'Get the app' })).toHaveAttribute('href', '#app');
  });

  it('introduces the opportunity without needing account or venue data', async () => {
    render(await VenueOwnersPage());
    const main = within(screen.getByRole('main'));
    expect(main.getByText('For venue owners')).toBeVisible();
    expect(main.getByRole('heading', { level: 1, name: 'Be part of their night.' })).toBeVisible();
    expect(main.getByText(/LinkUp helps groups plan a night out in Lleida/)).toBeVisible();
    expect(main.getByRole('figure')).toHaveTextContent(/kitchen closes at 20:00/);
    expect(screen.getByRole('link', { name: 'LinkUp' })).toHaveAttribute('href', '/');
  });

  it('explains who can be discovered, the promotion limit and the disclosure', async () => {
    render(await VenueOwnersPage());
    const how = screen.getByRole('region', { name: 'How sponsorship works' });
    expect(how).toHaveTextContent('Any eligible venue can appear');
    expect(how).toHaveTextContent('pay to have your venue marked as promoted');
    expect(how).toHaveTextContent('the planner gives promoted venues preference');
    expect(how).toHaveTextContent('help groups discover you');
    expect(how).toHaveTextContent('at most one promoted venue');
    expect(how).toHaveTextContent('We label that stop “Sponsored” in the app and on the website');
  });

  it('keeps recommendations subject to group preferences and availability', async () => {
    render(await VenueOwnersPage());
    const fair = screen.getByRole('region', { name: 'The group comes first' });
    expect(fair).toHaveTextContent('Sponsorship never guarantees a place');
    expect(fair).toHaveTextContent('whole plan must fit the group’s budget');
    expect(fair).toHaveTextContent('Each visit must fit your opening hours');
    expect(fair).toHaveTextContent('chosen activities, travel distance, available transport');
    expect(fair).toHaveTextContent('group size to calculate the total cost');
  });

  it('offers a focusable link to the real example while signup is unavailable', async () => {
    const { rerender } = render(await VenueOwnersPage());
    const next = screen.getByRole('region', { name: 'Interested in sponsoring?' });
    expect(next).toHaveTextContent('Sponsorship signups aren’t open yet');
    const link = within(next).getByRole('link', { name: 'See an example plan' });
    link.focus();
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute('href', '/#example-night');
    rerender(await Home());
    expect(screen.getByRole('figure')).toHaveAttribute('id', 'example-night');
  });
});
