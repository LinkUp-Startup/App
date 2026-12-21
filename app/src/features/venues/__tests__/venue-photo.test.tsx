import { fireEvent, render, screen } from '@testing-library/react-native';

import { VenuePhoto, venuePhotoUrl } from '@/features/venues/venue-photo';

function photo() {
  return screen.getByTestId('venue-photo-image');
}

describe('venuePhotoUrl', () => {
  it('is the photo address of the venue on the API', () => {
    expect(venuePhotoUrl(7)).toBe('http://api.test/api/venues/7/photo');
  });

  it('keeps a venue id from changing the address', () => {
    expect(venuePhotoUrl('7/../x')).toBe('http://api.test/api/venues/7%2F..%2Fx/photo');
  });
});

describe('VenuePhoto', () => {
  it('loads the photo from the API, described by the name of the venue', async () => {
    await render(<VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="banner" />);

    expect(photo().props.source).toEqual([{ uri: 'http://api.test/api/venues/7/photo' }]);
    expect(screen.getByLabelText('Photo of Bar Tapas')).toBe(photo());
  });

  it('keeps the activity icon behind the photo while it loads', async () => {
    await render(<VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="thumbnail" />);

    expect(screen.getByTestId('venue-photo-placeholder')).toBeOnTheScreen();
  });

  it('shows only the placeholder when the venue has no photo', async () => {
    await render(<VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="thumbnail" />);

    await fireEvent(photo(), 'error', { nativeEvent: { error: 'HTTP 404' } });

    expect(screen.queryByTestId('venue-photo-image')).toBeNull();
    expect(screen.getByTestId('venue-photo-placeholder')).toBeOnTheScreen();
  });

  it('tries the photo again for another venue after one failed', async () => {
    const { rerender } = await render(
      <VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="thumbnail" />,
    );
    await fireEvent(photo(), 'error', { nativeEvent: { error: 'HTTP 404' } });

    await rerender(
      <VenuePhoto venueId={8} name="Cinema Lleida" category="cinema" size="thumbnail" />,
    );

    expect(photo().props.source).toEqual([{ uri: 'http://api.test/api/venues/8/photo' }]);
  });

  it('has a small and a wide size', async () => {
    const { rerender } = await render(
      <VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="thumbnail" />,
    );
    expect(screen.getByTestId('venue-photo-thumbnail')).toBeOnTheScreen();

    await rerender(<VenuePhoto venueId={7} name="Bar Tapas" category="drinks" size="banner" />);
    expect(screen.getByTestId('venue-photo-banner')).toBeOnTheScreen();
  });
});
