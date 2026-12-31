import React from 'react';
import {Link} from 'react-router-dom';
import {PageHead, PublicLayout} from '../components';
import {CHALLENGES_ENABLED, DEVICES_OFFERED, EVENTS_ENABLED, GARMIN_ENABLED, STRAVA_ENABLED, WAHOO_ENABLED} from '../../features';
import {DEVICE_SYNC, pageMeta} from '../site';

const env = (import.meta as any).env || {};
const CONTACT_EMAIL: string | undefined = env.VITE_CONTACT_EMAIL;
const ADS_ENABLED = Boolean(env.VITE_ADSENSE_CLIENT);
const GA_ENABLED = Boolean(env.VITE_GA_MEASUREMENT_ID);
const ERROR_REPORTS_ENABLED = Boolean(env.VITE_SENTRY_DSN);
// Those a rider can't connect yet, and the ways to bring rides in.
const DEVICES_OFF = [!GARMIN_ENABLED && 'Garmin', !WAHOO_ENABLED && 'Wahoo'].filter(Boolean).join(' and ');
const RIDE_SOURCES = [STRAVA_ENABLED && 'Strava', WAHOO_ENABLED && 'Wahoo'].filter(Boolean).join(', ');
const JOINING_ENABLED = EVENTS_ENABLED || CHALLENGES_ENABLED;

function TrustPage({path, lede, children}: {path: string; lede: string; children: React.ReactNode}) {
 const meta = pageMeta(path);
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede={lede}/>
   <div className="wrap" style={{paddingBlock: '28px 72px'}}><div className="prose">{children}</div></div>
  </PublicLayout>
 );
}

function ContactLink() {
 return CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : <Link to="/contact/">our contact page</Link>;
}

export function AboutPage() {
 return (
  <TrustPage path="/about/" lede="SurgeIQ Lab exists to close the gap between a training plan and the ride you actually do.">
   <h2>The problem</h2>
   <p>
    Plenty of training plans are written as notes: “sweet spot intervals, around an hour”. That leaves the rider to decide on the day what
    the intervals are, how long, and how hard — and a bike computer can’t help with any of it. Plans written that way are hard to follow,
    hard to repeat, and hard for a coach and athlete to agree on.
   </p>
   <h2>What SurgeIQ Lab does</h2>
   <ul>
    <li>Every ride is built from structured steps — durations and targets, with real repeat blocks.</li>
    <li>Plans arrange those workouts over weeks and apply them to a calendar.</li>
    <li>Workouts download as FIT workout files for bike computers, or .ZWO / .ERG for trainer apps.</li>
    {DEVICES_OFFERED && <li>{DEVICE_SYNC}</li>}
    <li>Coaches author plans once and assign them to athletes as drafts before publishing.</li>
    <li>Imported rides sit next to the plan, with load, zones and trends.</li>
    <li>The public tools and guides are free with no subscription, and accounts are free too, by invite for now.</li>
   </ul>
   <h2>What it doesn’t do (yet)</h2>
   <ul>
    {!DEVICES_OFFERED && <li>{DEVICE_SYNC}</li>}
    <li>Importing rides from Garmin{!WAHOO_ENABLED && ' or Wahoo'} is not available yet. {RIDE_SOURCES ? `Import rides from ${RIDE_SOURCES} or a FIT file` : 'Upload rides as FIT files'}.</li>
    <li>No running workouts with pace targets.</li>
    <li>It doesn’t diagnose, treat or give medical advice, and it doesn’t promise performance gains.</li>
   </ul>
   <h2>How we write the guides and tools</h2>
   <p>
    Guides are written to explain, not to fill pages: each one covers a topic we can explain properly and links to a tool that applies it.
    Technical claims about file formats cite the published specification. Tools use the same workout model and zone definitions as the app,
    so what you learn here matches what you see after signing in. Pages show when they were published, and the “updated” date changes only
    when the content does.
   </p>
   <p>Found a mistake? Tell us via <ContactLink/> — corrections are welcome.</p>
  </TrustPage>
 );
}

