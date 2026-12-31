// Single source of truth for the public site: every indexable page's metadata,
// breadcrumb trail and sitemap inclusion. Used by the client (head updates),
// the pre-renderer (static HTML per route) and sitemap/robots generation.

import {GARMIN_ENABLED, STRAVA_ENABLED, WAHOO_ENABLED} from '../features';

// How a rider's rides get into an account, for the pages that describe one.
export const ADD_RIDES = STRAVA_ENABLED ? 'Import rides from Strava' : 'Upload your rides as FIT files';

// Sending workouts to Garmin or Wahoo: the one sentence every page uses.
export const DEVICE_SYNC = GARMIN_ENABLED && WAHOO_ENABLED
 ? 'If you connect Garmin or Wahoo, you can send a workout straight to your Garmin Connect calendar or Wahoo account.'
 : GARMIN_ENABLED ? 'If you connect Garmin, you can send a workout straight to your Garmin Connect calendar. Sending to Wahoo is not available yet.'
 : WAHOO_ENABLED ? 'If you connect Wahoo, you can send a workout straight to your Wahoo account. Sending to Garmin Connect is not available yet.'
 : 'Sending workouts straight to Garmin Connect or Wahoo is not available yet.';

export const SITE_NAME = 'SurgeIQ Lab';
export const DEFAULT_DESCRIPTION =
 'Free cycling stats and tools without another subscription: power zones, structured workouts, training plans and FIT workout files, plus guides that explain the numbers.';
export const OG_IMAGE = '/og-default.png';

// Production origin (no trailing slash). Set VITE_SITE_URL / SITE_URL at build time.
export function siteUrl(): string {
 const env = (import.meta as any).env || {};
 const configured = env.VITE_SITE_URL || (typeof process !== 'undefined' ? process.env.SITE_URL : '');
 if (configured) return String(configured).replace(/\/$/, '');
 return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
}

export type PageKind = 'website' | 'hub' | 'article' | 'tool' | 'trust';

export interface PageMeta {
 path: string;               // canonical path, always with a trailing slash
 title: string;              // <title> without the site suffix
 description: string;
 kind: PageKind;
 crumbs: {label: string; path: string}[];   // excludes Home; last item is this page
 published?: string;         // ISO date; only for articles/tools, set when first published
 updated?: string;           // change only when the content materially changes
 sitemap: boolean;
 noindex?: boolean;          // thin/navigational pages: reachable and followed, not indexed
 faq?: {q: string; a: string}[];   // rendered on the page and mirrored as FAQPage structured data
}

const PUBLISHED = '2026-09-26';
const RACING_PUBLISHED = '2026-09-30';
const GARMIN_PUBLISHED = '2026-10-05';
const WKG_PUBLISHED = '2026-11-12';
const HR_PUBLISHED = '2026-11-12';
const SWEET_SPOT_PUBLISHED = '2026-11-12';
const LOAD_PUBLISHED = '2026-11-12';
const CADENCE_PUBLISHED = '2026-11-12';
const PACING_PUBLISHED = '2026-11-12';
const TOOLS_PUBLISHED = '2026-11-13';
const FTP_TEST_PUBLISHED = '2026-11-13';
const TID_PUBLISHED = '2026-11-14';
const SEASON_PUBLISHED = '2026-11-17';
const ERG_PUBLISHED = '2026-11-18';
const GEARING_PUBLISHED = '2026-11-19';
const NP_PUBLISHED = '2026-11-30';
const CP_PUBLISHED = '2026-12-02';
const WARMUP_PUBLISHED = '2026-12-03';
const DURABILITY_PUBLISHED = '2026-12-12';
const DECOUPLING_PUBLISHED = '2026-12-14';
const POWER_CURVE_PUBLISHED = '2026-12-15';
const EF_PUBLISHED = '2026-12-16';
const OVER_UNDER_PUBLISHED = '2026-12-18';
const CARBS_PUBLISHED = '2026-12-21';
const RPE_PUBLISHED = '2026-12-22';
const TIME_OFF_PUBLISHED = '2026-12-23';
const CALENDAR_PUBLISHED = '2026-12-13';
const INDOOR_PUBLISHED = '2026-11-24';

const crumb = (label: string, path: string) => ({label, path});
const TRAINING = crumb('Training', '/training/');
const CYCLING = crumb('Cycling', '/cycling/');
const TOOLS = crumb('Tools', '/tools/');
const GUIDES = crumb('Guides', '/guides/');

// Plain text: shown as-is on /accounts/ and in its FAQPage markup.
// Every answer states only facts published by the race organizer (see the guide's sources).
const OMNIUM_FAQ = [
 {q: 'What is the Berkeley Omnium?',
  a: 'The Berkeley Omnium is a two-day bike racing weekend in Berkeley, California, organized by the Berkeley Bicycle Club. Day 1 is the Berkeley Hills Road Race and Day 2 is the Berkeley Streets Criterium, and results from both combine into an overall Omnium standing. The 2027 Omnium is April 17–18, 2027.'},
 {q: 'What is the Berkeley Hills Road Race?',
  a: 'The Berkeley Hills Road Race (BHRR) is Day 1 of the Berkeley Omnium: a road race over the Three Bears climbs (Baby Bear, Mama Bear and Papa Bear) on Bear Creek Road near Orinda, typically decided on Papa Bear.'},
 {q: 'How old is the Berkeley Hills Road Race?',
  a: 'It was first held in 1957, promoted by Peter Rich, and the 2026 race was its 70th edition. The Berkeley Bicycle Club has organized it since the club formed in 1979.'},
 {q: 'What is the Berkeley Streets Criterium?',
  a: 'The Berkeley Streets Criterium is Day 2 of the Berkeley Omnium: many short laps of a closed circuit on Berkeley Way and McGee Avenue beside Ohlone Park, where tight corners keep the field together and finishes often come down to a sprint.'},
 {q: 'What is the difference between a road race and a criterium?',
  a: 'A road race is a long race over open roads, often with climbing, where the field breaks apart over hours. A criterium is a shorter race of many laps on a short closed circuit, where the bunch stays together and repeated surges out of corners lead to a sprint.'},
 {q: 'Can spectators watch the Berkeley Omnium?',
  a: 'Yes. Both days are free to watch, and the criterium is the easiest to follow in person because the field passes the same corners and finish line every lap.'},
 {q: 'Can junior and collegiate cyclists race the Berkeley Omnium?',
  a: 'Yes. In 2026 the Omnium had junior fields racing age-appropriate distances and, for the first time, collegiate fields at both races. 2027 categories will be posted with registration on BikeReg.'},
];

