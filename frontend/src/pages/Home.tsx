import React from 'react';
import {Link} from 'react-router-dom';
import {Activity, Award, BrainCircuit, CalendarDays, FlaskConical, Radio} from 'lucide-react';
import PublicHeader from '../components/layout/PublicHeader';
import Footer from '../components/layout/Footer';

const features = [
 {
  icon: BrainCircuit,
  title: 'Adaptive daily coaching',
  body: 'Every morning SurgeIQ reads your readiness, fatigue, and fitness trend and hands you a workout sized to what your body can actually absorb today — not a fixed plan that ignores how you feel.',
 },
 {
  icon: FlaskConical,
  title: 'Deep performance analytics',
  body: 'Power-duration curve, FTP zones, W/kg, training load (CTL/ATL/TSB), HR-vs-power efficiency, and durability — the full physiology picture in one place.',
 },
 {
  icon: CalendarDays,
  title: 'Structured training calendar',
  body: 'Build interval sessions with a visual step editor, load a curated workout preset, or apply a full multi-week training plan in one click.',
 },
 {
  icon: Radio,
  title: 'Bike computer & trainer export',
  body: 'Push any workout straight to your Garmin or Wahoo, or download it as a .ZWO / .ERG file for Zwift, TrainerRoad, or your trainer of choice.',
 },
 {
  icon: Activity,
  title: 'Strava & FIT sync',
  body: 'Connect Strava or upload a .FIT file and your rides, training load, and progress update automatically — no manual logging.',
 },
 {
  icon: Award,
  title: 'Challenges & progression',
  body: 'Join community challenges, build streaks across seven training tracks, and earn XP and badges as your consistency compounds.',
 },
];

export default function Home() {
 return (
  <div style={{minHeight: '100vh', background: '#0c1017', color: '#f5f7fb'}}>
   <PublicHeader/>

   <main style={{padding: '0 clamp(20px, 5vw, 60px) 80px', maxWidth: '1200px', margin: '0 auto'}}>
    <section style={{padding: 'clamp(40px, 8vw, 90px) 0 clamp(30px, 6vw, 60px)', textAlign: 'center'}}>
     <span className="kicker">SurgeIQ Lab · YOUR TRAINING SPACE</span>
     <h1 style={{fontSize: 'clamp(36px, 6vw, 64px)', letterSpacing: '-0.04em', margin: '16px auto 20px', maxWidth: '820px', lineHeight: 1.05}}>
      Your AI cycling coach, dialed in every single day.
     </h1>
     <p style={{color: '#a2adbd', fontSize: '18px', lineHeight: 1.6, maxWidth: '640px', margin: '0 auto 32px'}}>
      SurgeIQ Lab turns your readiness, training load, and ride data into a training plan that actually adapts —
      then gets that workout onto your calendar, your bike computer, and your Strava feed without the busywork.
     </p>
     <div style={{display: 'flex', gap: '14px', justifyContent: 'center', flexWrap: 'wrap'}}>
      <Link to="/today" style={{textDecoration: 'none', background: '#9cff78', color: '#0c1017', padding: '14px 28px', borderRadius: '10px', fontWeight: 800, fontSize: '15px'}}>
       Get started — it's free
      </Link>
      <Link to="/today" className="outline" style={{textDecoration: 'none', padding: '14px 28px', borderRadius: '10px', fontWeight: 700, fontSize: '15px'}}>
       Already have an account?
      </Link>
     </div>
    </section>

    <section style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '18px', margin: '20px 0 60px'}}>
     {features.map(({icon: Icon, title, body}) => (
      <article key={title} className="card" style={{display: 'flex', flexDirection: 'column', gap: '10px'}}>
       <Icon style={{color: '#8ecbff'}}/>
       <h3 style={{margin: 0, fontSize: '19px'}}>{title}</h3>
       <p style={{margin: 0, color: '#929dac', lineHeight: 1.55, fontSize: '14px'}}>{body}</p>
      </article>
     ))}
    </section>

    <section className="card" style={{padding: '48px clamp(24px, 6vw, 64px)', textAlign: 'center'}}>
     <span className="kicker">Ready when you are</span>
     <h2 style={{fontSize: 'clamp(26px, 4vw, 38px)', margin: '12px 0 16px'}}>Stop guessing what today's ride should be.</h2>
     <p style={{color: '#a2adbd', fontSize: '16px', maxWidth: '520px', margin: '0 auto 28px', lineHeight: 1.6}}>
      Create your free account and get your first adaptive recommendation in under a minute.
     </p>
     <Link to="/today" style={{textDecoration: 'none', background: '#9cff78', color: '#0c1017', padding: '14px 30px', borderRadius: '10px', fontWeight: 800, fontSize: '15px', display: 'inline-block'}}>
      Get started — it's free
     </Link>
    </section>
   </main>

   <Footer/>
  </div>
 );
}
