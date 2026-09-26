import type {WorkoutTemplateGroupItem} from '../../types/types';
import React from 'react';
import WorkoutStepChart from './WorkoutStepChart';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NON_RIDE = ['Strength', 'Rest'];

// Training plan → week → workout, each drawn from its canonical structure.
export default function PlanOverview({items}: {items: WorkoutTemplateGroupItem[]}) {
 const weeks = new Map<number, WorkoutTemplateGroupItem[]>();
 [...items].sort((a, b) => a.day_offset - b.day_offset).forEach(item => {
  const week = Math.floor(item.day_offset / 7) + 1;
  weeks.set(week, [...(weeks.get(week) || []), item]);
 });

 return (
  <div style={{display:'grid', gap:'8px', marginTop:'10px'}}>
   {[...weeks.entries()].map(([week, weekItems]) => (
    <div key={week}>
     <span style={{fontSize:'10px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Week {week}</span>
     <ul style={{listStyle:'none', margin:'4px 0 0', padding:0, display:'grid', gap:'4px'}}>
      {weekItems.map(item => (
       <li key={item.id} style={{display:'grid', gridTemplateColumns:'42px minmax(0,1fr) 110px', gap:'8px', alignItems:'center', fontSize:'12px'}}>
        <span style={{color:'#828d9d'}}>{DAYS[item.day_offset % 7]}</span>
        <span style={{color:'#c7cedb', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{item.title}</span>
        {item.structure
         ? <WorkoutStepChart structure={item.structure} compact/>
         : <span style={{color: NON_RIDE.includes(item.workout_type) ? '#5f6b7c' : '#ffb84d', fontSize:'11px'}}>
            {NON_RIDE.includes(item.workout_type) ? item.workout_type : 'Needs structure'}
           </span>}
       </li>
      ))}
     </ul>
    </div>
   ))}
  </div>
 );
}
