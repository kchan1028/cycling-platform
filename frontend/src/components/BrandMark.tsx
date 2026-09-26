import React from 'react';

// The SurgeIQ Lab mark: a structured workout profile (easy warmup, work,
// recovery, harder work). Same geometry as public/favicon.svg; used by the
// public site header/footer and the app sidebar.
export default function BrandMark({size = 28}: {size?: number}) {
 return (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
   <rect width="64" height="64" rx="14" fill="#121823"/>
   <rect x="8" y="36" width="18" height="18" rx="2" fill="#8ecbff"/>
   <rect x="29" y="22" width="8" height="32" rx="2" fill="#9cff78"/>
   <rect x="40" y="36" width="8" height="18" rx="2" fill="#8ecbff"/>
   <rect x="51" y="10" width="8" height="44" rx="2" fill="#9cff78"/>
  </svg>
 );
}
