import type {ImprovementTrack, Progression} from '../types/types';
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
  {progression.improvement && <>
   <h2 className="progress-group">Measured improvement</h2>
   <p className="progress-note">Earned from what your rides measured: new power bests and the highest fitness you have reached.</p>
   <div className="progress-tracks">{progression.improvement.map(track => <ImprovementCard key={track.id} track={track}/>)}</div>
  </>}
  <h2 className="progress-group">Training participation</h2>
  <p className="progress-note">These rewards track self-reported training participation, not measured physiological ability. Durability and repeatability require dedicated workout types; they are not inferred from ride averages.</p>
  <div className="progress-tracks">
   {progression.tracks.map(track => <article className="progress-track" key={track.id}>
    <div className="progress-track-title"><h3>{track.name}</h3><span>Level {track.level}</span></div>
    <strong className="progress-xp">{track.xp} XP</strong>
    <p>{track.days} completed training {track.days === 1 ? 'day' : 'days'}</p>
    <progress max="100" value={track.progress_percent} aria-label={track.name + ' progress to next badge'}/>
    <p>{track.next_goal ? track.next_goal - track.days + ' more training days to your next badge' : 'All five milestones unlocked'}</p>
    <div className="progress-badges">{track.badges.length ? track.badges.map(badge => <span key={badge.name}><Award size={13}/><span>{badge.name}</span><small>{badge.days} {badge.days === 1 ? 'day' : 'days'}</small></span>) : <span className="progress-locked">First badge: complete one training day</span>}</div>
    <small>{track.description}</small>
    <button className="outline" onClick={() => onSchedule(track.workout_type)}>Schedule workout</button>
   </article>)}
  </div>
  <details><summary>How XP and badges work</summary><p>{progression.rules}</p><p>Badges unlock at 1, 3, 7, 15, and 30 training days per track. Rest days do not reset your progress.</p></details>
  </>}
 </section>;
}

function improvementCount(track: ImprovementTrack, count: number) {
 return track.unit === 'fitness' ? `fitness ${count}` : `${count} ${count === 1 ? 'ride' : 'rides'}`;
}

export function ImprovementCard({track}: {track: ImprovementTrack}) {
 const next = track.next_goal;
 return <article className="progress-track">
  <div className="progress-track-title"><h3>{track.name}</h3><span>{track.badges.length} of 5</span></div>
  <strong className="progress-xp">{improvementCount(track, track.count)}</strong>
  <progress max="100" value={track.progress_percent} aria-label={track.name + ' progress to next badge'}/>
  <p>{next === null ? 'All five milestones unlocked'
   : track.unit === 'fitness' ? `Next badge at fitness ${next}`
   : `${next - track.count} more ${next - track.count === 1 ? 'ride' : 'rides'} with a new best to your next badge`}</p>
  <div className="progress-badges">{track.badges.length ? track.badges.map(badge =>
   <span key={badge.name}><Award size={13}/><span>{badge.name}</span><small>{improvementCount(track, badge.goal)}</small></span>)
   : <span className="progress-locked">First badge: {track.unit === 'fitness' ? `reach fitness ${next}` : 'set a new best'}</span>}</div>
  <small>{track.description} Badges at {track.unit === 'fitness' ? 'fitness 20, 40, 60, 80 and 100' : '1, 3, 7, 15 and 30 rides'}.</small>
 </article>;
}