export function ContactPage() {
 return (
  <TrustPage path="/contact/" lede="Questions, bug reports, data requests or corrections to a guide — here’s how to reach us.">
   <h2>Email</h2>
   {CONTACT_EMAIL
    ? <p style={{fontSize: '1.2rem'}}><a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
    : <p data-contact-missing="">Our support address is being set up and will be published here before accounts open.</p>}
   <h2>What to include</h2>
   <ul>
    <li><strong>Bug reports:</strong> what you did, what you expected, what happened, and your browser.</li>
    <li><strong>Workout or FIT file problems:</strong> the workout name and your bike computer model.</li>
    <li><strong>Data requests</strong> (access, correction, deletion): most can be done yourself under Privacy &amp; data in My profile. Otherwise, write from the email address you sign in with. See the <Link to="/privacy/">privacy policy</Link>.</li>
    <li><strong>Privacy complaints:</strong> say that it’s a complaint. We acknowledge complaints within 30 days and reply as soon as we can.</li>
    <li><strong>Guide corrections:</strong> the page and the passage, with a source if you have one.</li>
   </ul>
   <p>Please don’t send passwords, and don’t use this address for medical emergencies.</p>
  </TrustPage>
 );
}

export function PrivacyPage() {
 return (
  <TrustPage path="/privacy/" lede="What SurgeIQ Lab stores, why, who else is involved, how long we keep it, and your rights. This policy describes how the product actually works today.">
   <h2>Who we are</h2>
   <p>
    SurgeIQ Lab (“we”) runs this website and app and is responsible for the personal data described here. For any privacy question,
    request or complaint, contact <ContactLink/>.
   </p>

   <h2>Browsing the public site</h2>
   <p>
    The public pages and tools (guides, the calculators and the workout builder) work without an account. Values you type into the
    calculators stay in your browser. When you download a FIT file from the workout builder, the workout is sent to our server only to build
    the file and is not stored.{GA_ENABLED
     ? ' We use Google Analytics on the public pages to count visits and see which guides and tools are used. It records the pages you view and which tool you open, never the values you type, and it isn’t loaded in the signed-in app.'
     : ' We don’t use analytics cookies.'}{ADS_ENABLED ? ' Advertising is described under “Advertising” below.' : GA_ENABLED ? '' : ' We don’t show advertising.'}
   </p>

   <p>
    Accounts are invite-only for now. If you ask for an invite, we keep the email address and the optional note you send, only to decide on
    and send your invite. Asking doesn’t create an account, and only the site owner sees the request.
   </p>

   <h2>Your account</h2>
   <ul>
    <li><strong>Sign-in details:</strong> your email address, the display name you choose, a hashed password (we never store the password itself), whether you signed up as an athlete or coach, and whether you’ve confirmed your email.</li>
    <li><strong>Age:</strong> your year of birth, so we can keep accounts to people 18 and older. We don’t store your full date of birth.</li>
    <li><strong>Profile:</strong> details you choose to add: gender, FTP, weight, heart-rate zones, weekly training hours, goal, target race date, home location, time zone and units. We keep a dated history of your FTP, weight and zones, so past rides are judged by the values you had then.</li>
    <li><strong>Training data:</strong> your workouts and plans, completion status, and daily figures such as load, form and readiness.</li>
    <li><strong>Daily check-ins:</strong> on days you fill one in, your resting heart rate, heart-rate variability, sleep, muscle soreness, weight, whether you’re well, sick or injured, and any note you write.</li>
    <li><strong>What you add to a ride:</strong> how hard it felt, a comment, the carbohydrate you ate, a route name, whether it was a race, and drag test results.</li>
    <li><strong>Goals, races and bikes:</strong> performance goals and past ones, races with their results and any course file you upload (including its route), and bikes with their parts.</li>
    <li><strong>Coaching:</strong> if you have a coach or are one, the messages between you, team announcements, feedback on rides and notes. A coach can keep private notes about you, including your goals and injury history, that you don’t see in the app.</li>
    <li><strong>Settings:</strong> the emails and alerts you’ve turned on, and which guides you’ve read.</li>
    <li><strong>Consent records:</strong> when you gave or withdrew consent to the processing of training and health-related data.</li>
   </ul>

   <h2>Health-related data</h2>
   <p>
    Heart rate, power, FTP, weight, your daily check-ins and the load and readiness figures we calculate can reveal things about your
    health, so we treat them as health data. We process them only with your explicit consent, given at sign-up, and only to run your training: to show it back to you,
    calculate zones, load and readiness, plan sessions, and show it to coaches you accept. If you mark yourself sick or injured, your plan
    is paused.
   </p>
   <p>
    You can withdraw consent in My profile at any time. That {STRAVA_ENABLED && 'disconnects Strava and '}deletes your rides with any coach feedback on them, FTP, weight and their history,
    heart-rate zones, power test results, readiness history, weekly summaries, daily check-ins and share links. Your plans and workouts stay until you delete your account, but without the targets, reasons and results we worked out from that data. Workouts you or a coach built keep what was typed into them. One with text from our plan pasted into it counts as a copy of the plan’s workout. An older copy, saved before we kept track of this, counts as the plan’s if our plan’s text is still in it, or if it’s a library workout with watt targets still named “Race pacing: …”. Otherwise it counts as yours. On workouts our plan or a race pacing plan wrote, and on copies of them, every line of the notes with a number in it is deleted, even if you or a coach typed it. The plan’s own effort ratings, interval lengths and strength exercises stay, except on copies saved to or added from your library. Lines without a number stay. In a step’s instructions, sentences with a number in them are deleted too, except effort ratings and other text that says nothing about you. A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”. Copies already on Garmin or Wahoo keep the targets they were sent with until they’re updated or removed there. Your goals stay too;
    a past goal loses the last value we recorded for it. Withdrawing doesn’t end your coaching: messages and a coach’s private notes stay until the coaching ends. A coach’s
    note on your goal stays until the note is cleared or the goal is changed or removed, and one on your power profile until it’s cleared or you delete your account.
    To have any of what stays removed sooner, contact <ContactLink/>. Washington, Nevada and Connecticut residents: see our{' '}
    <Link to="/health-data-privacy/">consumer health data policy</Link>.
   </p>

   <h2>Rides you upload</h2>
   <p>
    When you upload a ride’s FIT file, we store its name, sport type, start time, duration, distance, elevation gain, average and normalised
    power, average and maximum heart rate, average cadence, a training-load figure, the device that recorded it and its lap starts. We also
    store figures worked out from the recording, such as best power over set durations, time in zones, temperature and altitude, and where
    each climb starts and ends, with your time, power and heart rate on it.
   </p>
   <p>
    We keep the FIT file itself, including its GPS route and second-by-second data, only if you choose to keep it with the ride. You can
    remove a kept file at any time. While you keep it, a coach you’ve accepted can open the ride’s timeline from it, second by second, but
    can’t download the file, and sees the route only if you’ve turned on route maps. If you import a zip of FIT files, each file waits on our server until it has been read.
   </p>
   <p>
    If you turn on the street map under a route, your browser loads map images for that area from OpenStreetMap.
   </p>

   {STRAVA_ENABLED && <>
   <h2>Strava</h2>
   <p>
    Connecting Strava is optional. If you connect it, we ask Strava for read access to your activities, including ones you’ve marked private,
    and store the access and refresh tokens it issues (encrypted). For each imported activity we store the name, sport type, start time,
    duration, distance, elevation gain, average and normalised power, best power over set durations, average and maximum heart rate,
    average cadence, Strava’s relative effort, your description, and a training-load figure. We also store the heart-rate and power zones from
    your Strava account, and where each climb on a ride starts and ends. We don’t store GPS routes, maps or second-by-second data streams from
    Strava.
   </p>
   <p>
    When you disconnect Strava, or revoke access from Strava’s settings, we revoke our access and delete the tokens, zones and every
    activity imported from Strava. Weekly plans, power test results and workout results already worked out from those rides stay with your
    account. Activities you delete on Strava are deleted here too. Strava’s own privacy policy covers data on Strava.
   </p>
   </>}

   {DEVICES_OFF && <>
   <h2>{DEVICES_OFF}</h2>
   <p>
    Connecting {DEVICES_OFF.replace(' and ', ' or ')} is not available yet. Unless you connected an account while that was on offer, we don’t receive data from{' '}
    {DEVICES_OFFERED ? 'it or send your data to it' : 'either company or send your data to them'}. If you did, we still act on workouts you’ve already sent, until
    you disconnect the account in the app.{!GARMIN_ENABLED && ' When you change or delete a workout you’ve already sent to Garmin, its copy there is updated or removed.'}{!WAHOO_ENABLED && ' When you delete a workout you’ve already sent to Wahoo, its copy there is removed; other changes aren’t sent to Wahoo.'}{' '}
    Disconnecting deletes the access tokens and IDs we hold for the account, and any rides imported from it. If a workout you deleted was still
    waiting to be removed there, we keep your user ID for that account and the workout’s ID until it has been removed there or you delete your
    SurgeIQ Lab account. We’ll update this policy before connecting becomes available.
   </p>
   </>}

   {GARMIN_ENABLED && <>
   <h2>Garmin Connect</h2>
   <p>
    Connecting Garmin is optional. If you connect it, we can send a workout you choose to your Garmin Connect calendar, and from there it
    syncs to your watch or bike computer. Garmin receives the workout’s name, any notes on it, steps, durations and targets (power in watts, worked out from the FTP
    you confirmed, heart rate or cadence) and the date it’s scheduled for. We store your Garmin user ID, the access and refresh tokens Garmin
    issues (encrypted), and the ID of each workout we sent, so sending it again replaces the old copy. We don’t read activities or health data
    from Garmin.
   </p>
   <p>
    When you disconnect Garmin or delete your account, we end our access on Garmin’s side and delete the tokens and IDs. If a workout you
    deleted was still waiting to be removed from Garmin, we keep your Garmin user ID and that workout’s ID until it has been
    removed there or you delete your account. We can only try again if you reconnect the same account. Workouts already on
    your Garmin calendar stay there until you remove them in Garmin Connect. Garmin’s own privacy policy covers data on Garmin.
   </p>
   </>}

   {WAHOO_ENABLED && <>
   <h2>Wahoo</h2>
   <p>
    Connecting Wahoo is optional. If you connect it, we can send a workout you choose to your Wahoo account, and from there it shows on
    your ELEMNT or in the Wahoo app. Wahoo receives the workout’s name, any notes on it, steps, durations and targets (power as a share of the FTP you
    confirmed, or in watts, heart rate in bpm, cadence), your FTP if you’ve confirmed it, and the date it’s scheduled for. We store your Wahoo
    user ID, the access and refresh tokens Wahoo issues (encrypted), and the IDs of each workout we sent, so sending it again replaces the old
    copy. When you choose to import Wahoo rides, we fetch your recent workouts with your consent and keep only completed cycling summaries.
    We store each ride’s Wahoo ID, name,
    sport type, start time, duration, distance, ascent, power, heart rate, cadence and training load when available. Wahoo may use the data it
    receives as described in its own privacy policy.
   </p>
   <p>
    When you disconnect Wahoo or delete your account, we revoke our access on Wahoo’s side and delete the tokens, IDs, and imported Wahoo rides. If a workout
    you deleted was still waiting to be removed from Wahoo, we keep your Wahoo user ID and that workout’s ID until it has been
    removed there or you delete your account. We can only try again if you reconnect the same account. Deleting a workout
    here removes it from Wahoo too; workouts already in your Wahoo account otherwise stay there until you remove them.
   </p>
   </>}

   <h2>Who can see your data</h2>
   <ul>
    <li><strong>Coaches:</strong> a coach can invite you by your email address. Until you accept, the coach sees only your display name and that the invitation is pending. Once you accept, the coach can see your profile, goals, calendar, workouts, weekly plans, rides and the analysis of them, and your check-in answers except the note. The coach can also place draft workouts on your calendar. They see your route maps only if you turn that on in My profile. Removing a coach ends their access and deletes your messages with them and their private notes. Their feedback on your rides, and your replies, stay as long as the ride does. Notes they wrote on your goal or power profile also stay. Coaches never see your email, your password or the access tokens of services you connect.</li>
    <li><strong>Anyone you give a link to:</strong> if you make a link to share a ride or a monthly recap, anyone with it can see that ride, and its route if you include it, or that recap, until you remove the link. A calendar link shows your planned workouts in a calendar app, to you or to a coach who made one, and works for anyone who has it until it’s turned off. A personal access token you create lets another program download your data for 90 days, or until you remove it.</li>
    {JOINING_ENABLED && <li><strong>Other riders:</strong> if you join an event or challenge, your display name appears on its participant list or leaderboard.</li>}
    <li><strong>Home location</strong> {JOINING_ENABLED ? 'is used only to show you announcements for your area; it ' : ''}isn’t shown to other riders.</li>
    <li>We don’t sell personal data or share it for targeted advertising, and we don’t use your training data to target ads.</li>
   </ul>

   <h2>Emails and browser alerts</h2>
   <p>
    We send account emails when they’re needed: confirming your address, resetting your password, invites, and a warning before an inactive
    account is deleted. Workout reminders, weekly summaries, message counts, bike service reminders and goal progress are emailed only if you
    turn them on in My profile. Coaches also get a daily email unless they turn it off, and can choose emails about their athletes’ goal progress.
   </p>
   <p>
    Some of these emails contain training or health details. A weekly summary includes your hours, load, best efforts and goal progress. The
    coaches’ daily email lists what needs attention across their athletes, such as a missed session, a change in your check-ins
    or a day you marked sick. Emails about messages give only how many there are.
   </p>
   <p>
    If you turn on browser alerts, we store the address and keys your browser gives us for them (the address and secret key encrypted) until
    you turn them off. Alerts
    are delivered by your browser’s own push service, such as Google’s, Apple’s or Mozilla’s, and their content is encrypted on the way.
   </p>

   <h2>Service providers</h2>
   <ul>
    <li><strong>Supabase</strong> hosts our PostgreSQL database.</li>
    <li>Our <strong>application and website hosting providers</strong> run the server and deliver the pages.</li>
    <li>Our <strong>email provider</strong> sends the emails described above, so it handles what they contain.</li>
    <li>Your <strong>browser’s push service</strong>, only if you turn on browser alerts.</li>
    {ERROR_REPORTS_ENABLED && <li><strong>Sentry</strong> receives a report when something breaks in the app: the type of error, where in our code it happened, which page it was on, and your browser and system version. Reports leave out your name, email, messages, check-ins and rides, and the public pages don’t send them from your browser.</li>}
    {STRAVA_ENABLED && <li><strong>Strava</strong>, only if you connect it.</li>}
    {GARMIN_ENABLED && <li><strong>Garmin</strong>, only if you connect it, and only for workouts you send.</li>}
    {WAHOO_ENABLED && <li><strong>Wahoo</strong>, only if you connect it, for workouts you send and rides you import.</li>}
    {!GARMIN_ENABLED && <li><strong>Garmin</strong>, only if you connected an account while that was on offer, for updates to and removals of workouts you’ve already sent, until you disconnect it.</li>}
    {!WAHOO_ENABLED && <li><strong>Wahoo</strong>, only if you connected an account while that was on offer, for removals of workouts you’ve already sent, until you disconnect it.</li>}
    {GA_ENABLED && <li><strong>Google Analytics</strong> measures visits to the public pages.</li>}
    {ADS_ENABLED && <li><strong>Google AdSense</strong> serves ads on public pages (see “Advertising”).</li>}
   </ul>
   <p>
    These providers process data on our instructions. Some are in the United States. If you’re in the EU, UK, Switzerland or Canada, your data
    is transferred there. We rely on the EU–US Data Privacy Framework (and its UK extension) where the provider is certified, and on standard
    contractual clauses otherwise.
   </p>

   <h2>Legal bases (EU and UK)</h2>
   <ul>
    <li><strong>Contract:</strong> to provide your account, workouts, plans and files.</li>
    <li><strong>Explicit consent:</strong> for health-related training data{STRAVA_ENABLED && ' and Strava imports'}.</li>
    <li><strong>Legitimate interests:</strong> to keep the service secure, for example rate-limiting sign-in attempts{ERROR_REPORTS_ENABLED && ', and to find and fix errors'}.</li>
    <li><strong>Consent:</strong> for the optional emails and browser alerts you turn on.</li>
    {GA_ENABLED && <li><strong>Legitimate interests:</strong> to understand which public pages and tools are used. In the EU, EEA, UK and Switzerland this is measured without analytics cookies.</li>}
    {ADS_ENABLED && <li><strong>Consent:</strong> for advertising cookies, where the law requires it.</li>}
   </ul>

   <h2>Cookies and browser storage</h2>
   <p>
    We use two cookies that are needed for signing in and security: a session cookie that keeps you signed in, and a CSRF cookie that protects
    forms from cross-site attacks. When you’re signed in, your browser also keeps a list of the guides you’ve read (local storage), and, if
    you turn on browser alerts, a small script that shows them (a service worker).{GA_ENABLED
     ? ' On the public pages, Google Analytics sets its own cookies (_ga and _ga_ followed by an ID) to tell visits apart, except for visitors in the EU, EEA, UK and Switzerland and for browsers that send a Global Privacy Control signal, who are measured without cookies.'
     : ' We don’t use tracking cookies.'}{ADS_ENABLED ? ' Advertising cookies are described below.' : ''}
   </p>

   {ADS_ENABLED && (
    <>
     <h2>Advertising</h2>
     <p>
      Some public pages show ads from Google AdSense, after the article or below some tools, never inside a tool and never in the signed-in
      app. In the EEA, the UK and Switzerland we ask for your consent through a consent message before personalised ads or advertising
      cookies are used. If your browser sends a Global Privacy Control signal, we ask Google to show only non-personalised ads. You can also
      opt out of personalised advertising in Google’s Ads Settings.
     </p>
    </>
   )}

   <h2>How long we keep data</h2>
   <ul>
    <li>Your account and training data: until you delete your account. Accounts not signed in to for 24 months are deleted, after an email warning 30 days beforehand.</li>
    <li>FTP, weight and heart-rate zones, with their history, power test results and check-ins: until you withdraw consent or delete your account.</li>
    <li>Uploaded rides: until you withdraw consent or delete your account. A kept FIT file: until you remove it, withdraw consent or delete your account.</li>
    {STRAVA_ENABLED && <li>Strava data: until you disconnect Strava, revoke access, delete the activity on Strava, or withdraw consent.</li>}
    <li>Weekly summaries: eight weeks, or until you withdraw consent or delete your account.</li>
    <li>Past goals: until you delete them or your account.</li>
    <li>Messages with a coach and a coach’s private notes about you: until either of you ends the coaching or deletes their account.</li>
    <li>A coach’s feedback on a ride, and your replies: until the ride is deleted, or either of you deletes their account. Each of you can delete your own messages sooner.</li>
    <li>Share links: until you remove them, withdraw consent or delete your account.</li>
    <li>Invite requests: until we invite you (the request is then replaced by your invite) or turn the request down. If we do neither, a daily clean-up deletes it once it’s 90 days old. An invite you haven’t used stays until we remove it; once you sign up, it’s deleted with your account.</li>
    <li>Sign-in sessions expire after two weeks.</li>
    <li>Database backups kept by our hosting provider expire on their own schedule; deleted data disappears from them as they expire.</li>
   </ul>

   <h2>People under 18</h2>
   <p>
    You must be 18 or older to create an account. If you believe someone under 18 has one, contact <ContactLink/> and we will delete it.
   </p>

   <h2>Security</h2>
   <p>
    Connections use HTTPS, passwords are hashed, access tokens for services you connect are encrypted, and sign-in attempts are rate-limited. If a breach affects your
    data, we’ll notify you and the relevant regulators as the law requires.
   </p>

   <h2>Your rights</h2>
   <ul>
    <li><strong>Access and portability:</strong> download your account data under Privacy &amp; data in My profile. Contact us for a copy of anything the download leaves out, such as a coach’s private notes about you.</li>
    <li><strong>Correction:</strong> edit your profile and training data in the app.</li>
    <li><strong>Deletion:</strong> delete your account in My profile. It’s removed immediately, and our access to any service you’ve connected is ended.</li>
    <li><strong>Withdraw consent:</strong> in My profile, at any time.</li>
    <li><strong>Objection and restriction:</strong> contact us.</li>
   </ul>
   <p>
    For anything you can’t do in the app, or to make a complaint, contact <ContactLink/>. We acknowledge complaints within 30 days and answer
    requests within a month. You can also complain to your data protection authority: the ICO in the UK, your national authority in the EU, the
    Office of the Privacy Commissioner of Canada, or the Commission d’accès à l’information in Quebec.
   </p>

   <h2>Changes</h2>
   <p>If we change how data is handled, we’ll update this page first and change the “updated” date above. For material changes we’ll also tell account holders by email.</p>
  </TrustPage>
 );
}

