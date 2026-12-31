import React from 'react';
import {Link} from 'react-router-dom';
import {accountsEnabled, STRAVA_ENABLED} from '../../features';
import {PublicLayout} from '../components';
import LoadChart from '../LoadChart';
import RequestInvite, {WHO_CAN_JOIN} from '../RequestInvite';
import {ADD_RIDES, pageMeta} from '../site';

const meta = pageMeta('/accounts/');
const ADS_ENABLED = Boolean(((import.meta as any).env || {}).VITE_ADSENSE_CLIENT);

// What accounts add, in the app's own terms. Everything listed exists in the
// signed-in app; accounts are invite-only while they open up.
const ADDS = [
 {title: 'Save your work', text: 'Keep the workouts you build in your own library and come back to them, instead of rebuilding a session every visit.'},
 {title: 'Plan on a calendar', text: 'Lay out training plans of up to 12 weeks and apply them from any Monday; each workout lands on its day.'},
 {title: 'Set up once', text: 'Keep your FTP, weekly hours and goal on file, so every workout shows your own watts and zones without re-entering numbers.'},
 {title: 'Track your history', text: `${ADD_RIDES}, mark sessions complete, and see how weeks and months of training add up.`},
 {title: 'Follow your training load', text: 'See load and form over time, with a daily suggestion that leans easier when readiness is low or fatigue is high.'},
 {title: 'Use any device', text: 'Sign in on a phone, a laptop or the computer next to your trainer and find the same plan and history.'},
];

const OUTLINE = [
 {id: 'request', label: 'Request an invite'},
 {id: 'why', label: 'Why optional accounts'},
 {id: 'today', label: 'What works today'},
 {id: 'saved', label: 'Saved workouts and plans'},
 {id: 'load', label: 'Monitoring training load'},
 {id: 'history', label: 'Dashboard and history'},
 {id: 'privacy', label: 'Privacy'},
 {id: 'free', label: 'Why it’s free'},
 {id: 'faq', label: 'Questions'},
];

