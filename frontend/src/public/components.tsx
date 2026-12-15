import type {CanonicalStructure} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link, useLocation, useNavigate} from 'react-router-dom';
import {API_BASE} from '../api';
import WorkoutStepChart from '../components/workout/WorkoutStepChart';
import BrandMark from '../components/BrandMark';
import {accountsEnabled} from '../features';
import {track} from './analytics';
import {applyHead} from './seo';
import {PageMeta, SITE_NAME} from './site';
import {POWER_ZONES} from './training-data';

const NAV = [
 {to: '/training/', label: 'Training'},
 {to: '/cycling/', label: 'Cycling'},
 {to: '/tools/', label: 'Tools'},
 {to: '/guides/', label: 'Guides'},
 {to: '/coaches/', label: 'For coaches'},
];

type SessionState = 'checking' | 'signed-in' | 'signed-out';

// Whether a rider is signed in. Only asked where accounts exist (see
// features.ts); everywhere else, and on any error, the answer is signed-out.
function useSession(): SessionState {
 const [session, setSession] = useState<SessionState>(() => (accountsEnabled() ? 'checking' : 'signed-out'));
 useEffect(() => {
  if (!accountsEnabled()) return;
  let active = true;
  fetch(API_BASE + '/auth/session/', {credentials: 'include'})
   .then(r => (r.ok ? r.json() : null))
   .then(data => { if (active) setSession(data?.user ? 'signed-in' : 'signed-out'); })
   .catch(() => { if (active) setSession('signed-out'); });
  return () => { active = false; };
 }, []);
 return session;
}

export function PublicLayout({meta, children}: {meta: PageMeta; children: React.ReactNode}) {
 const location = useLocation();
 const navigate = useNavigate();
 const session = useSession();
 const signedIn = session === 'signed-in';
 useEffect(() => { applyHead(meta); window.scrollTo(0, 0); }, [meta]);
 // A signed-in rider opening the home page (a new browser window, the logo)
 // is sent to their dashboard; every other public page stays readable.
 useEffect(() => { if (signedIn && meta.path === '/') navigate('/today', {replace: true}); }, [signedIn, meta.path, navigate]);

 // Links marked data-track report which resource a reader chose next.
 const onClick = (event: React.MouseEvent) => {
  const link = (event.target as HTMLElement).closest('a[data-track]') as HTMLAnchorElement | null;
  if (link) track(link.dataset.track as any, {from: meta.path, to: link.getAttribute('href') || ''});
 };

 return (
  <div className="pub" onClick={onClick}>
   <a href="#content" className="btn btn-primary btn-sm" style={{position: 'absolute', left: '-9999px'}} onFocus={e => (e.currentTarget.style.left = '12px')} onBlur={e => (e.currentTarget.style.left = '-9999px')}>Skip to content</a>
   <p className="site-note">
    <strong>Free today. More features coming soon.</strong>
    {meta.path !== '/accounts/' && <Link to="/accounts/" data-track="related_resource_selected">See what’s coming</Link>}
   </p>
   <header className="site-header" data-session={session}>
    <div className="wrap">
     <Link to="/" className="brand" aria-label={`${SITE_NAME} home`}><BrandMark/> {SITE_NAME}</Link>
     <nav className="site-nav" aria-label="Main">
      {NAV.map(item => (
       <Link key={item.to} to={item.to} aria-current={location.pathname.startsWith(item.to) ? 'page' : undefined}>{item.label}</Link>
      ))}
     </nav>
     <div className="header-actions">
      {signedIn
       ? <Link className="btn btn-primary btn-sm" to="/today">Dashboard</Link>
       : <AccountCta className="btn btn-ghost btn-sm" event="tool_to_signup">Log in</AccountCta>}
     </div>
    </div>
   </header>
   <main id="content">
    {meta.crumbs.length > 0 && <Breadcrumbs meta={meta}/>}
    {children}
   </main>
   <Footer/>
  </div>
 );
}