const ACCOUNT_FAQ = [
 {q: 'Are these tools free?',
  a: 'Yes. The power zone calculator, the climb calculator, the workout builder and the guides are free to use, and accounts are free too.'},
 {q: 'Will I need a subscription to see my cycling stats?',
  a: 'No. Power zones and workout load estimates are free without an account, and fitness, fatigue, form and ride history are free with one.'},
 {q: 'Can anyone create an account?',
  a: 'Not yet. Accounts are invite-only while we open them up a few riders at a time. Request an invite on this page. If you are invited, we email you a link to sign up with.'},
 {q: 'Do I need an account to use the tools?',
  a: 'No. The public tools work without an account and will keep working without one.'},
 {q: 'What does an account add?',
  a: `It keeps what you build. You can save workouts and training plans, schedule them on a calendar, keep your FTP and zones on file, ${STRAVA_ENABLED ? 'import rides from Strava' : 'upload your rides'} and follow your training load and history over time, from any device you sign in on.`},
 {q: 'What happens to the email in my invite request?',
  a: 'It is used only to decide on and send your invite. Requesting an invite does not create an account, and the request is deleted once you are invited or it is turned down.'},
 {q: 'What happens to what I enter in the tools today?',
  a: 'Values you type into the calculators stay in your browser. When you download a FIT file from the workout builder, the workout is sent to our server only to build the file and is not stored. Nothing is kept between visits.'},
 {q: 'Can coaches use accounts?',
  a: 'Yes, with an invite. Coaches write multi-week plans once, assign them to athletes who accept an invitation, review them as drafts and publish them when they are ready.'},
 {q: `Do accounts sync with ${STRAVA_ENABLED ? 'Strava or ' : ''}my bike computer?`,
  a: `${STRAVA_ENABLED ? 'You can import rides from Strava once you connect it.' : 'You add rides by uploading the FIT files your bike computer records.'} Workouts download as FIT files for bike computers such as a Garmin Edge, or as .ZWO and .ERG files for trainer apps. ${DEVICE_SYNC}`},
];

// Plain text: rendered on the guides and mirrored as FAQPage markup. Garmin
// behaviour follows Garmin's Edge 540/840/1040/1050 manuals (sources on each guide).
const GARMIN_EXPORT_FAQ = [
 {q: 'How do I send a cycling workout to my Garmin Edge?',
  a: 'Download the workout as a FIT workout file, connect the Edge to a computer with its USB cable and copy the file into the Garmin/NewFiles folder. After you disconnect, it appears under Training › Workouts. A workout built in Garmin Connect goes the other way: open it, select Send to Device, then sync the Edge.'},
 {q: 'Can Garmin Connect import a structured workout file?',
  a: 'No. Garmin documents no way to import a FIT workout file into Garmin Connect; its import feature is for activity files, meaning rides that already happened. Copy the workout file straight onto the Edge over USB, or rebuild the workout in Garmin Connect’s workout editor.'},
 {q: 'Can I import a FIT file as a Garmin workout?',
  a: 'Yes, onto the Edge itself rather than into Garmin Connect. A FIT workout file (not a FIT activity or course file) copied into the Garmin/NewFiles folder of a compatible Edge shows up in its workout list. Uploading the same file to Garmin Connect won’t turn it into a workout.'},
 {q: 'How do I start a workout on a Garmin Edge?',
  a: 'On the Edge 540, 840, 1040 and 1050, select Training › Workouts, choose the workout, select Ride, then press the start button. The Edge shows each step, its target and your current numbers, and beeps before the next step begins.'},
 {q: 'Can Garmin workouts use power targets?',
  a: 'Yes. Garmin cycling workouts can target power as well as heart rate and cadence. A power target written as a percentage of FTP is turned into watts using the FTP set on your Edge, so check that number before you ride.'},
 {q: 'Can I schedule workouts on the Garmin Connect calendar?',
  a: 'Yes. Workouts in Garmin Connect can be scheduled on its calendar, and scheduled workouts sent to an Edge appear in the Edge’s training calendar. A FIT file copied over USB carries no date, so it appears in the workout list instead.'},
 {q: 'Can I use Garmin workouts outdoors?',
  a: 'Yes. The Edge steps you through a workout on the road just as it does on a trainer, but the road has to suit the session: long threshold intervals need a climb or a stretch without stops, and no interval is worth riding through a red light.'},
 {q: 'Does SurgeIQ Lab sync workouts directly to Garmin Connect?',
  a: GARMIN_ENABLED
   ? `Yes, with an account. ${DEVICE_SYNC} Without one, download the workout as a FIT workout file and copy it onto your Edge.`
   : `Not yet. ${DEVICE_SYNC} Sending to Garmin Connect needs Garmin’s approval to use its Training API. For now, download the workout as a FIT workout file and copy it onto your Edge.`},
];

const GARMIN_TROUBLE_FAQ = [
 {q: 'Why isn’t my workout showing up on my Garmin Edge?',
  a: 'Usually because it never reached the device. A Garmin Connect workout only arrives after you select Send to Device and the Edge syncs; a FIT file only arrives if it was copied into the Garmin/NewFiles folder and the Edge was disconnected properly. Then look under Training › Workouts, not only the training calendar.'},
 {q: 'Why is my workout in Garmin Connect but not on my Edge?',
  a: 'Saving a workout in Garmin Connect doesn’t send it. Open the workout, select Send to Device (or the send icon), choose your Edge, then sync it through the Garmin Connect app, over Wi‑Fi if you have set that up, or with Garmin Express over USB.'},
 {q: 'Why won’t Garmin Connect import my workout file?',
  a: 'Garmin Connect’s import is for activity files: rides that already happened. A FIT workout file describes a ride you haven’t done yet, and a course file is a route. Copy the workout file onto the Edge over USB instead, or rebuild the workout in Garmin Connect.'},
 {q: 'Why does my Garmin keep saying I’m above or below the target?',
  a: 'Power changes with every pedal stroke and every change in gradient, so a narrow range on instant power sets off alerts constantly. Watch a smoothed power field, ride the middle of the range, and check that the FTP on the Edge matches the one the workout was written for.'},
 {q: 'What happens to my Garmin workouts when my FTP changes?',
  a: 'Targets written as a percentage of FTP, which is how SurgeIQ Lab exports them, follow the FTP set on your Edge: update that number and the watts move with it. Targets typed in as fixed watts in Garmin Connect stay where they are until you edit the workout.'},
 {q: 'How do I skip an interval on a Garmin Edge?',
  a: 'Press the lap button to end the current step and start the next one. On the Edge 840, 1040 and 1050 you can also swipe up from the bottom of the workout screen to pause the step, repeat the previous step or move to the next; on the Edge 540, hold the menu button for the same options.'},
 {q: 'I missed an interval. How do I redo it?',
  a: 'Use the previous-step control (swipe up on the Edge 840, 1040 and 1050, or hold the menu button on the Edge 540) to end the current step and repeat the previous one. If traffic or a descent ate the interval, riding the rest of the session as planned usually beats cramming it back in.'},
 {q: 'Why did my workout disappear or change after I edited it?',
  a: 'An edited workout is a new version that has to reach the Edge again. Send it from Garmin Connect again, or download the new FIT file and copy it over, then delete the old copy on the Edge so you don’t start the wrong one.'},
 {q: 'Why doesn’t my Mac see my Garmin Edge?',
  a: 'Garmin’s Edge 1040 manual says Mac computers don’t detect the device by default and points Mac users to Garmin Express for working with its files. On Windows the Edge shows up as a portable device or drive you can copy files to.'},
];

// Plain text: only follow-up questions the W/kg guide's body doesn't answer outright.
const WKG_FAQ = [
 {q: 'How do I calculate my watts per kilogram?',
  a: 'Divide your power in watts by your body weight in kilograms. For FTP W/kg, use your FTP: 250 W divided by 70 kg is 3.57 W/kg. If you weigh yourself in pounds, divide by 2.205 to get kilograms first.'},
 {q: 'Should I use my weight with or without the bike?',
  a: 'Quote W/kg with body weight, because that is the convention and keeps numbers comparable. When estimating climb times, use total mass (rider, bike and kit), because the bike has to go up the hill too.'},
 {q: 'Does W/kg matter for indoor training?',
  a: 'Indoors on a fixed trainer there is no hill or wind to fight, so W/kg does not change how hard a workout feels; workouts are set in watts or %FTP. It is still useful as a fitness measure, and indoor apps that simulate climbs use your weight to set virtual speed.'},
];

