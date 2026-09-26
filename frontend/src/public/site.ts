// Single source of truth for the public site: every indexable page's metadata,
// breadcrumb trail and sitemap inclusion. Used by the client (head updates),
// the pre-renderer (static HTML per route) and sitemap/robots generation.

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

const crumb = (label: string, path: string) => ({label, path});
const TRAINING = crumb('Training', '/training/');
const CYCLING = crumb('Cycling', '/cycling/');
const TOOLS = crumb('Tools', '/tools/');
const GUIDES = crumb('Guides', '/guides/');

// Plain text: shown as-is on /accounts/ and in its FAQPage markup.
const ACCOUNT_FAQ = [
 {q: 'Are these tools free?',
  a: 'Yes. The power zone calculator, the climb calculator, the workout builder and the guides are free to use, and the upcoming account features are planned to be free as well.'},
 {q: 'Will I need a subscription to see my cycling stats?',
  a: 'No. SurgeIQ Lab is being built so that useful cycling stats are free: power zones and workout load estimates today, and fitness, fatigue, form and ride history with the free accounts that are coming soon.'},
 {q: 'Do I need an account today?',
  a: 'No. The public tools work without an account, and they will keep working without one after accounts launch.'},
 {q: 'Why would I create an account in the future?',
  a: 'To keep what you build. An account will let you save workouts and training plans, schedule them on a calendar, keep your FTP and zones on file, import rides from Strava and follow your training load and history over time, from any device you sign in on.'},
 {q: 'When will accounts be available?',
  a: 'Coming very soon. Bookmark the site and check back for updates.'},
 {q: 'What happens to what I enter in the tools today?',
  a: 'Values you type into the calculators stay in your browser. When you download a FIT file from the workout builder, the workout is sent to our server only to build the file and is not stored. Nothing is kept between visits.'},
 {q: 'Will coaches be able to use accounts?',
  a: 'Yes. Coaches will be able to write multi-week plans once, assign them to athletes who accept an invitation, review them as drafts and publish them when they are ready.'},
 {q: 'Will accounts sync with Strava or my bike computer?',
  a: 'You will be able to import rides from Strava once you connect it. Workouts download as FIT files for bike computers such as a Garmin Edge, or as .ZWO and .ERG files for trainer apps. Direct sync with Garmin Connect or Wahoo is not available yet.'},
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
  description: 'Free cycling training tools with no signup or subscription: a power-zone calculator, a climb calculator and a workout builder that exports FIT files.'},
 {path: '/tools/power-zones/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Power zone calculator', '/tools/power-zones/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Free Cycling Power Zone Calculator (FTP Zones)',
  description: 'Free, no signup: enter your FTP to get your cycling power zones in watts and W/kg, what each zone is for, and how to use them in structured workouts.'},
 {path: '/tools/workout-builder/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Workout builder', '/tools/workout-builder/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Free Structured Cycling Workout Builder with FIT Export',
  description: 'Build a structured cycling workout for free: warmup, intervals, repeats and cooldown. See it charted, estimate training load, and download a FIT workout file.'},

 {path: '/tools/climb-calculator/', kind: 'tool', sitemap: true, crumbs: [TOOLS, crumb('Climb calculator', '/tools/climb-calculator/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Free Cycling Climb Calculator: Time, Power, VAM & W/kg',
  description: 'Estimate how long a climb takes at your power, or the watts you need for a target time. Free, no signup: speed, VAM, W/kg and where your power goes.'},

 {path: '/guides/', kind: 'hub', sitemap: true, crumbs: [GUIDES],
  title: 'Cycling Training Guides',
  description: 'In-depth guides to structured cycling training: FTP and power zones, reading structured workouts, FIT workout files, workout types and recovery.'},
 {path: '/guides/structured-training/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Structured training', '/guides/structured-training/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Understanding Structured Training',
  description: 'What makes a workout "structured", why structure helps, and how warmups, intervals, recoveries and targets combine into sessions and multi-week plans.'},
 {path: '/guides/ftp-and-power-zones/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FTP and power zones', '/guides/ftp-and-power-zones/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Cycling FTP and Power Zones Explained',
  description: 'What functional threshold power (FTP) is, how it is commonly estimated, how power zones are derived from it, and the limits of zone-based training.'},
 {path: '/guides/read-a-structured-workout/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Reading a structured workout', '/guides/read-a-structured-workout/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'How to Read a Structured Cycling Workout',
  description: 'Decode workout notation like "4 × 5 min @ 105–110% FTP / 3 min": step types, repeat blocks, target ranges, ramps, cadence and the workout chart.'},
 {path: '/guides/fit-workout-files/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('FIT workout files', '/guides/fit-workout-files/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'What Is a FIT Workout File? How Structured Workouts Reach a Bike Computer',
  description: 'How a structured cycling workout becomes a FIT workout file: workout vs activity files, workout steps, power and heart-rate targets, repeats, and loading it onto a Garmin Edge.'},
 {path: '/guides/endurance-threshold-vo2/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Endurance, threshold and VO2max', '/guides/endurance-threshold-vo2/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Endurance vs Threshold vs VO2max Workouts',
  description: 'What endurance, threshold and VO2max cycling workouts are for, how each is typically structured, and how they fit together in a training week.'},
 {path: '/guides/recovery-in-training-plans/', kind: 'article', sitemap: true, crumbs: [GUIDES, crumb('Recovery in training plans', '/guides/recovery-in-training-plans/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'How Recovery Fits Into a Training Plan',
  description: 'Recovery at every level of a plan: between intervals, recovery rides, rest days and lighter weeks — and how to adjust when you are not absorbing training.'},

 {path: '/athletes/', kind: 'website', sitemap: true, crumbs: [crumb('For athletes', '/athletes/')],
  title: 'SurgeIQ Lab for Self-Coached Cyclists',
  description: 'Plan, structure, ride and track: how self-coached cyclists use SurgeIQ Lab to turn a training plan into workouts they can follow on a bike computer.'},
 {path: '/coaches/', kind: 'website', sitemap: true, crumbs: [crumb('For coaches', '/coaches/')],
  title: 'SurgeIQ Lab for Cycling Coaches',
  description: 'Author structured workouts and multi-week plans once, assign them to athletes as drafts, review, publish — and athletes export them to their own bike computers.'},

 {path: '/accounts/', kind: 'website', sitemap: true, crumbs: [crumb('Free accounts', '/accounts/')], faq: ACCOUNT_FAQ,
  title: 'Free Accounts Coming Soon: Save Workouts, Plans & Rides',
  description: 'Free cycling stats, no subscription. Optional free accounts are coming soon to save workouts and plans, import rides from Strava and track training load.'},

 {path: '/about/', kind: 'trust', sitemap: true, crumbs: [crumb('About', '/about/')],
  title: 'About SurgeIQ Lab', description: 'Why SurgeIQ Lab exists, what it does today, what it does not do yet, and how the public guides and tools are written.'},
 {path: '/contact/', kind: 'trust', sitemap: true, crumbs: [crumb('Contact', '/contact/')],
  title: 'Contact SurgeIQ Lab', description: 'How to reach SurgeIQ Lab with questions, bug reports, data requests or corrections to our guides.'},
 {path: '/privacy/', kind: 'trust', sitemap: true, crumbs: [crumb('Privacy', '/privacy/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Privacy Policy', description: 'What data SurgeIQ Lab stores, why, which third parties are involved, the cookies it uses, and your choices.'},
 {path: '/terms/', kind: 'trust', sitemap: true, crumbs: [crumb('Terms', '/terms/')],
  published: PUBLISHED, updated: PUBLISHED,
  title: 'Terms of Use', description: 'The terms for using SurgeIQ Lab, including the fitness disclaimer, accounts, your content and third-party services.'},
];

export function pageMeta(path: string): PageMeta {
 const normalized = path.endsWith('/') ? path : path + '/';
 const meta = PAGES.find(p => p.path === normalized);
 if (!meta) throw new Error(`No public page metadata for ${path}`);
 return meta;
}

export const fullTitle = (meta: PageMeta) => meta.path === '/' ? `${SITE_NAME} — ${meta.title}` : `${meta.title} | ${SITE_NAME}`;
