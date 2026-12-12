import type {Progression} from '../types/types';
import React from 'react';
import {Award, Zap} from 'lucide-react';

export default function TrainingProgress({progression, unavailable, onRetry, onSchedule}: {
 progression?: Progression;
 unavailable: boolean;
 onRetry: () => void;
 onSchedule: (type: string) => void;
}) {
 return <section className="training-progress" aria-labelledby="training-progression-heading">
  <div className="progress-heading">
   <h1 id="training-progression-heading">Training progression</h1>
   {progression && <div className="progress-totals"><strong><Zap size={18}/>{progression.total_xp} XP</strong><span><Award size={18}/>{progression.badges_earned} badges</span></div>}
  </div>
  {!progression ? unavailable ? (
   <><p role="alert">Training progression could not be loaded.</p><button className="outline" onClick={onRetry}>Try again</button></>
  ) : <p role="status">Loading training progression…</p> : <>
  <p className="progress-note">Rewards track self-reported training participation, not measured physiological ability. Durability and repeatability require dedicated workout types; they are not inferred from ride averages.</p>
  <div className="progress-tracks">
   {progression.tracks.map(track => <article className="progress-track" key={track.id}>
    <div className="progress-track-title"><h2>{track.name}</h2><span>Level {track.level}</span></div>
    <strong className="progress-xp">{track.xp} XP</strong>
    <p>{track.days} completed training {track.days === 1 ? 'day' : 'days'}</p>
    <progress max="100" value={track.progress_percent} aria-label={track.name + ' progress to next badge'}/>
    <p>{track.next_goal ? track.next_goal - track.days + ' more training days to your next badge' : 'All five milestones unlocked'}</p>
    <div className="progress-badges">{track.badges.length ? track.badges.map(badge => <span key={badge.name} title={badge.days + ' training days'}><Award size={13}/>{badge.name}</span>) : <span className="progress-locked">First badge: complete one training day</span>}</div>
    <small>{track.description}</small>
    <button className="outline" onClick={() => onSchedule(track.workout_type)}>Schedule workout</button>
   </article>)}
  </div>
  <details><summary>How XP and badges work</summary><p>{progression.rules}</p><p>Badges unlock at 1, 3, 7, 15, and 30 training days per track. Rest days do not reset your progress.</p></details>
  </>}
 </section>;
}