// Plain text: follow-up questions the heart rate zones guide's body doesn't answer outright.
const HR_FAQ = [
 {q: 'Is heart rate zone 2 the same as power zone 2?',
  a: 'Not exactly. Both are meant for steady endurance riding, but they are anchored to different numbers: power zones to FTP, heart rate zones to threshold or maximum heart rate. On a given day the same power can land in different heart rate zones, depending on heat, fatigue and how long you have been riding.'},
 {q: 'Why are my cycling heart rate zones different from my running zones?',
  a: 'Heart rate at a given effort is often different on the bike and on foot, so a threshold found in a running test is the wrong anchor for cycling. Joe Friel recommends finding threshold heart rate separately for each sport, and his zone percentages differ between the two.'},
 {q: 'How often should I retest my threshold heart rate?',
  a: 'Retest when your fitness has clearly changed, such as at the start of a new training block. Joe Friel suggests testing early in the base and build periods. Test under similar conditions each time, because heat, fatigue and caffeine all move heart rate.'},
];

// Plain text: follow-up questions the sweet spot guide's body doesn't answer outright.
const INDOOR_FAQ = [
 {q: 'Should I use my indoor or outdoor FTP?',
  a: 'Use the FTP that matches where you ride the workout. If most of your structured work is indoors, base those targets on an indoor test. If the two tests come out within a few percent, one FTP is fine for both.'},
 {q: 'Is indoor training less effective?',
  a: 'No. The power you produce is what trains you, wherever you produce it. A lower indoor number just means the same training effect comes at slightly lower watts on the trainer, so set the targets to match.'},
 {q: 'Does ERG mode affect the gap?',
  a: 'ERG holds the target power, so it changes how a workout feels rather than how much power you can produce. If ERG targets set from your outdoor FTP feel too hard, the targets are too high for indoors.'},
];

const NP_FAQ = [
 {q: 'Is normalized power the same as Strava’s weighted average power?',
  a: 'They’re closely related. Strava’s API documentation describes its weighted average power as similar to normalized power. The two follow the same idea of weighting hard efforts more, but each platform has its own calculation details, so the numbers can differ by a few watts for the same ride.'},
 {q: 'Can normalized power be lower than average power?',
  a: 'Almost never. On a perfectly steady ride the two are equal, and any variation pushes normalized power above average power. Small differences in how the first 30 seconds of a ride are handled can very occasionally put it a watt or so below.'},
 {q: 'Is a higher normalized power always better?',
  a: 'No. A higher normalized power means a harder ride relative to its length, not a better one. Easy rides are meant to have a low normalized power and intensity factor; what matters is whether each ride matched its purpose.'},
];

const WARMUP_FAQ = [
 {q: 'Does warming up prevent injury in cycling?',
  a: 'The cycling research on warm-ups measures performance, not injury. Studies of injury prevention come mostly from running and team sports, so there isn’t good evidence either way for cycling. The main reasons to warm up on a bike are that the first hard efforts feel easier and go better.'},
 {q: 'How should I warm up on an indoor trainer?',
  a: 'The same way as outdoors: a gradual build, one or two short efforts, then a few easy minutes. In ERG mode, short openers are hard to do because the trainer takes a few seconds to change resistance, so many riders switch to slope or resistance mode for them.'},
 {q: 'Do I need a longer warm-up on a cold day?',
  a: 'Usually a little longer at the easy end, and keep warm clothing on until shortly before the start. Muscle temperature drops quickly in the cold once you stop, so the gap between the end of the warm-up and the start matters more.'},
];

const CALENDAR_FAQ = [
 {q: 'When does the Northern California road racing season start and end?',
  a: 'The 2027 road season opens with the Cal Aggie Criterium in Sacramento on January 30 and runs to the Oakland Grand Prix on September 19. Most road races fall between February and May; summer and early autumn are mostly criteriums.'},
 {q: 'Where do I register for Northern California road races?',
  a: 'Most take entries on BikeReg. Search California events on BikeReg for the race by name, or follow the link from the organizer’s page. The 2027 Berkeley Omnium registers both days through a single BikeReg page.'},
];

const EF_FAQ = [
 {q: 'What is a good Efficiency Factor in cycling?',
  a: 'There isn’t one number to aim for. Efficiency Factor depends on your heart rate range, how hard the ride was and the conditions, so two riders’ numbers can’t be compared. What matters is your own trend on the same kind of ride.'},
 {q: 'Should I use average power or normalized power for Efficiency Factor?',
  a: 'Normalized power is the usual choice, because it accounts for surges that cost more than their average. On a steady ride the two are nearly the same, so either works as long as you always use the same one.'},
 {q: 'How is Efficiency Factor different from aerobic decoupling?',
  a: 'Efficiency Factor compares whole rides over weeks. Aerobic decoupling compares the first and second halves of one ride, to see how much your power per heartbeat fades as the ride goes on.'},
];

const OVER_UNDER_FAQ = [
 {q: 'Are over-unders threshold or VO2max training?',
  a: 'They are threshold work. At 95% and 105% of an accurate FTP, the whole block averages about FTP. The overs sit at the top edge of the threshold zone, where it meets VO2max, but each lasts only a couple of minutes. Longer or harder overs, or an FTP set too high, shift more of the session into VO2max work.'},
 {q: 'What is the difference between over-unders and sweet spot intervals?',
  a: 'Sweet spot intervals are steady efforts a little below FTP, usually around 88–94%. Over-unders sit at FTP and alternate above and below it. Many plans use sweet spot first and over-unders later, once steady threshold efforts feel controlled.'},
 {q: 'How often should I do over-under intervals?',
  a: 'Most plans use them at most once a week, as one of one or two hard sessions, with easy riding around them. They are tiring and need recovery like any threshold session.'},
];

const CARBS_FAQ = [
 {q: 'Do I need to eat on a one-hour ride?',
  a: 'Usually not. Your stored glycogen covers an hour of riding. On a hard hour, such as a race or a hard interval session, a small amount of carbohydrate or a sports-drink mouth rinse may help, but a full feeding plan isn’t needed.'},
 {q: 'Should heavier riders eat more carbohydrate per hour?',
  a: 'Not much. The limit on carbohydrate during a ride is how fast your gut can absorb it, which doesn’t scale with body weight, so the per-hour guidance is the same for most riders. A heavier rider may burn more in total, which makes eating enough more important on long rides.'},
 {q: 'Can I eat real food instead of gels?',
  a: 'Yes. Rice cakes, bananas, sandwiches and sweets all supply carbohydrate. They are bulkier and slower to eat, so they suit easier riding and the early hours. Gels and drink mixes make higher amounts, above about 60 g an hour, easier to reach because they are easy to eat while riding hard and often combine glucose and fructose.'},
];

const TIME_OFF_FAQ = [
 {q: 'Will I lose fitness if I take a week off cycling?',
  a: 'Probably very little. The best-known studies of trained people take their first measurements after 12 days or more, and VO2max was only about 6 to 7% lower after two to four weeks. A week off also clears fatigue, so you may feel fresher after it.'},
 {q: 'How long does it take to get fitness back?',
  a: 'It depends on how long you stopped, how fit you were and why you stopped, so no single number fits everyone. A practical plan is to reach your usual load by the third week after two weeks off, and by the fifth week after a month off.'},
 {q: 'Should I take an off-season break?',
  a: 'Many riders benefit from a lighter spell after a long season. It doesn’t have to mean no riding. A few weeks of short, easy, unstructured rides with an occasional hard effort gives you a rest and keeps more fitness than stopping completely.'},
];

