// In-app guides for signed-in riders. "Setup" guides walk through the app
// itself and tick off from real account state; the library links to the
// public training guides, grouped into reading tracks.

export type SetupSlug = 'bring-in-rides' | 'set-ftp' | 'read-today' | 'plan-week' | 'send-to-device' | 'read-a-ride';

export interface SetupGuide {
 slug: SetupSlug;
 title: string;
 // One line on what the rider gets, shown on the card.
 payoff: string;
 // Shown when the guide's action is done.
 doneLabel: string;
 // Done is worked out from account state; read-only guides are done once opened.
 doneWhen: 'rides' | 'ftp' | 'plan' | 'device' | 'read';
 why: string;
 steps: string[];
 tip?: string;
 cta: {label: string; to: string};
 next: {path: string; label: string};
}

export const SETUP_GUIDES: SetupGuide[] = [
 {
  slug: 'bring-in-rides',
  title: 'Bring in your rides',
  payoff: 'Every number in the app starts here.',
  doneLabel: 'Rides are coming in',
  doneWhen: 'rides',
  why: 'Fitness, form, your bests and the weekly plan are all worked out from the rides you import. With no rides, the app has nothing to measure.',
  steps: [
   'Open Activities and choose Connect Strava.',
   'Approve access on Strava. You come straight back to the app.',
   'Choose Sync Strava to pull in your recent rides. Older history can be imported from the same page.',
  ],
  tip: 'Not on Strava? On Activities, upload the FIT file your bike computer saved for a ride.',
  cta: {label: 'Go to Activities', to: '/activities'},
  next: {path: '/guides/training-load-fitness-fatigue/', label: 'How rides turn into fitness, fatigue and form'},
 },
 {
  slug: 'set-ftp',
  title: 'Set your FTP and weight',
  payoff: 'Your zones and workout targets scale from these two numbers.',
  doneLabel: 'FTP and weight confirmed',
  doneWhen: 'ftp',
  why: 'Workout targets are written as a percentage of FTP, so a wrong FTP makes every session too easy or too hard. Weight turns your power into watts per kilogram, which matters on climbs.',
  steps: [
   'Open My profile and find Athlete details.',
   'Enter your FTP in watts and your weight.',
   'Add the hours you can train each week and your main goal.',
   'Tick "FTP and weight reflect my current performance" and save.',
  ],
  tip: 'Not sure of your FTP? 95% of your best 20-minute power is a common starting point. A proper test is better.',
  cta: {label: 'Open My profile', to: '/profile'},
  next: {path: '/guides/ftp-test/', label: 'How to run an FTP test'},
 },
 {
  slug: 'read-today',
  title: 'Read Today in a minute',
  payoff: 'Know whether to push or back off before you clip in.',
  doneLabel: 'Read',
  doneWhen: 'read',
  why: 'Today pulls your recent training into a few numbers and suggests a session. Knowing what each one means tells you when to trust the suggestion and when to adjust it.',
  steps: [
   'Fitness is your long-run training load: what you are used to doing.',
   'Fatigue is your last week or so of load: what you are carrying now.',
   'Form is fitness minus fatigue. A little negative is normal in a training block. Deeply negative for days on end means it is time for an easier spell.',
   'Why this workout? explains the suggested session from those numbers.',
  ],
  cta: {label: 'Open Today', to: '/today'},
  next: {path: '/guides/recovery-in-training-plans/', label: 'Why recovery is part of the plan'},
 },
 {
  slug: 'plan-week',
  title: 'Plan your week',
  payoff: 'Sessions that fit the hours you have, built for you each week.',
  doneLabel: 'Workouts on your calendar',
  doneWhen: 'plan',
  why: 'This Week builds sessions around your recent rides and the time you have, then keeps up when real life moves a ride.',
  steps: [
   'Open This Week and answer the short questions about the week ahead.',
   'Choose Generate this week.',
   'When a ride moves or gets missed, review Suggested changes and apply the ones you want.',
   'Sessions land on your Calendar, ready to send to a bike computer.',
  ],
  cta: {label: 'Open This Week', to: '/plan'},
  next: {path: '/guides/structured-training/', label: 'What makes training structured'},
 },
 {
  slug: 'send-to-device',
  title: 'Send workouts to your bike computer',
  payoff: 'Ride the intervals with targets on your Garmin or Wahoo.',
  doneLabel: 'Bike computer connected',
  doneWhen: 'device',
  why: 'Targets on your head unit beat a note on your phone. The app shows whether each workout reached the device and warns you when you changed it after sending.',
  steps: [
   'On Today, connect Garmin or Wahoo.',
   'Open a workout on your Calendar and choose Send to Garmin or Wahoo.',
   'The Calendar badge then reads On Garmin or On Wahoo. If it turns orange and says send again, you edited the workout after sending it: send it once more.',
  ],
  tip: 'No Garmin or Wahoo account? Choose Download workout to get a FIT file and copy it to your device.',
  cta: {label: 'Open Calendar', to: '/calendar'},
  next: {path: '/guides/start-workout-garmin-edge/', label: 'Start a workout on a Garmin Edge'},
 },
 {
  slug: 'read-a-ride',
  title: 'Get more from a ride',
  payoff: 'See how the session went, not only how long it was.',
  doneLabel: 'Read',
  doneWhen: 'read',
  why: 'The ride page compares what you planned with what you rode, and points out new bests and late-ride fade.',
  steps: [
   'Open Activities and pick a ride.',
   'On the Ride timeline, use Zoom in to look closely at an interval, then Full ride to step back.',
   'Choose Link workout to compare it with the session you planned in Planned vs. actual intervals.',
   'Check Best efforts for new records. On long steady rides, Aerobic decoupling shows how well your heart rate held against your power.',
  ],
  cta: {label: 'Open Activities', to: '/activities'},
  next: {path: '/guides/cycling-durability/', label: 'Durability: holding power late in a ride'},
 },
];

