import React from 'react';
import {NextSteps, PageHead, PublicLayout} from '../components';
import {NOT_FOUND} from '../site';

// Shown for an address with no page. Pre-rendered to dist/404.html, which the host serves with a 404 status.
export default function NotFoundPage() {
 return (
  <PublicLayout meta={NOT_FOUND}>
   <PageHead meta={NOT_FOUND} lede="There’s no page at this address. The link may be out of date, or the address may have a typo."/>
   <div className="wrap" style={{paddingBottom: 48}}>
    <NextSteps title="Try one of these instead" items={[
     {to: '/', label: 'Home', why: 'See what SurgeIQ Lab does.'},
     {to: '/tools/', label: 'Free tools', why: 'Work out your zones, plan a climb or build a workout.'},
     {to: '/guides/', label: 'Guides', why: 'Read about power, pacing and training.'},
    ]}/>
   </div>
  </PublicLayout>
 );
}