const RPE_FAQ = [
 {q: 'What RPE should an easy ride be?',
  a: 'About 3 to 4 out of 10 for an endurance ride, and 1 to 2 for a recovery spin. You should be able to speak in full sentences the whole way. If you can only manage short phrases, slow down.'},
 {q: 'Do I still need RPE if I have a power meter?',
  a: 'Yes. Power tells you what you produced, and RPE tells you what it took. The same 200 watts can feel like a 4 one week and a 6 the next, and only the rating shows that difference.'},
 {q: 'Is RPE the same as the Borg scale?',
  a: 'RPE is the idea of rating effort, and the Borg scale is one way to do it. Borg’s original runs from 6 to 20, and a later version runs from 0 to 10. Most cyclists use a simpler 1 to 10, so don’t mix scores from different scales.'},
];

const POWER_CURVE_FAQ = [
 {q: 'Is a power curve the same as critical power?',
  a: 'No. The power curve is your measured bests at every duration. Critical power is a number fitted to part of that curve, roughly the efforts from 3 to 20 minutes, that estimates the power you can sustain for a long time without tiring quickly.'},
 {q: 'How long a period should a power curve cover?',
  a: 'About 90 days is a common choice: long enough to include all-out efforts at several durations, short enough to show your fitness now. An all-time curve keeps old records that may not reflect your fitness today.'},
 {q: 'Why is my power curve lower indoors?',
  a: 'Many riders produce less power on a trainer than outdoors, because of heat in still air, a bike that doesn’t move under you, and differences between a trainer’s power reading and a power meter’s. Compare indoor periods with indoor periods, or expect the winter curve to sit a little lower.'},
];

const DECOUPLING_FAQ = [
 {q: 'Can I measure aerobic decoupling on an indoor trainer?',
  a: 'Yes, and it’s often the easiest place to do it, because ERG mode holds power steady for you. Indoors you don’t get cooling airflow, so use a fan and keep the room temperature similar between tests. Otherwise heat drift will raise the number.'},
 {q: 'What does a negative decoupling number mean?',
  a: 'Your power per heartbeat was higher in the second half than the first. It usually means the first half included an easy warm-up, where heart rate is high for the low power you’re riding, or that conditions got cooler as the ride went on. It doesn’t mean you got fitter during the ride. Start measuring after the warm-up and keep power steady in both halves.'},
 {q: 'Is aerobic decoupling the same as durability?',
  a: 'They’re related but measure different things. Durability is how much of your fresh power you can still produce after a lot of work, such as your best 20 minutes after 2,000 kJ. Aerobic decoupling is how much harder your heart works to hold the same steady power over an hour or two. A rider can do well on one and less well on the other, so they’re worth tracking side by side.'},
];

const DURABILITY_FAQ = [
 {q: 'Is durability the same as endurance?',
  a: 'Not quite. Endurance usually means being able to ride for a long time. Durability is narrower: how much of your fresh power you can still produce after a lot of work. Two riders can both finish a 5-hour ride, but one can still hold 95% of their fresh 20-minute power at the end and the other only 85%.'},
 {q: 'Does durability matter for short races like criteriums?',
  a: 'Less. A one-hour criterium at an average of 250 W is about 900 kJ of work, below the first level most durability measures start at. Fatigue still builds in a crit, but it comes mostly from repeated hard surges rather than total work, which the critical power and W′ model describes better.'},
 {q: 'Should I use kJ or kJ per kilogram?',
  a: 'Use plain kilojoules to track yourself over time, because your weight changes little from week to week. Use kJ per kilogram to compare riders of different sizes, as the research on professionals does: 3,000 kJ is about 55 kJ/kg for a 55 kg climber but 35 kJ/kg for an 85 kg rider.'},
];

const CP_FAQ = [
 {q: 'Is critical power the same as FTP?',
  a: 'No, though they are close. Both mark roughly the highest power you can sustain for a long time. In one study of trained cyclists, critical power averaged 7 W higher than FTP, but for individual riders the difference ranged from about 19 W lower to 33 W higher. Use one or the other consistently rather than swapping between them.'},
 {q: 'What happens when W′ runs out?',
  a: 'You can no longer hold any power above critical power. You can keep riding, but only at or below critical power until some W′ has come back. In a race, that is the moment you get dropped from a surge you would have followed earlier.'},
 {q: 'Why do apps show different W′ balance numbers for the same ride?',
  a: 'Because they start from different estimates of critical power and W′, and use different versions of the W′ balance model. A few watts’ difference in critical power changes how fast W′ drains and refills. Compare rides within one app rather than between apps.'},
];

const GEARING_FAQ = [
 {q: 'Is a compact chainset enough for hilly rides?',
  a: 'It depends on your speed on the steepest climbs, not on the chainset alone. A compact (50/34) with a 28-tooth cog suits a rider climbing at around 3 W/kg on gradients up to about 8%. Riders who climb slower, or face longer and steeper roads, usually need a bigger largest cog as well.'},
 {q: 'Does a lower gear make climbing easier?',
  a: 'It makes each pedal stroke lighter, because you turn the cranks faster for the same speed. The power to climb at a given speed stays the same; a lower gear lets you produce it at a cadence you can sustain.'},
 {q: 'Should I stand up on steep climbs instead?',
  a: 'Standing lets you use your body weight for short, steep sections, and many riders alternate between sitting and standing. On a long climb, being able to sit at a sustainable cadence is what makes the climb manageable, which is what the right gearing provides.'},
];

const ERG_FAQ = [
 {q: 'Is ERG mode cheating?',
  a: 'No. ERG holds the power so you don’t have to pace it, but your body still produces every watt. The training effect of an interval at a given power is the same; what you miss is practice at pacing, which is why many riders do some sessions without it.'},
 {q: 'Why does my power read higher than the target in ERG?',
  a: 'Usually the target is below the trainer’s minimum resistance in that gear. Shift to an easier gear or a smaller chainring. If the power reading is unsteady instead, check that the app is reading power from one device, not mixing a power meter and the trainer.'},
 {q: 'Which gear should I use in ERG mode?',
  a: 'One that lets you hold your normal cadence comfortably, usually a middle gear. A bigger gear spins the flywheel faster, which smooths changes in resistance but makes very easy targets harder to reach; a small gear does the opposite.'},
];

const SEASON_FAQ = [
 {q: 'How do I plan a season with several races?',
  a: 'Rank them. Many coaches give each race a priority: a full taper only for the one or two that matter most, a few easier days before the next tier, and no change at all for races used as training. Racing every weekend leaves little room for a long build, so most riders accept that only some races will be peaks.'},
 {q: 'How long should a base phase be?',
  a: 'As long as the time to the event allows after the build and taper. With 16 weeks to go, about half of it is a common split. A shorter base still works; it just limits how much the build can add.'},
 {q: 'Should I taper for a short event like a criterium?',
  a: 'Usually yes, often for a shorter time. A week of reduced volume with some race-pace efforts is a common approach for a short, intense race. The tapering studies behind the two-week guideline weren’t specific to criteriums, so treat the length as a starting point.'},
];

