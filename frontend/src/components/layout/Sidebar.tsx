import React from 'react';
import {NavLink} from 'react-router-dom';
import {Activity, Award, BookOpen, BrainCircuit, CalendarDays, ClipboardCheck, ClipboardList, FlaskConical, Gauge, GitCompare, ListChecks, Megaphone, MessageSquare, Search, ShieldCheck, TrendingUp, UserPlus, Users} from 'lucide-react';
import BrandMark from '../BrandMark';
import {AI_COACH_ENABLED, CHALLENGES_ENABLED, EVENTS_ENABLED} from '../../features';

const navLinkClass = ({isActive}: {isActive: boolean}) => isActive ? 'active' : '';

export default function Sidebar({activitiesCount, athleteName, athletePrimaryGoal, athleteRole, guideStepsLeft = 0, open = false, onNavigate}: {
 activitiesCount: number;
 athleteName: string;
 athletePrimaryGoal: string;
 athleteRole?: 'athlete' | 'coach' | 'admin';
 guideStepsLeft?: number;
 open?: boolean;
 onNavigate?: () => void;
}) {
 return (
  <aside id="app-sidebar" className={open ? 'open' : undefined}>
   <a href="/" className="logo" style={{color:'inherit', textDecoration:'none'}}><BrandMark size={26}/> SurgeIQ Lab</a>
   <nav aria-label="App" onClick={e => { if ((e.target as HTMLElement).closest('a')) onNavigate?.(); }}>
    <NavLink to="/today" className={navLinkClass}>
     <Gauge/>Today
    </NavLink>
    <NavLink to="/plan" className={navLinkClass}>
     <ClipboardList/>This Week
    </NavLink>
    <NavLink to="/progression" className={navLinkClass}>
     <Award/>Training Progression
    </NavLink>
    <NavLink to="/performance" className={navLinkClass}>
     <TrendingUp/>Performance
    </NavLink>
    <NavLink to="/performance/trends" className={navLinkClass}>
     <GitCompare/>Performance Trends
    </NavLink>
    <NavLink to="/lab" className={navLinkClass}>
     <FlaskConical/>Performance Lab
    </NavLink>
    <NavLink to="/activities" className={navLinkClass}>
     <Activity/>Activities {activitiesCount > 0 && <span style={{background:'#202837', color:'#8ecbff', padding:'2px 8px', borderRadius:'10px', fontSize:'11px', marginLeft:'auto'}}>{activitiesCount}</span>}
    </NavLink>
    <NavLink to="/calendar" className={navLinkClass}>
     <CalendarDays/>Calendar
    </NavLink>
    {EVENTS_ENABLED && (
     <NavLink to="/events/discover" className={navLinkClass}>
      <Search/>Find Events
     </NavLink>
    )}
    {athleteRole === 'coach' && (
     <NavLink to="/coaching" className={navLinkClass}>
      <Users/>My Athletes
     </NavLink>
    )}
    <NavLink to="/messages" className={navLinkClass}><MessageSquare/>Messages</NavLink>
    {EVENTS_ENABLED && athleteRole === 'admin' && (
     <NavLink to="/admin/announcements" className={navLinkClass}>
      <Megaphone/>Announcements
     </NavLink>
    )}
    {athleteRole === 'admin' && <NavLink to="/admin/jobs" className={navLinkClass}><ListChecks/>Background jobs</NavLink>}
    {athleteRole === 'admin' && <NavLink to="/admin/invites" className={navLinkClass}><UserPlus/>Invites</NavLink>}
    {athleteRole === 'admin' && <NavLink to="/admin/rules" className={navLinkClass}><ClipboardCheck/>Analysis rules</NavLink>}
    {AI_COACH_ENABLED && (
     <NavLink to="/coach" className={navLinkClass}>
      <BrainCircuit/>AI Coach
     </NavLink>
    )}
    <NavLink to="/learn" className={navLinkClass}>
     <BookOpen/>Guides {guideStepsLeft > 0 && <><span className="nav-badge" aria-hidden="true">{guideStepsLeft}</span><span className="sr-only">({guideStepsLeft} setup {guideStepsLeft === 1 ? 'step' : 'steps'} left)</span></>}
    </NavLink>
    <NavLink to="/profile" className={navLinkClass}><ShieldCheck size={18}/> My profile</NavLink>
    {CHALLENGES_ENABLED && <NavLink to="/challenges" className={navLinkClass}><Award/> Challenges</NavLink>}
   </nav>
   <div className="athlete">{athleteName}<small>{athletePrimaryGoal}</small></div>
  </aside>
 );
}