export interface LibraryTrack {
 id: string;
 title: string;
 blurb: string;
 // Public guide paths with a rough reading time in minutes.
 guides: [path: string, minutes: number][];
}

export const LIBRARY: LibraryTrack[] = [
 {id: 'train', title: 'Train smarter', blurb: 'How sessions, zones and load fit together.', guides: [
  ['/guides/structured-training/', 4], ['/guides/ftp-and-power-zones/', 3], ['/guides/endurance-threshold-vo2/', 3],
  ['/guides/sweet-spot-training/', 5], ['/guides/training-load-fitness-fatigue/', 5], ['/guides/polarized-vs-pyramidal-training/', 8],
  ['/guides/ftp-test/', 9], ['/guides/heart-rate-zones/', 7],
 ]},
 {id: 'data', title: 'Understand your data', blurb: 'What the numbers on your ride pages mean.', guides: [
  ['/guides/normalized-power/', 6], ['/guides/watts-per-kilogram/', 7], ['/guides/critical-power-w-prime/', 8],
  ['/guides/cycling-durability/', 8], ['/guides/indoor-vs-outdoor-power/', 6], ['/guides/cycling-cadence/', 5],
 ]},
 {id: 'race', title: 'Race and plan a season', blurb: 'Peaking, pacing and race-day routines.', guides: [
  ['/guides/season-periodization/', 7], ['/guides/recovery-in-training-plans/', 3], ['/guides/road-race-vs-criterium/', 5],
  ['/guides/cycling-warm-up/', 7], ['/guides/pacing-a-climb/', 6], ['/guides/gearing-for-climbs/', 5],
 ]},
 {id: 'devices', title: 'Bike computers', blurb: 'Getting workouts onto the bars and riding them.', guides: [
  ['/guides/read-a-structured-workout/', 3], ['/guides/fit-workout-files/', 5], ['/guides/export-workout-to-garmin/', 8],
  ['/guides/send-workout-to-garmin-edge/', 5], ['/guides/start-workout-garmin-edge/', 5], ['/guides/garmin-workout-targets/', 6],
  ['/guides/structured-workouts-outdoors/', 6], ['/guides/erg-vs-slope-mode/', 5], ['/guides/garmin-workout-troubleshooting/', 4],
 ]},
];

// Every guide Learn can mark read: the setup guides by slug and the library by path.
// The account accepts exactly these (backend/training/guide_catalog.json);
// tests/pages/guideCatalog.test.ts keeps the two in step.
export const GUIDE_KEYS: ReadonlySet<string> = new Set<string>([
 ...SETUP_GUIDES.map(guide => guide.slug), ...LIBRARY.flatMap(track => track.guides.map(([path]) => path)),
]);