const TID_FAQ = [
 {q: 'Is zone 2 training the same as polarized training?',
  a: 'No. In cycling, “zone 2” usually means an endurance ride in a five- or six-zone system, which falls in the easy zone 1 of the three-zone model. Polarized training uses a lot of easy riding like that, but it also includes hard interval sessions. Long easy rides on their own are endurance training.'},
 {q: 'Is riding at tempo or sweet spot a waste of time?',
  a: 'No. Moderate work is the middle layer of a pyramidal plan, and both pyramidal and polarized distributions have produced improvements in studies. The usual problem is easy rides that drift into tempo every day and leave too little energy for the planned hard work.'},
 {q: 'Can I follow a polarized or pyramidal plan with heart rate instead of power?',
  a: 'Yes. The three zones are defined by physiological thresholds, so they can be set with heart rate as well as power. Expect heart rate to show fewer hard minutes during short intervals, because it rises more slowly than power.'},
];

const FTP_TEST_FAQ = [
 {q: 'Can I estimate FTP without doing a test?',
  a: 'Yes, roughly. A hard, steady effort of 20 minutes or more from a recent race or ride gives a usable estimate with the same 95% factor, as long as you rode it all-out and evenly. Some bike computers and apps also estimate FTP from ride data. Those estimates are convenient but less controlled than a dedicated test.'},
 {q: 'How do I find my threshold without a power meter?',
  a: 'Use heart rate instead. A 30-minute test gives your lactate threshold heart rate (LTHR), and heart rate zones are set as a percentage of it. SurgeIQ Lab’s heart rate zones guide explains the test and the zones.'},
 {q: 'Why did my ramp test give a higher FTP than my 20-minute test?',
  a: 'A ramp test ends after a few minutes near your maximum, so strong short-term power raises the result. The 20-minute test leans more on sustained aerobic power. Neither number is wrong, but they aren’t interchangeable. Pick one protocol and track that.'},
 {q: 'Should FTP be tested on a climb or on the flat?',
  a: 'Either works if the road lets you ride without stopping. Many riders produce a little more power climbing, because the steady resistance is easier to push against. Use the same kind of road each time.'},
];

const SWEET_SPOT_FAQ = [
 {q: 'Is sweet spot the same as tempo?',
  a: 'No. Tempo is 75–90% of FTP in the zones SurgeIQ Lab uses, and sweet spot overlaps only its upper end before running into the bottom of the threshold zone. Sweet spot is harder than most tempo riding and is usually done in shorter blocks.'},
 {q: 'How often can I do sweet spot workouts?',
  a: 'Many plans use one to three sweet spot sessions a week, with easy days between them. How many you can absorb depends on your total training, sleep and other stress. If easy rides start to feel hard, do fewer.'},
 {q: 'Should I adjust sweet spot targets when my FTP changes?',
  a: 'Yes. Sweet spot is a percentage of FTP, so when your FTP goes up or down, the watts for the same session change with it. Workouts written as %FTP update automatically when you change the FTP on your bike computer or in your plan.'},
];

// Plain text: follow-up questions the training load guide's body doesn't answer outright.
const LOAD_FAQ = [
 {q: 'What is a good fitness number?',
  a: 'There isn’t one. Fitness is an average of your own training load, so it depends on how much you train, your FTP and how load is calculated. Two riders with the same number can be very different. Compare your fitness with your own history, not with other riders.'},
 {q: 'How negative should form get?',
  a: 'There is no universal limit. Form below zero during a hard week is normal. A dip that stays deep for weeks, especially with poor sleep, low motivation or falling performance, is a sign to ease off. Use form alongside how you feel, not instead of it.'},
 {q: 'Why does my fitness drop in a rest week?',
  a: 'Fitness is a running average of daily load, so any week with less training lowers it a little. The drop in a single easy week is small, and fatigue falls much faster, which is why form recovers. The fitness you built doesn’t disappear in a few easy days.'},
];

// Plain text: follow-up questions the cadence guide's body doesn't answer outright.
const CADENCE_FAQ = [
 {q: 'Do I need a cadence sensor?',
  a: 'Only to see the number. Many power meters and smart trainers report cadence; otherwise a small sensor on the crank does. You can still ride cadence drills by feel without one, but a cadence target in a workout needs a sensor to show whether you are in range.'},
 {q: 'Is high-cadence pedalling always better?',
  a: 'No. A higher cadence lowers the force on each pedal stroke but raises the cost of moving your legs faster. Which works better depends on the rider, the power and the terrain. Riders differ widely, and there is no cadence that suits everyone.'},
 {q: 'Why does my cadence drop on climbs?',
  a: 'On a steep climb you go slower, so in your lowest gear the cranks turn more slowly for the same power. Lower gearing lets you keep a higher cadence uphill if you prefer it.'},
];

// Plain text: follow-up questions the climb pacing guide's body doesn't answer outright.
const PACING_FAQ = [
 {q: 'Should I stand or sit on a long climb?',
  a: 'Most riders sit for most of a long climb and stand for short steep ramps or to stretch their legs. Standing lets you use your body weight and change muscles, but on a long climb it usually costs more energy at the same speed. Mix the two as the gradient and your legs suggest.'},
 {q: 'How do I pace a climb without a power meter?',
  a: 'Use perceived effort: start at a pace you could talk in short sentences and hold it until the last few minutes. Heart rate helps after the first few minutes, once it has caught up with the effort. Speed is the least useful guide, because it changes with every bend and ramp.'},
 {q: 'Does the same advice apply to short climbs?',
  a: 'Partly. On climbs of a few minutes you can ride well above FTP, and in a race positioning and attacks matter more than even pacing. Even pacing matters most on climbs long enough that going too hard early cannot be recovered before the top.'},
];

