import React from 'react';
import {Link} from 'react-router-dom';
import type {CanonicalStructure, CanonicalTarget} from '../../../../types/types';
import type {Source} from '../../../Article';
import {pageMeta} from '../../../site';

// The "workouts on your Garmin" guide series, in reading order.
export const GARMIN_SERIES = [
 {path: '/guides/export-workout-to-garmin/', label: 'Export a workout to your Garmin Edge'},
 {path: '/guides/send-workout-to-garmin-edge/', label: 'Send a workout from Garmin Connect'},
 {path: '/guides/start-workout-garmin-edge/', label: 'Start a workout on your Edge'},
 {path: '/guides/garmin-training-calendar/', label: 'Put a training plan on the Garmin calendar'},
 {path: '/guides/garmin-workout-targets/', label: 'Power, heart-rate and cadence targets (and FTP)'},
 {path: '/guides/structured-workouts-outdoors/', label: 'Riding intervals outdoors'},
 {path: '/guides/garmin-workout-troubleshooting/', label: 'Troubleshooting'},
];

export function SeriesNav({current}: {current: string}) {
 return (
  <nav className="series" aria-label="Workouts on your Garmin: all guides">
   <p className="series-title">Workouts on your Garmin</p>
   <ol>
    {GARMIN_SERIES.map(item => (
     <li key={item.path}>
      {item.path === current ? <span aria-current="page">{item.label}</span> : <Link to={item.path}>{item.label}</Link>}
     </li>
    ))}
   </ol>
  </nav>
 );
}

// Renders a page's FAQ from site.ts so the visible text and the FAQPage markup can't drift apart.
export function Faq({path, title}: {path: string; title: string}) {
 const items = pageMeta(path).faq || [];
 return (
  <section aria-labelledby="faq">
   <h2 id="faq">{title}</h2>
   {items.map(item => (
    <div key={item.q} className="qa">
     <h3>{item.q}</h3>
     <p>{item.a}</p>
    </div>
   ))}
  </section>
 );
}

// Official Garmin documentation behind the instructions in these guides.
const EDGE_1050 = 'https://www8.garmin.com/manuals/webhelp/GUID-08ACA9FC-DEE6-4C8D-8A95-F62181C512E9/EN-US/';
const EDGE_1040 = 'https://www8.garmin.com/manuals/webhelp/GUID-0083D0A0-EA6E-41F0-8207-3F1498875E61/EN-US/';
const EDGE_840 = 'https://www8.garmin.com/manuals/webhelp/GUID-16B12CFE-F96E-4DE9-9F5F-8C4A5936D3B9/EN-US/';
const EDGE_540 = 'https://www8.garmin.com/manuals/webhelp/GUID-17DE938E-466A-4746-BDBF-7A6FC1B3A32C/EN-US/';

