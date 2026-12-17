// Why a ride's data is missing, from GET /activities/data-status/ (backend services/ride_data_status.py).
export type RecordingStream = 'power' | 'heart_rate' | 'cadence' | 'gps';
export type RideDataStatus =
 | {state: 'queued'; attempts: number}
 | {state: 'retry'; reason: 'not_analysed' | 'strava_denied' | 'open_ride'}
 | {state: 'needs_fit'; reason: 'strava_unavailable' | 'wahoo_summary' | 'not_analysed'}
 | {state: 'missing' | 'unknown' | 'complete'; reason?: 'saved_file'; missing: RecordingStream[]; unknown: RecordingStream[]};

// The filter's values: a state, or one missing stream.
export type DataStatusFilter = '' | 'queued' | 'retry' | 'needs_fit' | 'unknown' | 'complete' | `missing:${RecordingStream}`;

export const STREAM_LABELS: Record<RecordingStream, string> = {
 power: 'power', heart_rate: 'heart rate', cadence: 'cadence', gps: 'GPS',
};

export const DATA_STATUS_FILTERS: {value: DataStatusFilter; label: string}[] = [
 {value: '', label: 'Any status'},
 {value: 'queued', label: 'Waiting for analysis'},
 {value: 'retry', label: 'Can be retried'},
 {value: 'needs_fit', label: 'Needs its FIT file'},
 {value: 'missing:power', label: 'No power recorded'},
 {value: 'missing:heart_rate', label: 'No heart rate recorded'},
 {value: 'missing:cadence', label: 'No cadence recorded'},
 {value: 'missing:gps', label: 'No GPS recorded'},
 {value: 'unknown', label: 'Not enough information'},
 {value: 'complete', label: 'All data recorded'},
];

export function matchesDataStatus(status: RideDataStatus | undefined, filter: DataStatusFilter) {
 if (!filter) return true;
 if (!status) return false;
 if (filter.startsWith('missing:')) return status.state === 'missing' && status.missing.includes(filter.slice(8) as RecordingStream);
 return status.state === filter;
}

function listed(streams: RecordingStream[]) {
 const names = streams.map(stream => STREAM_LABELS[stream]);
 return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

// What the row says, or null for a ride with all its data.
export function dataStatusText(status: RideDataStatus): string | null {
 switch (status.state) {
 case 'queued':
  return status.attempts > 0 ? `Waiting for analysis. Tried ${status.attempts} ${status.attempts === 1 ? 'time' : 'times'}, trying again soon.`
   : 'Waiting for analysis.';
 case 'retry':
  return status.reason === 'strava_denied' ? 'Not analysed: Strava didn’t share this ride’s data. Reconnect Strava to try again.'
   : status.reason === 'open_ride' ? 'Your sensor exclusions apply when you open the ride.'
   : 'Not analysed yet.';
 case 'needs_fit':
  return status.reason === 'strava_unavailable' ? 'Strava has no recording for this ride. Add its original FIT file.'
   : status.reason === 'wahoo_summary' ? 'Wahoo sent only a summary. Add the ride’s original FIT file to analyse it.'
   : 'Needs its original FIT file to analyse it.';
 case 'unknown': {
  const {reason, unknown} = status;
  return reason === 'saved_file' ? 'Analysis opens from your saved FIT file. Which sensors it holds isn’t known here.'
   : `Not known whether ${listed(unknown)} was recorded.`;
 }
 case 'missing': {
  const text = `No ${listed(status.missing)} recorded.`;
  return status.unknown.length ? `${text} Not known whether ${listed(status.unknown)} was recorded.` : text;
 }
 default:
  return null;
 }
}
