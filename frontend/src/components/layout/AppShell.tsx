import React from 'react';
import Sidebar from './Sidebar';

export default function AppShell({activitiesCount, athleteName, athletePrimaryGoal, athleteRole, children}: {
 activitiesCount: number;
 athleteName: string;
 athletePrimaryGoal: string;
 athleteRole?: 'athlete' | 'coach' | 'admin';
 children: React.ReactNode;
}) {
 return (
  <div className="shell">
   <Sidebar
    activitiesCount={activitiesCount}
    athleteName={athleteName}
    athletePrimaryGoal={athletePrimaryGoal}
    athleteRole={athleteRole}
   />
   <main>{children}</main>
  </div>
 );
}
