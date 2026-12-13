/**
 * Northern California road races for the NorCal race calendar guide. Dates come from each organizer, or the regional
 * calendar where the organizer hasn't published one, as collected for the Berkeley Omnium's calendar. Recheck every
 * date before each season and never carry one forward from a previous edition. Never link the regional association.
 */

export interface CalendarRace {
 name: string;
 /** ISO date of the next edition; `end` for races over several days. */
 start: string;
 end?: string;
 place: string;
 format: 'Criterium' | 'Road race' | 'Circuit race' | 'Time trial' | 'Three-day omnium';
 organizer: string;
 /** The race's own page, or its organizer's site. */
 url: string;
 /** The Berkeley Omnium weekend. */
 omnium?: boolean;
}

/** When the dates were last checked against their sources. */
export const CALENDAR_CHECKED = '2026-11-22';
export const SEASON = 2027;

export const BIKEREG_CALIFORNIA = 'https://www.bikereg.com/Events?region=CA';
export const BIKEREG_BERKELEY = 'https://www.bikereg.com/berkeley';
export const OMNIUM_CALENDAR = 'https://berkeleyomnium.com/guides/northern-california-bike-racing-calendar';
export const OMNIUM_SEASON = 'https://berkeleyomnium.com/community/norcal-racing';

const VELO_PROMO = {organizer: 'Velo Promo', url: 'https://www.velopromo.com/'};
const UC_DAVIS = {organizer: 'UC Davis Cycling', url: 'https://www.ucdaviscycling.com/'};
const SGW = {organizer: 'Sacramento Golden Wheelmen', url: 'https://www.instagram.com/sgwracing/'};

