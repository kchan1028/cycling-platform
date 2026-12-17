// The kinds of race a ride marked as a race, or a race event, can be (backend RACE_TYPES). '' is not set.
export type RaceType = 'road_race' | 'criterium' | 'time_trial' | 'gravel' | 'mountain_bike' | 'track' | 'other';

export const RACE_TYPES: {value: RaceType; label: string; plural: string}[] = [
 {value: 'road_race', label: 'Road race', plural: 'road races'},
 {value: 'criterium', label: 'Criterium', plural: 'criteriums'},
 {value: 'time_trial', label: 'Time trial', plural: 'time trials'},
 {value: 'gravel', label: 'Gravel', plural: 'gravel races'},
 {value: 'mountain_bike', label: 'Mountain bike', plural: 'mountain bike races'},
 {value: 'track', label: 'Track', plural: 'track races'},
 {value: 'other', label: 'Other', plural: 'other races'},
];

export function raceTypeLabel(value: RaceType | '' | undefined | null) {
 return RACE_TYPES.find(type => type.value === value)?.label ?? '';
}

export interface RaceTypeSuggestion {
 race_type: RaceType;
 source: 'event' | 'sport_type';
 event: string | null;
}

// Where a suggested race type came from, in words.
export function suggestionNote(suggestion: RaceTypeSuggestion) {
 const label = raceTypeLabel(suggestion.race_type);
 return suggestion.source === 'event'
  ? `Suggested: ${label}, from ${suggestion.event || 'the race on your calendar'} that day.`
  : `Suggested: ${label}, from the Strava ride type.`;
}
