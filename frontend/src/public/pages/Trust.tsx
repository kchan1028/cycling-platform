import React from 'react';
import {Link} from 'react-router-dom';
import {PageHead, PublicLayout} from '../components';
import {pageMeta} from '../site';

const env = (import.meta as any).env || {};
const CONTACT_EMAIL: string | undefined = env.VITE_CONTACT_EMAIL;
const ADS_ENABLED = Boolean(env.VITE_ADSENSE_CLIENT);

function TrustPage({path, lede, children}: {path: string; lede: string; children: React.ReactNode}) {
 const meta = pageMeta(path);
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede={lede}/>
   <div className="wrap" style={{padding: '28px 0 72px'}}><div className="prose">{children}</div></div>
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
    <li>Coaches author plans once and assign them to athletes as drafts before publishing.</li>
    <li>Rides imported from Strava sit next to the plan, with load, zones and trends.</li>
    <li>The public tools and guides are free with no subscription, and accounts are planned to be free as well.</li>
   </ul>
   <h2>What it doesn’t do (yet)</h2>
   <ul>
    <li>No direct sync to Garmin Connect or Wahoo — those need developer-programme approval.</li>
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
    : <p>Our support address is being set up. Until it is published here, please use the account you signed up with to reach us through the app.</p>}
   <h2>What to include</h2>
   <ul>
    <li><strong>Bug reports:</strong> what you did, what you expected, what happened, and your browser.</li>
    <li><strong>Workout or FIT file problems:</strong> the workout name and your bike computer model.</li>
    <li><strong>Data requests</strong> (access, correction, deletion): send them from the email linked to your account, or include your username. See the <Link to="/privacy/">privacy policy</Link>.</li>
    <li><strong>Guide corrections:</strong> the page and the passage, with a source if you have one.</li>
   </ul>
   <p>Please don’t send passwords, and don’t use this address for medical emergencies.</p>
  </TrustPage>
 );
}

export function PrivacyPage() {
 return (
  <TrustPage path="/privacy/" lede="What SurgeIQ Lab stores, why, who else is involved, and your choices. This policy describes how the product actually works today.">
   <h2>Browsing the public site</h2>
   <p>
    The public pages and tools (guides, the power zone calculator and the workout builder) work without an account. Values you type into the
    calculators stay in your browser. When you download a FIT file from the workout builder, the workout is sent to our server only to build
    the file and is not stored. We don’t use analytics or advertising cookies on these pages{ADS_ENABLED ? ' other than those described under “Advertising” below' : ''}.
   </p>

   <h2>Your account</h2>
   <ul>
    <li><strong>Sign-in details:</strong> your username and a hashed password (we never store the password itself), and whether you signed up as an athlete or coach.</li>
    <li><strong>Profile:</strong> the details you choose to add — name, gender, FTP, weight, weekly training hours, goal, target race date and home location.</li>
    <li><strong>Training data:</strong> your workouts and plans (including their structured steps), completion status, and daily training state such as readiness and load.</li>
   </ul>
   <p>We use this data to run the product: to show your calendar, calculate zones and training load, suggest a daily session, and build workout files.</p>

   <h2>Strava</h2>
   <p>
    If you connect Strava, we store the access and refresh tokens Strava issues so we can import your activities, and we store a summary of each
    imported ride: name, start time, duration, distance, average and normalised power, average heart rate, average cadence and a training-load
    figure. Disconnecting Strava in the app removes the stored tokens. Strava’s own privacy policy covers data on Strava.
   </p>

   <h2>Coaches</h2>
   <p>
    A coach can invite you by username. Until you accept the invitation in your profile, the coach sees only that the invitation exists — not
    your profile or training. Once you accept, the coach can see your profile and training calendar and can place draft workouts on it that
    you don’t see until the coach publishes them. You can remove a coach at any time, which ends their access. Coaches can’t see your
    password or Strava tokens.
   </p>

   <h2>Cookies and browser storage</h2>
   <p>
    We use two cookies that are necessary for signing in and security: a session cookie that keeps you signed in, and a CSRF cookie that protects
    forms from cross-site attacks. We don’t use local storage or tracking cookies{ADS_ENABLED ? ', except advertising cookies set by Google as described below' : ''}.
   </p>

   {ADS_ENABLED && (
    <>
     <h2>Advertising</h2>
     <p>
      Some public pages show ads served by Google AdSense. Google and its partners may use cookies to serve ads based on your visits to this and
      other websites. You can opt out of personalised advertising in Google’s Ads Settings. Ads are not shown inside the app or inside tools.
     </p>
    </>
   )}

   <h2>Where data is stored</h2>
   <p>
    Account and training data is stored in a managed PostgreSQL database hosted by our database provider (Supabase) and accessed only by our
    application server. Workout file downloads are generated on our server.
   </p>

   <h2>Your choices</h2>
   <ul>
    <li>You can edit your profile and training data in the app at any time.</li>
    <li>You can disconnect Strava in the app.</li>
    <li>You can accept or decline coach invitations, and remove a coach, in your profile.</li>
    <li>To request a copy of your data or deletion of your account, contact us via <ContactLink/> from the email linked to your account, or include your username.</li>
   </ul>

   <h2>Changes</h2>
   <p>If we change how data is handled — for example by adding analytics or advertising — we will update this page first and change the “updated” date above.</p>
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
   <p>Keep your password secure and your account details accurate. You are responsible for activity under your account. Coaches get access to an athlete’s training only after the athlete accepts their invitation.</p>
   <h2>Your content</h2>
   <p>You keep ownership of the workouts, plans and data you create. You allow us to store and process them to provide the service, including building files you download and showing assigned plans to the athletes you coach.</p>
   <h2>Acceptable use</h2>
   <p>Don’t misuse the service: no attempts to access other users’ data, disrupt the service, scrape it at scale, or use it for anything unlawful.</p>
   <h2>Third-party services</h2>
   <p>Connecting Strava is optional and governed by Strava’s terms. Workout files you download are used on devices and apps we don’t control; how they display a workout may vary.</p>
   <h2>Availability and changes</h2>
   <p>SurgeIQ Lab is provided “as is”. Features may change, and we may suspend accounts that break these terms. We will update this page when the terms change.</p>
   <h2>Contact</h2>
   <p>Questions about these terms: <ContactLink/>.</p>
  </TrustPage>
 );
}