export function HealthDataPage() {
 return (
  <TrustPage path="/health-data-privacy/" lede="Our consumer health data privacy policy, for residents of Washington, Nevada, Connecticut and anyone else who wants the detail.">
   <h2>Health data we collect</h2>
   <ul>
    <li>Average and maximum heart rate, resting heart rate, heart-rate variability, and heart-rate zones.</li>
    <li>Power (average, normalised and best efforts), FTP and power zones.</li>
    <li>Body weight, if you enter it.</li>
    <li>Your daily check-in: sleep, muscle soreness, whether you’re well, sick or injured, and any note you write.</li>
    <li>How hard a ride felt, your comment on it, and the carbohydrate you ate, if you add them.</li>
    <li>Injury history and other notes a coach you’ve accepted writes about you.</li>
    <li>Figures we calculate from these: training load, fitness, fatigue, readiness{STRAVA_ENABLED && ', relative effort'} and changes in your check-ins.</li>
   </ul>
   <h2>Where it comes from</h2>
   <p>From you (profile, workouts, daily check-ins, and rides you upload as FIT files){STRAVA_ENABLED ? ', from a coach you’ve accepted and, if you connect it, from Strava' : ' and from a coach you’ve accepted'}. From an uploaded ride we keep a summary and the figures worked out from it. We keep the file itself, with its GPS route and second-by-second heart rate and power, only if you choose to keep it. The <Link to="/privacy/">privacy policy</Link> lists what we store.</p>
   <p>
    {WAHOO_ENABLED
     ? 'If you connect Wahoo and import rides, we keep completed cycling summaries, including available power, heart rate and cadence averages.'
     : 'Connecting Wahoo is not available yet. If you connected it while that was on offer, we keep the completed cycling summaries you imported, including available power, heart rate and cadence averages, until you disconnect it, withdraw consent or delete your account.'}
   </p>
   <h2>Why we collect and use it</h2>
   <p>
    Only to provide the training features you use: showing your data back to you, calculating zones, load and readiness, planning sessions and
    building workout files. We don’t use it for advertising, and we don’t sell it.
   </p>
   <h2>Who we share it with</h2>
   <ul>
    <li>Coaches you have accepted. They see your check-in answers but not the note you write with them. If you keep a ride’s FIT file, they can open its heart rate and power timeline, but can’t download the file.</li>
    <li>Anyone you give a link to a shared ride or monthly recap.</li>
    {DEVICES_OFFERED && <li>{DEVICES_OFFERED}, if you connect it, for each workout you send: its power and heart-rate targets and any notes on it{WAHOO_ENABLED && ', and for Wahoo your FTP if you’ve confirmed it'}.</li>}
    {!GARMIN_ENABLED && <li>Garmin, only if you connected an account while that was on offer: updates to workouts you’ve already sent, with their targets and notes, until you disconnect it.</li>}
    {!WAHOO_ENABLED && <li>Wahoo, only if you connected an account while that was on offer: requests to remove workouts you’ve already sent, without their targets or notes, until you disconnect it.</li>}
    <li>Our service providers, which process it on our instructions: Supabase (database hosting), our application hosting provider and our email provider, when an email to you or your coach includes training details. If you turn on browser alerts, your browser’s push service delivers them encrypted.</li>
   </ul>
   <h2>Consent</h2>
   <p>
    We collect and share health data only with your consent, given at sign-up. You can withdraw it in My profile. That {STRAVA_ENABLED && 'disconnects Strava and '}deletes
    your rides with any coach feedback on them, FTP, weight and their history, heart-rate zones, power test results, readiness history, weekly summaries, daily check-ins and share links.
    Your plans and workouts stay until you delete your account, but without the targets, reasons and results we worked out from that data. Workouts you or a coach built keep what was typed into them. One with text from our plan pasted into it counts as a copy of the plan’s workout. An older copy, saved before we kept track of this, counts as the plan’s if our plan’s text is still in it, or if it’s a library workout with watt targets still named “Race pacing: …”. Otherwise it counts as yours. On workouts our plan or a race pacing plan wrote, and on copies of them, every line of the notes with a number in it is deleted, even if you or a coach typed it. The plan’s own effort ratings, interval lengths and strength exercises stay, except on copies saved to or added from your library. Lines without a number stay. In a step’s instructions, sentences with a number in them are deleted too, except effort ratings and other text that says nothing about you. A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”. Copies already on Garmin or Wahoo keep the targets they were sent with until they’re updated or removed there.
    Your goals stay until you delete your account or ask us to remove them. So do coaches’ notes on your goal or power profile, unless they’re cleared or the goal is changed or removed first.
    A past goal loses the last value we recorded for it.
    A coach’s private notes about you are also deleted when the coaching ends.
   </p>
   <h2>Your rights</h2>
   <ul>
    <li>Confirm whether we process your health data, and get a copy (Download my data in My profile, or contact us for a coach’s notes about you).</li>
    <li>Get a list of the third parties and service providers we share it with (above).</li>
    <li>Delete it: delete your account in My profile to remove all of it, or withdraw consent to remove the data listed under “Consent”.</li>
    <li>Withdraw consent at any time.</li>
   </ul>
   <p>
    To exercise a right we can’t handle in the app, contact <ContactLink/>. We respond within 45 days. If we decline a request, you can appeal by
    replying to our answer. If you’re still unhappy after the appeal, you can contact your state Attorney General.
   </p>
  </TrustPage>
 );
}

