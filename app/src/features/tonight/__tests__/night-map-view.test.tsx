import { render, screen } from '@testing-library/react-native';

import { Colors } from '@/constants/theme';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { NightMapView } from '@/features/tonight/night-map-view';
import type { PlanItem } from '@/types/api';

const animateToRegion = jest.requireMock<{ __animateToRegion: jest.Mock }>(
  'react-native-maps',
).__animateToRegion;

const [teresa, legend] = tapasPlan.items;
const club: PlanItem = { ...legend, venue: { ...legend.venue, id: '9', name: 'Club Nit', latitude: 41.62 } };
const path = [
  { latitude: 41.6, longitude: 0.6 },
  { latitude: 41.605, longitude: 0.601 },
  { latitude: 41.61, longitude: 0.6 },
];

beforeEach(() => animateToRegion.mockClear());

describe('NightMapView', () => {
  it('puts a numbered pin on every stop', async () => {
    await render(<NightMapView stops={[teresa, legend, club]} activeIndex={undefined} />);

    const pins = screen.getAllByTestId('map-marker');
    expect(pins.map((pin) => pin.props.title)).toEqual([
      '1. Teresa Carles',
      '2. Pub Legend',
      '3. Club Nit',
    ]);
    expect(pins[0].props.coordinate).toEqual({ latitude: 41.6, longitude: 0.6 });
    expect(pins[1].props.coordinate).toEqual({ latitude: 41.61, longitude: 0.6 });
  });

  it('colours the pin of the active stop apart from the others', async () => {
    await render(<NightMapView stops={[teresa, legend, club]} activeIndex={1} />);

    const colours = screen.getAllByTestId('map-marker').map((pin) => pin.props.pinColor);
    expect(colours).toEqual([Colors.light.accent, Colors.light.tint, Colors.light.accent]);
  });

  it('points out no stop when none is active', async () => {
    await render(<NightMapView stops={[teresa, legend]} activeIndex={undefined} />);

    const colours = screen.getAllByTestId('map-marker').map((pin) => pin.props.pinColor);
    expect(colours).toEqual([Colors.light.accent, Colors.light.accent]);
  });

  it('joins stops with a dashed straight line when the way to walk is not known', async () => {
    await render(<NightMapView stops={[teresa, legend, club]} activeIndex={0} />);

    const lines = screen.getAllByTestId('straight-line');
    expect(lines).toHaveLength(2);
    expect(lines[0].props.coordinates).toEqual([
      { latitude: 41.6, longitude: 0.6 },
      { latitude: 41.61, longitude: 0.6 },
    ]);
    expect(lines[1].props.coordinates).toEqual([
      { latitude: 41.61, longitude: 0.6 },
      { latitude: 41.62, longitude: 0.6 },
    ]);
    expect(lines[0].props.lineDashPattern).toEqual([10, 8]);
    expect(screen.queryByTestId('route-line')).toBeNull();
  });

  it('draws the path along the streets, solid, where it is known', async () => {
    await render(<NightMapView stops={[teresa, legend]} activeIndex={0} paths={[path]} />);

    const line = screen.getByTestId('route-line');
    expect(line.props.coordinates).toEqual(path);
    expect(line.props.lineDashPattern).toBeUndefined();
    expect(screen.queryByTestId('straight-line')).toBeNull();
  });

  it('keeps the dashed line for a leg without a path and draws the paths of the others', async () => {
    await render(
      <NightMapView stops={[teresa, legend, club]} activeIndex={0} paths={[undefined, path]} />,
    );

    expect(screen.getAllByTestId('straight-line')).toHaveLength(1);
    expect(screen.getAllByTestId('route-line')).toHaveLength(1);
    expect(screen.getByTestId('straight-line').props.coordinates[0]).toEqual({
      latitude: 41.6,
      longitude: 0.6,
    });
  });

  it('draws no line for a single stop', async () => {
    await render(<NightMapView stops={[teresa]} activeIndex={0} />);

    expect(screen.getAllByTestId('map-marker')).toHaveLength(1);
    expect(screen.queryByTestId('straight-line')).toBeNull();
    expect(screen.queryByTestId('route-line')).toBeNull();
  });

  it('starts on an area that holds all the stops', async () => {
    await render(<NightMapView stops={[teresa, legend, club]} activeIndex={0} />);

    const region = screen.getByTestId('night-map').props.initialRegion;
    expect(region.latitude).toBeCloseTo(41.61);
    expect(region.latitudeDelta).toBeGreaterThan(0.02); // 41.6 to 41.62, with room
  });

  it('describes the map to screen readers', async () => {
    const { rerender } = await render(<NightMapView stops={[teresa, legend]} activeIndex={0} />);
    expect(screen.getByLabelText("Map of tonight's 2 stops")).toBeOnTheScreen();

    await rerender(<NightMapView stops={[teresa]} activeIndex={0} />);
    expect(screen.getByLabelText("Map of tonight's 1 stop")).toBeOnTheScreen();
  });

  it('moves to the new stops when they change, but not when only the active stop or the paths change', async () => {
    const { rerender } = await render(
      <NightMapView stops={[teresa, legend]} activeIndex={0} />,
    );
    animateToRegion.mockClear();

    await rerender(<NightMapView stops={[teresa, legend]} activeIndex={1} paths={[path]} />);
    expect(animateToRegion).not.toHaveBeenCalled();

    await rerender(<NightMapView stops={[teresa, legend, club]} activeIndex={1} />);
    expect(animateToRegion).toHaveBeenCalledTimes(1);
  });
});
