import React, {useState} from 'react';
import {elapsedTime} from '../utils/rideFormat';

function startSeconds(input: string) {
 const match = /^(?:(\d+):)?(\d+):([0-5]\d)$/.exec(input.trim());
 if (!match || (match[1] && Number(match[2]) >= 60)) return NaN;
 return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

export default function WorkoutAlignment({currentStart, elapsed, lapStarts, pending, onApply}: {
 currentStart: number; elapsed: number; lapStarts: number[]; pending: boolean; onApply: (start: number) => void;
}) {
 const [draft, setDraft] = useState<string>();
 const value = draft ?? elapsedTime(currentStart);
 const start = startSeconds(value);
 const valid = Number.isInteger(start) && start < elapsed;

 return <form className="ride-workout-alignment" onSubmit={event => {
  event.preventDefault();
  if (valid && start !== currentStart && !pending) onApply(start);
 }}>
  <p>Workout starts at <strong>{elapsedTime(currentStart)}</strong> in this recording.</p>
  <div className="ride-workout-alignment-fields">
   {lapStarts.length > 0 && <label>Start from a recorded lap
    <select value={lapStarts.includes(start) && valid ? String(start) : ''} disabled={pending}
     onChange={event => { if (event.target.value) setDraft(elapsedTime(Number(event.target.value))); }}>
     <option value="">Choose a lap</option>
     {lapStarts.map((second, index) => <option key={second} value={second}>
      Lap {index + 1} · {elapsedTime(second)}
     </option>)}
    </select>
   </label>}
   <label>Workout start time
    <input type="text" required value={value} placeholder="mm:ss" aria-describedby="workout-start-format"
     disabled={pending} onChange={event => setDraft(event.target.value)}/>
   </label>
   <button type="submit" disabled={!valid || start === currentStart || pending}>{pending ? 'Applying…' : 'Apply start'}</button>
   {currentStart > 0 && <button type="button" className="outline" disabled={pending} onClick={() => {
    setDraft(undefined);
    onApply(0);
   }}>Reset to recording start</button>}
  </div>
  <small id="workout-start-format">Use mm:ss or h:mm:ss. The start must be before the recording ends.</small>
 </form>;
}
