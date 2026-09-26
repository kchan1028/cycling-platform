import React, {useEffect, useState} from 'react';
import {acceptCoachInvitation, CoachLink, getMyCoaches, removeCoachLink} from '../api/coach';

// Athlete's control over coach access: a coach sees this athlete's profile and
// calendar only after an invitation is accepted here, and can be removed anytime.
export default function MyCoachesPanel() {
 const [data, setData] = useState<{invitations: CoachLink[]; coaches: CoachLink[]} | null>(null);
 const [error, setError] = useState('');

 const load = () => getMyCoaches().then(setData).catch(err => setError(err.message));
 useEffect(() => { load(); }, []);

 const act = async (action: () => Promise<unknown>) => {
  setError('');
  try { await action(); await load(); } catch (err) { setError(err.message); }
 };

 if (!data) return error ? <section className="profile-panel"><h2>Coaches</h2><p role="alert">{error}</p></section> : null;
 const label = (link: CoachLink) => link.coach_name + (link.coach_username ? ` (@${link.coach_username})` : '');

 return (
  <section className="profile-panel">
   <h2>Coaches</h2>
   {data.invitations.map(link => (
    <div key={link.id} style={{margin:'0 0 12px'}}>
     <p style={{margin:'0 0 6px'}}><strong>{label(link)}</strong> wants to coach you. Accepting lets them see your profile and training calendar and add workouts to it.</p>
     <div style={{display:'flex', gap:'8px'}}>
      <button type="button" onClick={() => act(() => acceptCoachInvitation(link.id))}>Accept</button>
      <button type="button" className="outline" onClick={() => act(() => removeCoachLink(link.id))}>Decline</button>
     </div>
    </div>
   ))}
   {data.coaches.map(link => (
    <div key={link.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'8px', margin:'0 0 8px'}}>
     <strong>{label(link)}</strong>
     <button type="button" className="outline" onClick={() => act(() => removeCoachLink(link.id))}>Remove</button>
    </div>
   ))}
   {data.invitations.length === 0 && data.coaches.length === 0 && <p>No coach has access to your training. A coach can invite you by username.</p>}
   {error && <p role="alert">{error}</p>}
  </section>
 );
}