// A link into sign-in / sign-up while accounts are local-only (see features.ts).
// Elsewhere it renders nothing, or the "coming soon" note when `soon` is set.
export function AccountCta({className, event, soon, children}: {className: string; event: 'tool_to_signup' | 'training_plan_cta'; soon?: boolean; children: React.ReactNode}) {
 if (!accountsEnabled()) return soon ? <p className="small muted" style={{margin: 0}}>Account features coming soon — <Link to="/accounts/">see what’s planned</Link>.</p> : null;
 return <Link className={className} to="/today" data-track={event}>{children}</Link>;
}

export function Breadcrumbs({meta}: {meta: PageMeta}) {
 const items = [{label: SITE_NAME, path: '/'}, ...meta.crumbs];
 return (
  <nav className="crumbs wrap" aria-label="Breadcrumb">
   <ol>
    {items.map((item, i) => (
     <li key={item.path}>
      {i === items.length - 1 ? <span aria-current="page">{item.label}</span> : <Link to={item.path}>{item.label}</Link>}
     </li>
    ))}
   </ol>
  </nav>
 );
}

export function PageHead({meta, lede, children}: {meta: PageMeta; lede: React.ReactNode; children?: React.ReactNode}) {
 return (
  <div className="page-head wrap">
   <h1>{meta.title}</h1>
   <p className="lede">{lede}</p>
   {meta.published && (
    <p className="dates">
     <span>Published <time dateTime={meta.published}>{formatDate(meta.published)}</time></span>
     {meta.updated && meta.updated !== meta.published && <span>Updated <time dateTime={meta.updated}>{formatDate(meta.updated)}</time></span>}
    </p>
   )}
   {children}
  </div>
 );
}

export const formatDate = (iso: string) =>
 new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

// Intentional continuations — each says why you'd go there.
export function NextSteps({title = 'Where to go next', items}: {title?: string; items: {to: string; label: string; why: string; event?: string}[]}) {
 return (
  <section aria-labelledby="next-title" style={{margin: '40px 0 0'}}>
   <h2 id="next-title" style={{fontSize: '1.1rem', fontStretch: '100%', letterSpacing: 0, marginBottom: 10}}>{title}</h2>
   <div className="next">
    {items.map(item => (
     <Link key={item.to} to={item.to} data-track={item.event || 'related_resource_selected'}>
      <strong>{item.label}</strong><span>{item.why}</span>
     </Link>
    ))}
   </div>
  </section>
 );
}

export function Flow({steps, label}: {steps: {title: string; detail?: string}[]; label: string}) {
 return (
  <ol className="flow" aria-label={label}>
   {steps.map(s => <li key={s.title}>{s.title}{s.detail && <small>{s.detail}</small>}</li>)}
  </ol>
 );
}