export default function AccountsPage() {
 return (
  <PublicLayout meta={meta}>
   <div className="page-head wrap">
    <h1>Free accounts, invite-only for now</h1>
    <p className="lede">
     An account keeps the workouts you build, the plan you’re following and the rides you’ve done. Accounts are free, and we’re opening
     them a few riders at a time, so for now you need an invite to sign up. The tools stay free and keep working without one.
    </p>
    <h2 id="request" style={{marginTop: 28}}>Request an invite</h2>
    <p>{WHO_CAN_JOIN}</p>
    {accountsEnabled()
     ? <><p className="muted">Asking doesn’t create an account. If we invite you, we’ll email you a link to sign up.</p><RequestInvite/></>
     : <p>Invite requests open on this page soon. Until then, <Link to="/contact/">contact us</Link> to ask for one.</p>}
   </div>

   <section className="band" aria-labelledby="adds-title">
    <div className="wrap">
     <h2 id="adds-title" style={{maxWidth: '24ch'}}>What a free account adds</h2>
     <div className="cols">
      {ADDS.map(item => <div key={item.title}><h3>{item.title}</h3><p>{item.text}</p></div>)}
     </div>
     <p className="muted small" style={{marginTop: 28}}>
      Coaching too: coaches assign plans to their athletes. <Link to="/coaches/">How coaching works</Link>.
     </p>
    </div>
   </section>

   <div className="wrap article-layout">
    <article className="prose">
     <h2 id="why" style={{marginTop: 0}}>Why accounts are optional</h2>
     <p>
      Structured training works over weeks, not in a single session. A good interval workout matters less than whether it sits in a sensible
      week, whether the week before was harder or easier, and whether you actually rode it.
     </p>
     <p>
      The public tools are deliberately stateless: work out your zones, build a session, download it, done. Nothing is kept, so every visit
      starts from zero. That’s fine for a one-off workout and frustrating for a plan. Accounts are the place to keep that continuity — and
      they’re optional. If all you need is a FIT file for tomorrow’s ride, you don’t have to sign up for anything.
     </p>

     <h2 id="today">What you can do today without an account</h2>
     <h3>Work out your power zones</h3>
     <p>
      The <Link to="/tools/power-zones/" data-track="related_resource_selected">power zone calculator</Link> turns your FTP into six cycling
      power zones in watts, with watts per kilogram and what each zone is used for.
     </p>
     <h3>Estimate a climb</h3>
     <p>
      The <Link to="/tools/climb-calculator/" data-track="related_resource_selected">climb calculator</Link> estimates your time up a climb from
      your power and weight, or the power a target time needs, with speed, VAM, W/kg and where your watts go.
     </p>
     <h3>Build a structured workout and send it to your bike computer</h3>
     <p>
      The <Link to="/tools/workout-builder/" data-track="related_resource_selected">workout builder</Link> lets you put together warmup,
      intervals, repeat blocks and cooldown with %FTP, watts, heart-rate or cadence targets. It draws the workout, estimates duration, time
      in zones and training load, and downloads a FIT workout file for your bike computer.
     </p>
     <h3>Learn the training behind the numbers</h3>
     <p>
      The <Link to="/guides/">guides</Link> explain <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link>,{' '}
      <Link to="/guides/read-a-structured-workout/">how to read a structured workout</Link> and{' '}
      <Link to="/guides/recovery-in-training-plans/">where recovery fits in a plan</Link>.
     </p>

     <h2 id="saved">What saved workouts and plans let you do</h2>
     <h3>A workout library you don’t have to rebuild</h3>
     <p>
      Workouts you build are saved with their full structure — every step, repeat and target — so you can open one, adjust an interval and
      ride it again, rather than starting over in the builder.
     </p>
     <h3>Training plans on a calendar</h3>
     <p>
      Start from a built-in plan or write your own, up to 12 weeks, then apply it to your calendar from any Monday. Download a single
      workout or a whole week as FIT files for a Garmin Edge, or as .ZWO / .ERG for trainer apps.
     </p>
     <h3>Your numbers, set once</h3>
     <p>
      Your FTP, weekly training hours and goal live in your profile. Zones use the same definitions as the public calculator, so targets in
      every workout are shown in your own watts, and they update when your FTP does.
     </p>

     <h2 id="load">Monitoring your training load</h2>
     <p>
      Every session carries a training-load estimate — the workout builder already shows one for a single workout. With an account, those
      estimates add up over time into a longer-term load that reflects the training you’ve absorbed, a short-term load that reflects recent
      fatigue, and form, the balance between the two.
     </p>
     <p>
      That is what the daily suggestion works from: it leans easier when your logged readiness is low or fatigue is high. These are estimates
      to support your judgement, not a diagnosis, and how you feel on the bike still counts.
     </p>
     <LoadChart/>

     <h2 id="history">Your dashboard and training history</h2>
     <p>
      Your day opens on today’s session, readiness and load at a glance. {STRAVA_ENABLED ? 'Connect Strava to import rides' : 'Upload a ride’s FIT file to keep it'} with
      duration, distance, power, heart rate and cadence, mark planned sessions complete, and see performance trends over time — the view that tells you
      whether a plan is working.
     </p>

     <h2 id="privacy">Privacy and what stays on your device</h2>
     <p>
      Without an account there is nothing to remember you by. Values you type into the calculators stay in your browser. When you download a
      FIT file, the workout is sent to our server only to build the file and isn’t stored.
     </p>
     <p>
      With an account, your workouts, plans and profile are stored so they can be shown back to you.{STRAVA_ENABLED &&
       ' Strava is only involved if you connect it, and disconnecting revokes our access and deletes what was imported from Strava.'} A coach
      sees your training only after you accept their invitation, and you can remove a coach at any time. The <Link to="/privacy/">privacy policy</Link> sets out exactly what is stored.
     </p>

     <h2 id="free">Why the tools are free</h2>
     <p>
      SurgeIQ Lab is being built around a simple idea: you should be able to understand your cycling without another subscription. Other
      cycling platforms may reserve advanced analytics for paid plans; we want useful stats, and plain explanations of what they mean,
      to be free.
     </p>
     <p>
      The calculator and the builder are small, focused tools, and they’re the clearest way to show how SurgeIQ Lab approaches structured
      training. We’d rather earn a return visit than ask for an email address first. If the tools are useful, some riders will want somewhere
      to keep their training; that’s what accounts are for, and they’re free as well.
      {ADS_ENABLED && ' Some public pages show clearly labelled ads, which are never placed inside the tools.'}
     </p>

     <section aria-labelledby="faq">
      <h2 id="faq">Frequently asked questions about accounts</h2>
      {meta.faq!.map(item => (
       <React.Fragment key={item.q}>
        <h3>{item.q}</h3>
        <p>{item.a}</p>
       </React.Fragment>
      ))}
     </section>
    </article>
    <aside className="aside" aria-label="On this page">
     <h2>On this page</h2>
     <ul>{OUTLINE.map(o => <li key={o.id}><a href={`#${o.id}`}>{o.label}</a></li>)}</ul>
     <h2>Free to use now</h2>
     <ul>
      <li><Link to="/tools/power-zones/" data-track="related_resource_selected">Power zone calculator</Link></li>
      <li><Link to="/tools/climb-calculator/" data-track="related_resource_selected">Climb calculator</Link></li>
      <li><Link to="/tools/workout-builder/" data-track="related_resource_selected">Workout builder</Link></li>
      <li><Link to="/guides/">Training guides</Link></li>
     </ul>
    </aside>
   </div>

   <section className="band" aria-labelledby="soon-title" style={{borderTop: '1px solid var(--line)'}}>
    <div className="wrap">
     <h2 id="soon-title">No invite yet?</h2>
     <p className="lede" style={{marginTop: 12}}>The free tools don’t need one. Work out your zones, build a workout and download it today.</p>
     <div style={{display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24}}>
      <Link className="btn btn-primary" to="/tools/" data-track="related_resource_selected">Explore free tools</Link>
      <Link className="btn btn-ghost" to="/guides/" data-track="related_resource_selected">Read the guides</Link>
     </div>
    </div>
   </section>
  </PublicLayout>
 );
}
