type Props = { name: string; latitude: number; longitude: number };

/** No native map on the web; the Directions button opens Google Maps instead. */
export function VenueMap(_props: Props) {
  return null;
}