// Zone scale drawn from the same zone table the app and calculator use.
export function ZoneScale({ftp}: {ftp?: number | null}) {
 const max = 150;
 return (
  <div role="img" aria-label="Power zones as a percentage of FTP">
   <div style={{display: 'flex', height: 36, borderRadius: 8, overflow: 'hidden'}}>
    {POWER_ZONES.map(z => (
     <div key={z.zone} style={{flexGrow: z.high - z.low, flexBasis: 0, background: z.color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0c1017', fontWeight: 800, fontSize: '.8rem'}}>{z.zone}</div>
    ))}
   </div>
   <div style={{position: 'relative', height: 40, fontSize: '.78rem', color: '#8f99a8'}} className="num">
    {POWER_ZONES.slice(1).map(z => (
     <span key={z.zone} style={{position: 'absolute', left: `${z.low / max * 100}%`, transform: 'translateX(-50%)', top: 4, textAlign: 'center', lineHeight: 1.25}}>
      {z.low}%{ftp ? <><br/>{Math.round(ftp * z.low / 100)} W</> : null}
     </span>
    ))}
   </div>
  </div>
 );
}

export function WorkoutFigure({structure, caption, ftp}: {structure: CanonicalStructure; caption: React.ReactNode; ftp?: number | null}) {
 return (
  <figure>
   <WorkoutStepChart structure={structure} ftp={ftp}/>
   <figcaption>{caption}</figcaption>
  </figure>
 );
}

// Renders nothing unless AdSense is configured. Placed only after useful
// content (never inside tools/builders or the signed-in app), labelled, and
// styled apart from controls.
// Consent: before setting VITE_ADSENSE_CLIENT, publish the "European
// regulations" (Google-certified TCF CMP, for EEA/UK/CH) and "US state
// regulations" messages under Privacy & messaging in AdSense; the ad tag then
// shows them and holds personalised ads until consent.
export function AdSlot({slot}: {slot: string}) {
 const env = (import.meta as any).env || {};
 const client = env.VITE_ADSENSE_CLIENT;
 const slotId = env[`VITE_ADSENSE_SLOT_${slot.toUpperCase()}`];
 useEffect(() => {
  if (!client || !slotId) return;
  const ads = (window as any).adsbygoogle = (window as any).adsbygoogle || [];
  // Global Privacy Control is an opt-out of sale/sharing under US state laws:
  // ask Google for non-personalised ads only. Must be set before the tag loads.
  if ((navigator as any).globalPrivacyControl) ads.requestNonPersonalizedAds = 1;
  if (!document.querySelector('script[data-adsense]')) {
   const script = document.createElement('script');
   script.async = true;
   script.crossOrigin = 'anonymous';
   script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
   script.setAttribute('data-adsense', '');
   document.head.appendChild(script);
  }
  try { ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({}); } catch { /* ad blocked */ }
 }, [client, slotId]);
 if (!client || !slotId) return null;
 return (
  <aside className="ad-slot wrap" aria-label="Advertisement">
   <span>Advertisement</span>
   <ins className="adsbygoogle" style={{display: 'block'}} data-ad-client={client} data-ad-slot={slotId} data-ad-format="auto" data-full-width-responsive="true"/>
  </aside>
 );
}

function Footer() {
 const columns = [
  {title: 'Learn', links: [['/training/', 'Structured training'], ['/cycling/', 'Cycling training'], ['/guides/', 'All guides'], ['/guides/fit-workout-files/', 'FIT workout files']]},
  {title: 'Tools', links: [['/tools/power-zones/', 'Power zone calculator'], ['/tools/climb-calculator/', 'Climb calculator'], ['/tools/workout-builder/', 'Workout builder'], ['/tools/heart-rate-zones/', 'Heart rate zone calculator'], ['/tools/gear-calculator/', 'Gear calculator'], ['/tools/training-load-planner/', 'Training load planner'], ['/tools/', 'All tools']]},
  {title: 'Product', links: [['/athletes/', 'For athletes'], ['/coaches/', 'For coaches'], ['/accounts/', 'Free accounts, coming soon'], ...(accountsEnabled() ? [['/today', 'Log in']] : [])]},
  {title: 'Racing', links: [['/guides/berkeley-omnium/', 'Racing the Berkeley Omnium'], ['/guides/road-race-vs-criterium/', 'Road race vs criterium'], ['https://berkeleyomnium.com', 'Berkeley Omnium']]},
  {title: 'Company', links: [['/about/', 'About'], ['/contact/', 'Contact'], ['/privacy/', 'Privacy'], ['/health-data-privacy/', 'Health data privacy'], ['/accessibility/', 'Accessibility'], ['/terms/', 'Terms']]},
 ];
 return (
  <footer className="site-footer">
   <div className="wrap">
    <div className="footer-grid">
     <div>
      <Link to="/" className="brand"><BrandMark size={24}/> {SITE_NAME}</Link>
      <p className="small muted" style={{marginTop: 10, maxWidth: '32ch'}}>Structured cycling workouts, training plans and FIT workout files.</p>
     </div>
     {columns.map(column => (
      <nav key={column.title} aria-label={column.title}>
       <h2>{column.title}</h2>
       <ul>{column.links.map(([to, label]) => <li key={to}>{to.startsWith('http') ? <a href={to} rel="noopener">{label}</a> : to === '/today' ? <a href={to}>{label}</a> : <Link to={to}>{label}</Link>}</li>)}</ul>
      </nav>
     ))}
    </div>
    <p className="disclaimer">
     SurgeIQ Lab provides general training information and tools, not medical advice. Check with a qualified professional before
     starting or changing a training programme, especially if you have a health condition, and stop if you feel unwell.
     © {new Date().getFullYear()} {SITE_NAME}. Built by <a href="https://yippify.com" rel="noopener">Yippify.com</a>.
    </p>
   </div>
  </footer>
 );
}