export const GARMIN: Record<string, Source> = {
 createInConnect: {label: 'Garmin Edge 1050 manual: Creating a Custom Workout on Garmin Connect', href: EDGE_1050 + 'GUID-25FDD387-C59C-4102-8BCA-5F5291B12432.html'},
 followFromConnect: {label: 'Garmin Edge 1040 manual: Following a Workout From Garmin Connect', href: EDGE_1040 + 'GUID-D6E80F0C-F319-47D1-AF95-0884F3386635.html'},
 createOnDevice: {label: 'Garmin Edge 1050 manual: Creating a Workout (targets, secondary targets, alerts)', href: EDGE_1050 + 'GUID-90CE6857-7062-4C21-9577-60156194FD8C.html'},
 repeats: {label: 'Garmin Edge 1050 manual: Repeating Workout Steps', href: EDGE_1050 + 'GUID-138B7254-37CB-49E6-A9D2-CA3F8BAEC4CE.html'},
 start1050: {label: 'Garmin Edge 1050 manual: Starting a Workout', href: EDGE_1050 + 'GUID-5CA69960-1471-47A1-867E-820FD0B240C8.html'},
 stop1050: {label: 'Garmin Edge 1050 manual: Stopping a Workout', href: EDGE_1050 + 'GUID-DA139DEC-5B83-410E-ADF5-51880B22FA4B.html'},
 score1050: {label: 'Garmin Edge 1050 manual: Workout Execution Score', href: EDGE_1050 + 'GUID-DBCE75E7-82CD-4439-8F81-CC921C9476A1.html'},
 start1040: {label: 'Garmin Edge 1040 manual: Starting a Workout', href: EDGE_1040 + 'GUID-5CA69960-1471-47A1-867E-820FD0B240C8.html'},
 stop1040: {label: 'Garmin Edge 1040 manual: Stopping a Workout', href: EDGE_1040 + 'GUID-DA139DEC-5B83-410E-ADF5-51880B22FA4B.html'},
 start840: {label: 'Garmin Edge 840 manual: Starting a Workout', href: EDGE_840 + 'GUID-5CA69960-1471-47A1-867E-820FD0B240C8.html'},
 stop840: {label: 'Garmin Edge 840 manual: Stopping a Workout', href: EDGE_840 + 'GUID-DA139DEC-5B83-410E-ADF5-51880B22FA4B.html'},
 start540: {label: 'Garmin Edge 540 manual: Starting a Workout', href: EDGE_540 + 'GUID-5CA69960-1471-47A1-867E-820FD0B240C8.html'},
 stop540: {label: 'Garmin Edge 540 manual: Stopping a Workout', href: EDGE_540 + 'GUID-DA139DEC-5B83-410E-ADF5-51880B22FA4B.html'},
 trainingPlans: {label: 'Garmin Edge 1040 manual: Training Plans', href: EDGE_1040 + 'GUID-7C681AA6-5A65-457A-9012-7142DA3C3708.html'},
 trainingCalendar: {label: 'Garmin Edge 1040 manual: Viewing the Training Calendar', href: EDGE_1040 + 'GUID-104A175C-4F28-4995-8476-42405A543F11.html'},
 calendarOverwrite: {label: 'Garmin fēnix 7 manual: About the Training Calendar (scheduled workouts overwrite the device calendar)', href: 'https://www8.garmin.com/manuals/webhelp/GUID-C001C335-A8EC-4A41-AB0E-BAC434259F92/EN-US/GUID-F5EB9C7C-A74E-4A26-BFB5-1E6DA4399067.html'},
 sync: {label: 'Garmin Edge 1040 manual: Garmin Connect (syncing with the app and Garmin Express)', href: EDGE_1040 + 'GUID-6DBB2F1B-6E50-43BA-87A3-F5A09D033194.html'},
 wifi: {label: 'Garmin Edge 1040 manual: Setting Up Wi‑Fi Connectivity', href: EDGE_1040 + 'GUID-E3610E93-2F0E-43A8-9BF8-689021CFE4BA.html'},
 transferFiles: {label: 'Garmin Edge 1040 manual: Transferring Files to Your Device', href: EDGE_1040 + 'GUID-50017E96-C40C-471D-BE61-3A0C09E93916.html'},
 powerZones: {label: 'Garmin Edge 1040 manual: Setting Your Power Zones', href: EDGE_1040 + 'GUID-A0889B67-8402-4D03-A50C-35866AC2B47C.html'},
 indoorTrainer: {label: 'Garmin Edge 1040 manual: Using an Indoor Trainer', href: EDGE_1040 + 'GUID-8826CB17-DD0D-40F9-89BB-D93C1E8534CF.html'},
 newFiles: {label: 'Garmin support: manually installing a file on an Edge', href: 'https://support.garmin.com/en-US/?faq=rzvP53Si4O3barYoXzw5L7'},
 fitWorkout: {label: 'Garmin FIT SDK: Workout file type', href: 'https://developer.garmin.com/fit/file-types/workout/'},
 trainingApi: {label: 'Garmin Connect Developer Program: Training API', href: 'https://developer.garmin.com/gc-developer-program/training-api/'},
};

const step = (kind: 'warmup' | 'work' | 'recovery' | 'cooldown', minutes: number, target: CanonicalTarget, label: string) =>
 ({kind, label, instruction: '', duration: {type: 'time' as const, seconds: minutes * 60}, target, cadence: null, ramp: false});
const ftp = (low: number, high: number): CanonicalTarget => ({type: 'power_ftp', low, high});

// The example used across the series: Threshold 2 × 15, recovery only between the intervals (60 min).
export const THRESHOLD_2X15: CanonicalStructure = {version: 1, steps: [
 step('warmup', 15, ftp(50, 65), 'Warm-up'),
 step('work', 15, ftp(95, 100), 'Threshold 1'),
 step('recovery', 5, ftp(0, 55), 'Easy'),
 step('work', 15, ftp(95, 100), 'Threshold 2'),
 step('cooldown', 10, ftp(0, 55), 'Cool-down'),
]};
