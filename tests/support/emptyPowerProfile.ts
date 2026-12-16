// A judged all-rounder with no efforts. Pages that mount the profile can render
// without a MissingData paragraph or effort links that existing assertions count.
export const emptyPowerProfile = {
 durations: [
  {seconds: 5, duration: '5 s', tests: 'sprint'},
  {seconds: 60, duration: '1 min', tests: 'anaerobic capacity'},
  {seconds: 300, duration: '5 min', tests: 'VO2max'},
  {seconds: 1200, duration: '20 min', tests: 'threshold'},
 ],
 even_shape: [
  {seconds: 5, ratio: 3.9},
  {seconds: 60, ratio: 1.95},
  {seconds: 300, ratio: 1.12},
  {seconds: 1200, ratio: 1},
 ],
 margin_pct: 10,
 min_rides: 3,
 window_days: 90,
 periods: [{
  start: '2020-01-01',
  end: '2020-03-31',
  rides: 4,
  rides_with_power: 4,
  efforts: [],
  judged: true,
  relative: {5: 100, 60: 100, 300: 100, 1200: 100},
  strengths: [],
  limiters: [],
  type: 'all_rounder',
  type_label: 'All-rounder',
 }],
};
