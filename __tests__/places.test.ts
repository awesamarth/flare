import { parsePlaces } from '../src/services/places';

const feature = (name: string, lon: number, lat: number, extra = {}) => ({
  geometry: { coordinates: [lon, lat] },
  properties: { name, state: 'Delhi', country: 'India', ...extra },
});

it('turns Photon results into places, dropping duplicates and junk', () => {
  const places = parsePlaces({
    features: [
      feature('Jawaharlal Nehru Stadium', 77.2335, 28.5834, {
        street: 'Bhishma Pitamah Marg',
        osm_type: 'W',
        osm_id: 1,
      }),
      // Its station, a few hundred metres away: same name, same area.
      feature('Jawaharlal Nehru Stadium', 77.2338, 28.5882),
      { geometry: {}, properties: { name: 'no coordinates' } },
      { geometry: { coordinates: [1, 2] }, properties: {} },
    ],
  });
  expect(places).toEqual([
    {
      id: 'W1',
      name: 'Jawaharlal Nehru Stadium',
      detail: 'Bhishma Pitamah Marg, Delhi, India',
      lat: 28.5834,
      lon: 77.2335,
    },
  ]);
  expect(parsePlaces(null)).toEqual([]);
});
