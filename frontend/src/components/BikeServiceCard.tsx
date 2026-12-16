import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getBikeServiceReminders, type BikeServiceReminder} from '../api/bikes';
import './weeklyRideSummary.css';

export default function BikeServiceCard() {
 const [reminders, setReminders] = useState<BikeServiceReminder[]>([]);
 const [failed, setFailed] = useState(false);
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  let active = true;
  setFailed(false);
  getBikeServiceReminders()
   .then(list => { if (active) setReminders(list); })
   .catch(() => { if (active) setFailed(true); });
  return () => { active = false; };
 }, [attempt]);

 if (!failed && !reminders.length) return null;
 return (
  <section className="weekly-rides" aria-labelledby="bike-service-heading">
   <h2 id="bike-service-heading">Bike service</h2>
   {failed ? (
    <div className="weekly-rides-error">
     <p role="status">Couldn’t load bike service reminders.</p>
     <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Try again</button>
    </div>
   ) : (
    <ul>
     {reminders.map(reminder => (
      <li key={reminder.part_id}>
       <Link to={reminder.path}>{reminder.bike} · {reminder.part}</Link>
       {' · '}{reminder.limits.some(limit => limit.status === 'over') ? 'Service due' : 'Service soon'}
       {' ('}{reminder.limits.map(limit => `${limit.used} of ${limit.limit} ${limit.metric === 'km' ? 'km' : 'h'}`).join(' · ')}{')'}
      </li>
     ))}
    </ul>
   )}
  </section>
 );
}