export const PAGES: PageMeta[] = [
 {path: '/', kind: 'website', sitemap: true, crumbs: [],
  title: 'Free Cycling Stats, Power Zones & Structured Workouts',
  description: 'Your cycling stats without another subscription: power zones in watts, workout load estimates, FIT files for your bike computer, and what the numbers mean.'},

 {path: '/training/', kind: 'hub', sitemap: true, crumbs: [TRAINING],
  title: 'Structured Training: Plans, Intensity, Recovery & Progression',
  description: 'How structured endurance training fits together: workout structure, intensity, recovery, progression, consistency and balancing easy and hard training.'},
 {path: '/cycling/', kind: 'hub', sitemap: true, crumbs: [CYCLING],
  title: 'Cycling Training Plans & Structured Workouts',
  description: 'FTP-based cycling training explained: power, heart-rate and cadence targets, the main workout types with real examples, and getting workouts onto a bike computer.'},

 // Only a few tools so far: a navigation page, not a destination. Index once it offers more.
 {path: '/tools/', kind: 'hub', sitemap: false, noindex: true, crumbs: [TOOLS],
  title: 'Cycling Training Tools',
  description: 'Free cycling training tools with no signup or subscription: power and heart rate zone calculators, climb and gear calculators, a training load planner and a workout builder that exports FIT files.'},
 {path: '/tools/power-zones/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Power zone calculator', '/tools/power-zones/')],
  published: PUBLISHED, updated: TOOLS_PUBLISHED,
  title: 'Free Cycling Power Zone Calculator (FTP Zones)',
  description: 'Free, no signup: enter your FTP or an FTP test result to get your cycling power zones in watts and W/kg, what each zone is for, and how to use them.'},
 {path: '/tools/workout-builder/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Workout builder', '/tools/workout-builder/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Free Structured Cycling Workout Builder with FIT Export',
  description: 'Build a structured cycling workout for free: warmup, intervals, repeats and cooldown. See it charted, estimate training load, and download a FIT workout file.'},

 {path: '/tools/climb-calculator/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Climb calculator', '/tools/climb-calculator/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Free Cycling Climb Calculator: Time, Power, VAM & W/kg',
  description: 'Estimate how long a climb takes at your power, or the watts you need for a target time. Free, no signup: speed, VAM, W/kg and where your power goes.'},

 {path: '/tools/heart-rate-zones/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Heart rate zone calculator', '/tools/heart-rate-zones/')],
  published: TOOLS_PUBLISHED, updated: TOOLS_PUBLISHED,
  title: "Free Cycling Heart Rate Zone Calculator (LTHR or Max HR)",
  description: "Free, no signup: get your cycling heart rate zones in bpm from threshold heart rate (LTHR), maximum heart rate or heart rate reserve, and how to use them."},

 {path: '/tools/gear-calculator/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Gear calculator', '/tools/gear-calculator/')],
  published: TOOLS_PUBLISHED, updated: TOOLS_PUBLISHED,
  title: "Free Bike Gear Calculator: Speed at Cadence & Gear Inches",
  description: "Free, no signup: enter chainrings, cassette and tyre size to see speed at any cadence, metres per pedal turn, gear inches and the jump between cogs."},

 {path: '/tools/training-load-planner/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Training load planner', '/tools/training-load-planner/')],
  published: TOOLS_PUBLISHED, updated: TOOLS_PUBLISHED,
  title: "Free Training Load Planner: Fitness, Fatigue and Form",
  description: "Free, no signup: plan a cycling training block in hours a week and see how fitness, fatigue and form respond, with build weeks and easy weeks."},

 {path: '/guides/', kind: 'hub', sitemap: true, crumbs: [GUIDES],
  title: 'Cycling Training Guides',
  description: 'In-depth guides to structured cycling training: FTP and power zones, reading workouts, getting workouts onto a Garmin Edge, workout types and recovery.'},
 {path: '/guides/structured-training/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Structured training', '/guides/structured-training/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Understanding Structured Training',
  description: 'What makes a workout "structured", why structure helps, and how warmups, intervals, recoveries and targets combine into sessions and multi-week plans.'},
 {path: '/guides/ftp-and-power-zones/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FTP and power zones', '/guides/ftp-and-power-zones/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Cycling FTP and Power Zones Explained',
  description: 'What functional threshold power (FTP) is, how it is commonly estimated, how power zones are derived from it, and the limits of zone-based training.'},
 {path: '/guides/indoor-vs-outdoor-power/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Indoor vs outdoor power', '/guides/indoor-vs-outdoor-power/')],
  published: INDOOR_PUBLISHED, updated: INDOOR_PUBLISHED, faq: INDOOR_FAQ,
  title: 'Why Is My Power Lower Indoors? Indoor vs Outdoor Power',
  description: 'Many riders hold less power on a trainer than on the road, but not all. Why the gap happens, how big it can be, and how to set targets and test fairly.'},
 {path: '/guides/normalized-power/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Normalized power', '/guides/normalized-power/')],
  published: NP_PUBLISHED, updated: NP_PUBLISHED, faq: NP_FAQ,
  title: 'Why Is Normalized Power Higher Than Average Power?',
  description: 'Normalized power counts hard efforts for more than easy riding, so it sits above average power on varied rides. Intensity factor is NP divided by FTP.'},
 {path: '/guides/critical-power-w-prime/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Critical power and W′', '/guides/critical-power-w-prime/')],
  published: CP_PUBLISHED, updated: CP_PUBLISHED, faq: CP_FAQ,
  title: 'What Is W′ (W Prime)? Critical Power in Cycling',
  description: 'Critical power is the most you can hold without draining a fixed reserve called W′. How surges spend W′, how it refills, and how to estimate both.'},
 {path: '/guides/cycling-warm-up/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Cycling warm-up', '/guides/cycling-warm-up/')],
  published: WARMUP_PUBLISHED, updated: WARMUP_PUBLISHED, faq: WARMUP_FAQ,
  title: 'How Long Should a Cycling Warm-Up Be? What to Include',
  description: 'Most cycling warm-ups need 10 to 20 minutes: an easy build, a few short hard efforts, then a few easy minutes. How to fit it to the session or race.'},
 {path: '/guides/power-curve/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Power curve', '/guides/power-curve/')],
  published: POWER_CURVE_PUBLISHED, updated: POWER_CURVE_PUBLISHED, faq: POWER_CURVE_FAQ,
  title: 'What Is a Power Curve? How to Read Yours in Cycling',
  description: 'A power curve plots your best average power for every duration in a period. How to read its shape, compare two periods and spot gaps that aren’t real.'},
 {path: '/guides/cycling-durability/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Durability', '/guides/cycling-durability/')],
  published: DURABILITY_PUBLISHED, updated: DURABILITY_PUBLISHED, faq: DURABILITY_FAQ,
  title: 'What Is Durability in Cycling? Power After Hours of Work',
  description: 'Durability is how much power you keep after hours of riding. How it’s measured in kJ, what studies of pros show, and how to test your own.'},
 {path: '/guides/aerobic-decoupling/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Aerobic decoupling', '/guides/aerobic-decoupling/')],
  published: DECOUPLING_PUBLISHED, updated: DECOUPLING_PUBLISHED, faq: DECOUPLING_FAQ,
  title: 'What Is Aerobic Decoupling? Heart Rate Drift in Cycling',
  description: 'Aerobic decoupling is how far your power per heartbeat falls from the first half of a steady ride to the second. How to work it out and read the number.'},
 {path: '/guides/efficiency-factor/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Efficiency Factor', '/guides/efficiency-factor/')],
  published: EF_PUBLISHED, updated: EF_PUBLISHED, faq: EF_FAQ,
  title: 'What Is Efficiency Factor in Cycling? Power per Heartbeat',
  description: 'Efficiency Factor is normalized power divided by average heart rate. How to track it on similar easy rides, and why heat, intensity and fatigue move it.'},
 {path: '/guides/over-under-intervals/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Over-under intervals', '/guides/over-under-intervals/')],
  published: OVER_UNDER_PUBLISHED, updated: OVER_UNDER_PUBLISHED, faq: OVER_UNDER_FAQ,
  title: 'Over-Under Intervals: How Hard and Why Cyclists Do Them',
  description: 'Over-unders alternate just below and just above FTP with no rest between. Targets for any FTP, why coaches use them, and how to build and progress them.'},
 {path: '/guides/time-off-cycling/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Time off the bike', '/guides/time-off-cycling/')],
  published: TIME_OFF_PUBLISHED, updated: TIME_OFF_PUBLISHED, faq: TIME_OFF_FAQ,
  title: 'How Much Cycling Fitness Do You Lose in a Break?',
  description: 'VO2max fell about 7% after three weeks off in one study, far less than a fitness chart suggests. What fades first, what lasts and how to return.'},
 {path: '/guides/rpe-cycling/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('RPE', '/guides/rpe-cycling/')],
  published: RPE_PUBLISHED, updated: RPE_PUBLISHED, faq: RPE_FAQ,
  title: 'RPE in Cycling: How to Rate Effort From 1 to 10',
  description: 'RPE rates how hard a ride feels from 1 to 10. See what each number means by power zone, how to rate a ride, and what a rising RPE can tell you.'},
 {path: '/guides/carbs-per-hour-cycling/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Carbs per hour', '/guides/carbs-per-hour-cycling/')],
  published: CARBS_PUBLISHED, updated: CARBS_PUBLISHED, faq: CARBS_FAQ,
  title: 'How Many Carbs per Hour Should You Eat on a Bike Ride?',
  description: 'Nothing under an hour, 30–60 g of carbohydrate an hour on 1–2.5 h rides, 60–90 g on longer or harder ones, and how to eat that much comfortably.'},
 {path: '/guides/gearing-for-climbs/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Gearing for climbs', '/guides/gearing-for-climbs/')],
  published: GEARING_PUBLISHED, updated: GEARING_PUBLISHED, faq: GEARING_FAQ,
  title: 'Gearing for Climbs: How Low Do Your Gears Need to Go?',
  description: 'Your climbing speed sets the gear you need. Work out speed from W/kg and gradient, pick a cadence you can hold, then find the chainring and cog to match.'},
 {path: '/guides/erg-vs-slope-mode/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('ERG vs slope mode', '/guides/erg-vs-slope-mode/')],
  published: ERG_PUBLISHED, updated: ERG_PUBLISHED, faq: ERG_FAQ,
  title: 'ERG Mode vs Slope Mode: Riding Workouts on a Trainer',
  description: 'ERG mode holds your watts for you; slope mode leaves them to you. When to use each for intervals, sprints and pacing, and how workout files set the watts.'},
 {path: '/guides/season-periodization/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Season periodization', '/guides/season-periodization/')],
  published: SEASON_PUBLISHED, updated: SEASON_PUBLISHED, faq: SEASON_FAQ,
  title: 'Cycling Periodization: Base, Build, Peak and Taper',
  description: 'How to plan a cycling season backwards from your event: a base of easy volume, a build of race-specific work, and a two-week taper that keeps intensity.'},
 {path: '/guides/polarized-vs-pyramidal-training/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Polarized vs pyramidal', '/guides/polarized-vs-pyramidal-training/')],
  published: TID_PUBLISHED, updated: TID_PUBLISHED, faq: TID_FAQ,
  title: 'Polarized vs Pyramidal Training: Splitting Intensity',
  description: 'Polarized and pyramidal training both keep most riding easy; they differ in where the hard work goes. What the research shows and how to split your week.'},
 {path: '/guides/ftp-test/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FTP test', '/guides/ftp-test/')],
  published: FTP_TEST_PUBLISHED, updated: FTP_TEST_PUBLISHED, faq: FTP_TEST_FAQ,
  title: 'How to Test Your FTP: 20-Minute, Ramp and 8-Minute',
  description: 'How the 20-minute, ramp and 8-minute FTP tests work, how each converts to FTP, how to prepare and pace one, and how often to retest your zones.'},
 {path: '/guides/read-a-structured-workout/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Reading a structured workout', '/guides/read-a-structured-workout/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'How to Read a Structured Cycling Workout',
  description: 'Decode workout notation like "4 × 5 min @ 105–110% FTP / 3 min": step types, repeat blocks, target ranges, ramps, cadence and the workout chart.'},
 {path: '/guides/fit-workout-files/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FIT workout files', '/guides/fit-workout-files/')],
  published: PUBLISHED, updated: '2026-12-28',
  title: 'What Is a FIT Workout File? How Structured Workouts Reach a Bike Computer',
  description: 'How a structured cycling workout becomes a FIT workout file: workout vs activity files, workout steps, how power and heart-rate targets and repeats are stored.'},
 {path: '/guides/export-workout-to-garmin/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Export a workout to Garmin', '/guides/export-workout-to-garmin/')],
  published: GARMIN_PUBLISHED, updated: '2026-12-28', faq: GARMIN_EXPORT_FAQ,
  title: 'How to Export a Cycling Workout to Your Garmin Edge',
  description: 'Get a structured workout from SurgeIQ Lab onto a Garmin Edge for tomorrow’s ride: download the FIT file, copy it over USB or rebuild it in Garmin Connect.'},
 {path: '/guides/send-workout-to-garmin-edge/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Send a workout from Garmin Connect', '/guides/send-workout-to-garmin-edge/')],
  published: GARMIN_PUBLISHED, updated: GARMIN_PUBLISHED,
  title: 'How to Send a Workout From Garmin Connect to Your Edge',
  description: 'Build a cycling workout in Garmin Connect on your phone or the website, send it to your Edge, and make sure it has actually synced before you ride.'},
 {path: '/guides/start-workout-garmin-edge/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Start a workout on your Edge', '/guides/start-workout-garmin-edge/')],
  published: GARMIN_PUBLISHED, updated: GARMIN_PUBLISHED,
  title: 'How to Start a Structured Workout on a Garmin Edge',
  description: 'Where to find a workout on an Edge 540, 840, 1040 or 1050, how to start it, what the screen shows, and how to skip, repeat or end a step mid-ride.'},
 {path: '/guides/garmin-training-calendar/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Garmin training calendar', '/guides/garmin-training-calendar/')],
  published: GARMIN_PUBLISHED, updated: '2026-12-28',
  title: 'How to Put a Cycling Training Plan on the Garmin Calendar',
  description: 'How a week of cycling workouts gets onto the Garmin Connect calendar and your Edge, what Garmin supports, and what SurgeIQ Lab can and can’t do today.'},
 {path: '/guides/garmin-workout-targets/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Garmin workout targets', '/guides/garmin-workout-targets/')],
  published: GARMIN_PUBLISHED, updated: GARMIN_PUBLISHED,
  title: 'Power, Heart Rate and Cadence Targets in Garmin Workouts',
  description: 'What power, heart-rate and cadence targets look like on a Garmin Edge, when each makes sense, and why the FTP on your Edge decides the watts you see.'},
 {path: '/guides/structured-workouts-outdoors/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Intervals outdoors', '/guides/structured-workouts-outdoors/')],
  published: GARMIN_PUBLISHED, updated: GARMIN_PUBLISHED,
  title: 'How to Ride Structured Interval Workouts Outdoors',
  description: 'The same workout rides differently on the road. Match intervals to terrain, deal with lights and descents, and know when to change or stop the session.'},
 {path: '/guides/garmin-workout-troubleshooting/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Garmin workout troubleshooting', '/guides/garmin-workout-troubleshooting/')],
  published: GARMIN_PUBLISHED, updated: GARMIN_PUBLISHED, faq: GARMIN_TROUBLE_FAQ,
  title: 'Garmin Workout Not Showing on Your Edge? Troubleshooting',
  description: 'Fixes for Garmin workout problems: missing on the Edge, constant target alerts, FTP changes, skipping intervals, and files Garmin Connect won’t import.'},
 {path: '/guides/endurance-threshold-vo2/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Endurance, threshold and VO2max', '/guides/endurance-threshold-vo2/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Endurance vs Threshold vs VO2max Workouts',
  description: 'What endurance, threshold and VO2max cycling workouts are for, how each is typically structured, and how they fit together in a training week.'},
 {path: '/guides/recovery-in-training-plans/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Recovery in training plans', '/guides/recovery-in-training-plans/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'How Recovery Fits Into a Training Plan',
  description: 'Recovery at every level of a plan: between intervals, recovery rides, rest days and lighter weeks — and how to adjust when you are not absorbing training.'},
 {path: '/guides/watts-per-kilogram/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Watts per kilogram', '/guides/watts-per-kilogram/')],
  published: WKG_PUBLISHED, updated: WKG_PUBLISHED, faq: WKG_FAQ,
  title: 'Watts per Kilogram (W/kg) in Cycling Explained',
  description: 'What W/kg is, why it predicts climbing speed but not flat speed, how FTP W/kg ratings work, and how to raise yours without putting your health at risk.'},
 {path: '/guides/heart-rate-zones/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Heart rate zones', '/guides/heart-rate-zones/')],
  published: HR_PUBLISHED, updated: HR_PUBLISHED, faq: HR_FAQ,
  title: 'Heart Rate Zones for Cycling: How to Set and Use Them',
  description: 'How to set cycling heart rate zones from a threshold test or maximum heart rate, why zone systems disagree, and when heart rate beats power as a target.'},
 {path: '/guides/sweet-spot-training/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Sweet spot training', '/guides/sweet-spot-training/')],
  published: SWEET_SPOT_PUBLISHED, updated: SWEET_SPOT_PUBLISHED, faq: SWEET_SPOT_FAQ,
  title: 'Sweet Spot Training: What It Is and When to Use It',
  description: 'What sweet spot training is (84–97% or 88–94% of FTP), why coaches use it, how to structure sessions, and why it works best as one part of a plan.'},
 {path: '/guides/training-load-fitness-fatigue/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Training load, fitness and fatigue', '/guides/training-load-fitness-fatigue/')],
  published: LOAD_PUBLISHED, updated: LOAD_PUBLISHED, faq: LOAD_FAQ,
  title: 'Training Load, Fitness and Fatigue Explained',
  description: 'How training load scores a ride, how fitness and fatigue average it over 42 and 7 days, what form means, and how to use the trend to plan easy weeks.'},
 {path: '/guides/cycling-cadence/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Cycling cadence', '/guides/cycling-cadence/')],
  published: CADENCE_PUBLISHED, updated: CADENCE_PUBLISHED, faq: CADENCE_FAQ,
  title: 'Cycling Cadence: Is There a Best RPM?',
  description: 'What cycling cadence is, how it trades against pedal force, why no single rpm is best for everyone, and how cadence targets work in structured workouts.'},
 {path: '/guides/pacing-a-climb/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Pacing a climb', '/guides/pacing-a-climb/')],
  published: PACING_PUBLISHED, updated: PACING_PUBLISHED, faq: PACING_FAQ,
  title: 'How to Pace a Long Climb on a Bike',
  description: 'Pick a target power by climb length, hold it evenly, push slightly harder on steep sections, and avoid the fast start, with numbers from a climb model.'},

 {path: '/guides/berkeley-omnium/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Berkeley Omnium', '/guides/berkeley-omnium/')],
  published: RACING_PUBLISHED, updated: RACING_PUBLISHED, faq: OMNIUM_FAQ,
  title: 'Racing the Berkeley Omnium: Berkeley Hills Road Race & Berkeley Streets Criterium',
  description: 'A rider’s guide to the Berkeley Omnium, the Bay Area’s two-day race weekend: the historic Berkeley Hills Road Race, the Berkeley Streets Criterium, and how to train for both.'},
 {path: '/guides/norcal-race-calendar/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('NorCal race calendar', '/guides/norcal-race-calendar/')],
  published: CALENDAR_PUBLISHED, updated: CALENDAR_PUBLISHED, faq: CALENDAR_FAQ,
  title: 'NorCal Road Race Calendar 2027: Dates and Registration',
  description: 'Northern California road race dates for 2027, from January criteriums to the Oakland Grand Prix, with organizer and BikeReg links and how to plan around them.'},
 {path: '/guides/road-race-vs-criterium/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Road race vs criterium', '/guides/road-race-vs-criterium/')],
  published: RACING_PUBLISHED, updated: RACING_PUBLISHED,
  title: 'Road Race vs Criterium: What’s Different and How to Train for Each',
  description: 'How road races and criteriums differ in course, tactics and power demands, and how to train for long climbing races versus repeated crit surges and sprints.'},

 {path: '/athletes/', kind: 'website', sitemap: true, crumbs: [crumb('For athletes', '/athletes/')],
  title: 'SurgeIQ Lab for Self-Coached Cyclists',
  description: 'Plan, structure, ride and track: how self-coached cyclists use SurgeIQ Lab to turn a training plan into workouts they can follow on a bike computer.'},
 {path: '/coaches/', kind: 'website', sitemap: true, crumbs: [crumb('For coaches', '/coaches/')],
  title: 'SurgeIQ Lab for Cycling Coaches',
  description: 'Author structured workouts and multi-week plans once, assign them to athletes as drafts, review, publish — and athletes export them to their own bike computers.'},

 {path: '/accounts/', kind: 'website', sitemap: true, crumbs: [crumb('Free accounts', '/accounts/')], faq: ACCOUNT_FAQ,
  title: 'Free Accounts, Invite-Only for Now: Save Workouts, Plans & Rides',
  description: `Free cycling stats, no subscription. Free accounts save workouts and plans, ${STRAVA_ENABLED ? 'import rides from Strava' : 'keep the rides you upload'} and track training load. Request an invite.`},

 {path: '/about/', kind: 'trust', sitemap: true, crumbs: [crumb('About', '/about/')],
  title: 'About SurgeIQ Lab', description: 'Why SurgeIQ Lab exists, what it does today, what it does not do yet, and how the public guides and tools are written.'},
 {path: '/contact/', kind: 'trust', sitemap: true, crumbs: [crumb('Contact', '/contact/')],
  title: 'Contact SurgeIQ Lab', description: 'How to reach SurgeIQ Lab with questions, bug reports, data requests or corrections to our guides.'},
 {path: '/privacy/', kind: 'trust', sitemap: true, crumbs: [crumb('Privacy', '/privacy/')],
  published: PUBLISHED, updated: '2026-12-31',
  title: 'Privacy Policy', description: 'What data SurgeIQ Lab stores, why, who can see it, how long it is kept, the cookies it uses, and your privacy rights.'},
 {path: '/health-data-privacy/', kind: 'trust', sitemap: true, crumbs: [crumb('Health data privacy', '/health-data-privacy/')],
  published: '2026-10-12', updated: '2026-12-28',
  title: 'Consumer Health Data Privacy Policy', description: 'The heart-rate, power and training data SurgeIQ Lab collects, why, who it is shared with, and how to access or delete it.'},
 {path: '/accessibility/', kind: 'trust', sitemap: true, crumbs: [crumb('Accessibility', '/accessibility/')],
  published: '2026-10-12', updated: '2026-10-12',
  title: 'Accessibility Statement', description: 'How accessible SurgeIQ Lab is, its known limitations, and how to report an accessibility problem.'},
 {path: '/terms/', kind: 'trust', sitemap: true, crumbs: [crumb('Terms', '/terms/')],
  published: PUBLISHED, updated: '2026-12-31',
  title: 'Terms of Use', description: 'The terms for using SurgeIQ Lab, including the fitness disclaimer, accounts, your content and third-party services.'},
];

// The page for an address that doesn't exist. Not in PAGES: it has no URL of its own, so it's never in the sitemap or
// given a canonical URL.
export const NOT_FOUND: PageMeta = {
 path: '/404.html', kind: 'website', sitemap: false, noindex: true, crumbs: [],
 title: 'Page not found', description: 'There’s no page at this address.',
};

export function pageMeta(path: string): PageMeta {
 const normalized = path.endsWith('/') ? path : path + '/';
 const meta = PAGES.find(p => p.path === normalized);
 if (!meta) throw new Error(`No public page metadata for ${path}`);
 return meta;
}

export const fullTitle = (meta: PageMeta) => meta.path === '/' ? `${SITE_NAME} — ${meta.title}` : `${meta.title} | ${SITE_NAME}`;