export function AccessibilityPage() {
 return (
  <TrustPage path="/accessibility/" lede="How accessible SurgeIQ Lab is, what we know isn’t right yet, and how to tell us about a problem.">
   <h2>Our goal</h2>
   <p>We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA across the public site and the app.</p>
   <h2>What we’ve done</h2>
   <ul>
    <li>Pages can be used with a keyboard, with visible focus and skip links.</li>
    <li>Forms have labels, and errors are announced to screen readers.</li>
    <li>Dialogs keep keyboard focus inside them and close with Escape.</li>
    <li>Charts have text alternatives.</li>
    <li>Text colours meet AA contrast on our dark backgrounds.</li>
    <li>Sign-in uses a normal email and password, with no puzzles. Password managers and pasting work.</li>
   </ul>
   <h2>Known limitations</h2>
   <p>
    We haven’t had an independent audit yet, and haven’t tested every screen with every screen reader. Some charts summarise the data rather
    than listing every value.
   </p>
   <h2>Tell us about a problem</h2>
   <p>If something is hard to use, contact <ContactLink/> with the page and what happened. We’ll reply and fix what we can.</p>
  </TrustPage>
 );
}

export function TermsPage() {
 return (
  <TrustPage path="/terms/" lede="The terms for using SurgeIQ Lab. Please read the fitness disclaimer in particular.">
   <h2>Fitness disclaimer</h2>
   <p>
    SurgeIQ Lab provides general training information, planning tools and workout files. It is not medical advice and is not a substitute
    for advice from a doctor or qualified coach. Exercise carries risk. Check with a qualified professional before starting or changing training,
    especially if you have a health condition, and stop exercising if you feel pain, dizziness or unwell. You are responsible for riding safely
    and obeying traffic laws; don’t interact with a bike computer in a way that distracts you on the road.
   </p>
   <h2>Accounts</h2>
   <p>You must be 18 or older to create an account, and for now accounts are only for people who live in the United States.</p>
   <p>Keep your password secure and your account details accurate. You are responsible for activity under your account. Coaches get access to an athlete’s training only after the athlete accepts their invitation.</p>
   <h2>Your content</h2>
   <p>You keep ownership of the workouts, plans and data you create. You allow us to store and process them to provide the service, including building files you download and showing assigned plans to the athletes you coach.</p>
   <h2>Acceptable use</h2>
   <p>Don’t misuse the service: no attempts to access other users’ data, disrupt the service, scrape it at scale, or use it for anything unlawful.</p>
   <h2>Third-party services</h2>
   <p>{STRAVA_ENABLED && 'Connecting Strava is optional and governed by Strava’s terms. '}Workout files you download are used on devices and apps we don’t control; how they display a workout may vary.</p>
   <h2>Availability and changes</h2>
   <p>SurgeIQ Lab is provided “as is”. Features may change, and we may suspend accounts that break these terms. We will update this page when the terms change.</p>
   <h2>Contact</h2>
   <p>Questions about these terms: <ContactLink/>.</p>
  </TrustPage>
 );
}
