// A rider profile reply: last 90 days, the 90 before, all-time and races, with the 5 s axis weakest.
const axis = (name: string, label: string, value: number | null, fields: Record<string, unknown> = {}) => ({
 axis: name, label, tests: name === 'durability' ? '20 min after 2,000 kJ' : 'test', value,
 reason: value === null ? 'no_effort' : null, ...fields,
});
const power = (name: string, label: string, value: number, watts: number, ride: string, rideId: number, date: string) =>
 axis(name, label, value, {watts, weight_kg: 70, ride, ride_id: rideId, date});

export const riderProfile = {
 series: [
  {key: 'recent', label: 'Last 90 days', rides: 6, rides_with_power: 5, start: '2026-09-17', end: '2026-12-16', axes: [
   power('5', '5 s', 12.9, 903, 'Town sign', 41, '2026-12-01'),
   power('60', '1 min', 8.1, 567, 'Hill repeats', 42, '2026-11-20'),
   power('300', '5 min', 5.0, 350, 'Hill repeats', 42, '2026-11-20'),
   power('1200', '20 min', 4.5, 315, 'Long climb', 43, '2026-11-10'),
   axis('durability', 'Durability', 89, {watts: 280, fresh_watts: 315, ride: 'Gran fondo', ride_id: 44, date: '2026-11-02'}),
  ]},
  {key: 'previous', label: 'The 90 days before', rides: 4, rides_with_power: 4, start: '2026-06-19', end: '2026-09-17', axes: [
   power('5', '5 s', 13.4, 938, 'Crit', 31, '2026-08-01'),
   axis('60', '1 min', null),
   power('300', '5 min', 4.8, 336, 'Tempo', 32, '2026-07-20'),
   power('1200', '20 min', 4.3, 301, 'Tempo', 32, '2026-07-20'),
   axis('durability', 'Durability', null),
  ]},
  {key: 'all_time', label: 'All-time best', rides: 40, rides_with_power: 35, axes: [
   power('5', '5 s', 14.0, 980, 'Old race', 21, '2025-06-01'),
   power('60', '1 min', 8.4, 588, 'Old race', 21, '2025-06-01'),
   power('300', '5 min', 5.3, 371, 'Hill climb', 22, '2025-05-01'),
   power('1200', '20 min', 4.6, 322, 'Hill climb', 22, '2025-05-01'),
   axis('durability', 'Durability', 92, {watts: 296, fresh_watts: 322, ride: 'Gran fondo', ride_id: 44, date: '2026-11-02'}),
  ]},
  {key: 'races', label: 'Your races', rides: 2, rides_with_power: 2, axes: [
   power('5', '5 s', 13.4, 938, 'Crit', 31, '2026-08-01'),
   power('60', '1 min', 8.0, 560, 'Crit', 31, '2026-08-01'),
   power('300', '5 min', 4.9, 343, 'Road race', 33, '2026-05-01'),
   axis('1200', '20 min', null),
   axis('durability', 'Durability', null),
  ]},
 ],
 weakest: {judged: true, axis: '5', label: '5 s', tests: 'sprint', relative: 85},
 race_type: 'all', ride_type: 'all', untyped_races: 0, durability_kj: 2000, window_days: 90, min_rides: 3, margin_pct: 10, rule_confirmed: false, weight_confirmed: true,
};
