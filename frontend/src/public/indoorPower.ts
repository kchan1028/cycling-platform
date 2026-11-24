// Figures from the studies cited in the indoor vs outdoor power guide, as
// reported in their abstracts. Percentages are computed here, not typed.
export interface Study {
 key: string; cite: string; riders: string; test: string;
 indoorW?: number; outdoorW?: number; note: string;
}

export const STUDIES: Study[] = [
 {key: 'mieras', cite: 'Mieras et al., 2014', riders: '12 recreational cyclists', test: '40 km at the same perceived effort',
  indoorW: 163.4, outdoorW: 208.1, note: 'Outdoor power higher'},
 {key: 'lipski', cite: 'Lipski et al., 2022', riders: '14 professional and Continental riders', test: 'maximal efforts of 1 to 14 minutes',
  note: 'Outdoor power higher; critical power about 19 W higher outdoors; large individual differences'},
 {key: 'smith', cite: 'Smith et al., 2001', riders: '8 trained cyclists', test: '40 km time trials',
  indoorW: 303, outdoorW: 312, note: 'No significant difference'},
 {key: 'jeffries', cite: 'Jeffries et al., 2019', riders: '20 competitive cyclists', test: '20-minute time trials',
  indoorW: 280, outdoorW: 284, note: 'No significant difference; outdoor power more variable'},
 {key: 'kowalski', cite: 'Kowalski et al., 2024', riders: '43 triathletes', test: 'FTP and sprint field tests',
  note: 'No average difference; large individual differences'},
];

// Outdoor power above indoor, % (null where the abstract gives no pair of means).
export const outdoorGainPct = (s: Study) => (s.indoorW && s.outdoorW ? (s.outdoorW / s.indoorW - 1) * 100 : null);

// Bright et al., 2023: self-paced time trial at 32 °C, mean power by air velocity.
export const AIRFLOW = [
 {kmh: 0, label: 'Still air', watts: 232},
 {kmh: 16, label: '16 km/h', watts: 247},
 {kmh: 30, label: '30 km/h', watts: 250},
 {kmh: 44, label: '44 km/h', watts: 248},
];
export const stillAirDeficitPct = () => (1 - AIRFLOW[0].watts / AIRFLOW[1].watts) * 100;

// Worked example: road FTP vs a lower indoor test.
export const ROAD_FTP = 250, INDOOR_FTP = 237;
export const threshold = (ftp: number) => [Math.round(ftp * 0.95), ftp];
