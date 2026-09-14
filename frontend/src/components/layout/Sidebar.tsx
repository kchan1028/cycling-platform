import React from 'react';
import {NavLink} from 'react-router-dom';
import {Activity, Award, BrainCircuit, CalendarDays, FlaskConical, Gauge, GitCompare, ShieldCheck, TrendingUp, Users, Zap} from 'lucide-react';

const navLinkClass = ({isActive}: {isActive: boolean}) => isActive ? 'active' : '';

export default function Sidebar({activitiesCount, athleteName, athletePrimaryGoal, athleteRole}: {
 activitiesCount: number;
 athleteName: string;
 athletePrimaryGoal: string;
 athleteRole?: 'athlete' | 'coach';
}) {
 return (
  <aside>
   <div className="logo"><Zap/> SurgeIQ Lab</div>
   <nav>
    <NavLink to="/today" className={navLinkClass}>
     <Gauge/>Today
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
    {athleteRole === 'coach' && (
     <NavLink to="/coaching" className={navLinkClass}>
      <Users/>My Athletes
     </NavLink>
    )}
    <NavLink to="/coach" className={navLinkClass}>
     <BrainCircuit/>AI Coach
    </NavLink>
    <NavLink to="/profile" className={navLinkClass}><ShieldCheck size={18}/> My profile</NavLink>
    <NavLink to="/challenges" className={navLinkClass}><Award/> Challenges</NavLink>
   </nav>
   <div className="athlete">{athleteName}<small>{athletePrimaryGoal}</small></div>
  </aside>
 );
}
