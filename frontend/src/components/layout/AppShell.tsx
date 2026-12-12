import React, {useEffect, useRef, useState} from 'react';
import {Menu, X} from 'lucide-react';
import Sidebar from './Sidebar';

export default function AppShell({activitiesCount, athleteName, athletePrimaryGoal, athleteRole, guideStepsLeft = 0, children}: {
 activitiesCount: number;
 athleteName: string;
 athletePrimaryGoal: string;
 athleteRole?: 'athlete' | 'coach' | 'admin';
 guideStepsLeft?: number;
 children: React.ReactNode;
}) {
 const [navOpen, setNavOpen] = useState(false);
 const toggleRef = useRef<HTMLButtonElement>(null);

 useEffect(() => {
  if (!navOpen) return;
  const onKey = (e: KeyboardEvent) => {
   if (e.key === 'Escape') { setNavOpen(false); toggleRef.current?.focus(); }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
 }, [navOpen]);

 return (
  <div className="shell">
   <a href="#main" className="skip-link">Skip to main content</a>
   <button
    ref={toggleRef}
    type="button"
    className="menu-toggle"
    aria-expanded={navOpen}
    aria-controls="app-sidebar"
    onClick={() => setNavOpen(o => !o)}
   >
    {navOpen ? <X size={18} aria-hidden="true"/> : <Menu size={18} aria-hidden="true"/>}{navOpen ? 'Close' : 'Menu'}
   </button>
   <Sidebar
    activitiesCount={activitiesCount}
    athleteName={athleteName}
    athletePrimaryGoal={athletePrimaryGoal}
    athleteRole={athleteRole}
    guideStepsLeft={guideStepsLeft}
    open={navOpen}
    onNavigate={() => setNavOpen(false)}
   />
   <main id="main" tabIndex={-1}>{children}</main>
  </div>
 );
}