export const RACES: CalendarRace[] = [
 {name: 'Cal Aggie Criterium', start: '2027-01-30', place: 'Land Park, Sacramento', format: 'Criterium', ...UC_DAVIS},
 {name: 'UC Davis Flatlands', start: '2027-01-31', place: 'Davis', format: 'Circuit race', ...UC_DAVIS},
 {name: 'Cantua Creek Road Race', start: '2027-02-13', place: 'Cantua Creek, near Coalinga', format: 'Road race', ...VELO_PROMO},
 {name: 'Copper Valley Circuit Race', start: '2027-02-21', place: 'Copperopolis', format: 'Circuit race', ...VELO_PROMO},
 {name: 'Snelling Road Race', start: '2027-02-27', place: 'Snelling, Merced County', format: 'Road race', ...VELO_PROMO},
 {name: 'Land Park Criterium', start: '2027-03-13', place: 'Land Park, Sacramento', format: 'Criterium', ...SGW},
 {name: 'Bariani Road Race', start: '2027-03-14', place: 'Zamora, northwest of Sacramento', format: 'Road race', ...SGW},
 {name: 'Cat’s Hill Classic', start: '2027-03-20', place: 'Downtown Los Gatos', format: 'Criterium',
  organizer: 'San Jose Bicycle Club', url: 'https://teamsanjose.org/section/catshill/'},
 {name: 'Santa Cruz Classic Criterium', start: '2027-03-21', place: 'Downtown Santa Cruz', format: 'Criterium', ...VELO_PROMO},
 {name: 'Copperopolis Road Race', start: '2027-03-27', place: 'Milton, near Copperopolis', format: 'Road race', ...VELO_PROMO},
 {name: 'Berkeley Hills Road Race', start: '2027-04-17', place: 'Three Bears, near Orinda', format: 'Road race', omnium: true,
  organizer: 'Berkeley Bicycle Club', url: 'https://berkeleyomnium.com/berkeley-hills-road-race'},
 {name: 'Berkeley Streets Criterium', start: '2027-04-18', place: 'Downtown Berkeley', format: 'Criterium', omnium: true,
  organizer: 'Berkeley Bicycle Club', url: 'https://berkeleyomnium.com/berkeley-streets-criterium'},
 {name: 'Golden State Race Series', start: '2027-04-30', end: '2027-05-02', place: 'Rancho Cordova', format: 'Three-day omnium',
  organizer: 'Rio Strada Racing', url: 'https://riostradaracing.com/golden-state-race-series-1'},
 {name: 'Winchester Circuit Race', start: '2027-05-08', place: 'Meadow Vista, east of Auburn', format: 'Circuit race',
  organizer: 'Body Concepts', url: 'https://bcbicycleracing.com/'},
 {name: 'Regalado Road Race', start: '2027-05-29', place: 'Near Oakdale', format: 'Road race', organizer: 'Velo Promo and Golden Chain Cyclists',
  url: VELO_PROMO.url},
 {name: 'Dash for Cash', start: '2027-06-12', place: 'Pleasanton', format: 'Criterium', organizer: 'International Christian Cycling Club',
  url: 'https://sites.google.com/view/ic3-dash-4-cash/home'},
 {name: 'Calaveras Time Trial', start: '2027-06-13', place: 'Calaveras Road, Sunol', format: 'Time trial', organizer: 'Team Fremont/FFBC',
  url: 'https://ffbc.org/race-team/'},
 {name: 'Helen Pool 4th of July Criterium', start: '2027-07-04', place: 'Downtown Davis', format: 'Criterium', organizer: 'Davis Bike Club',
  url: 'https://davisbikeclub.org/4th-of-july-criterium/'},
 {name: 'Pescadero Coastal Classic', start: '2027-07-17', place: 'Pescadero, San Mateo coast', format: 'Road race', organizer: 'Alto Velo Racing Club',
  url: 'https://www.altovelo.org/events/pescadero-coastal-classic-road-race'},
 {name: 'Patterson Pass Road Race', start: '2027-08-01', place: 'Near Tracy', format: 'Road race', organizer: 'Velo Promo and Team Fremont/FFBC',
  url: VELO_PROMO.url},
 {name: 'Shea Center Criterium', start: '2027-08-08', place: 'Livermore', format: 'Criterium', ...VELO_PROMO},
 {name: 'Winters Criterium', start: '2027-08-21', place: 'Downtown Winters', format: 'Criterium', organizer: 'Davis Bike Club',
  url: 'https://davisbikeclub.org/'},
 {name: 'Winters Road Race', start: '2027-08-22', place: 'Winters', format: 'Road race', organizer: 'Velo Promo and Dolce Vita Cycling',
  url: VELO_PROMO.url},
 {name: 'Sand City Criterium', start: '2027-09-05', place: 'Sand City, Monterey Bay', format: 'Criterium',
  organizer: 'Coureur Monterey Bay Racing Team', url: 'https://mbrt.bike/sand-city-crit/'},
 {name: 'SF Giro', start: '2027-09-06', place: 'Levi’s Plaza, San Francisco', format: 'Criterium', organizer: 'Velo Promo and Super Sprinkles Racing',
  url: 'https://www.instagram.com/sf.giro/'},
 {name: 'Oakland Grand Prix', start: '2027-09-19', place: 'Uptown Oakland, by Lake Merritt', format: 'Criterium',
  organizer: 'KaiVelo, Velo Promo and Team Oakland', url: 'https://www.kaivelo.org/'},
];

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** "Sat, Jan 30", or "Apr 30 to May 2" for a race over several days. */
export const raceDate = ({start, end}: Pick<CalendarRace, 'start' | 'end'>) => {
 const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => day(iso).toLocaleDateString('en-US', {...o, timeZone: 'UTC'});
 return end ? `${fmt(start, {month: 'short', day: 'numeric'})} to ${fmt(end, {month: 'short', day: 'numeric'})}`
  : fmt(start, {weekday: 'short', month: 'short', day: 'numeric'});
};

/** Whole days from one ISO date to another. */
export const daysBetween = (from: string, to: string) => Math.round((day(to).getTime() - day(from).getTime()) / 86_400_000);
