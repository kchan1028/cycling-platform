import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../../types/types';
import React from 'react';
import {formatCadence, formatDuration, formatTarget, isRepeat, KIND_COLOR, KIND_LABEL, layoutSeconds} from './workoutFormat';

const NO_TARGET_HEIGHT: Record<CanonicalStep['kind'], number> = {warmup: 30, work: 55, recovery: 22, rest: 15, cooldown: 25};

// Relative bar height: %FTP where known, heart rate scaled between 90 and
// 200 bpm, otherwise by step kind so an RPE-only workout still has a shape.
function barHeight(target: CanonicalTarget, kind: CanonicalStep['kind']) {
 if (target.type === 'power_ftp') {
  const level = target.low === 0 ? target.high : (target.low + target.high) / 2;
  return Math.min(100, Math.max(12, level / 1.5));
 }
 if (target.type === 'power_zone') return Math.min(100, target.zone * 14);
 if (target.type === 'hr_bpm') {
  const level = target.low === 0 ? target.high - 8 : (target.low + target.high) / 2;
  return Math.min(100, Math.max(12, (level - 90) / 110 * 100));
 }
 if (target.type === 'hr_zone') return Math.min(100, target.zone * 18);
 return NO_TARGET_HEIGHT[kind];
}

function Bar({step, flex, ftp}: {step: CanonicalStep; flex: number; ftp?: number | null}) {
 const t = step.target;
 const rampClip = step.ramp && (t.type === 'power_ftp' || t.type === 'power_watts') && t.low < t.high
  ? `polygon(0 ${100 - Math.round(t.low / t.high * 100)}%, 100% 0, 100% 100%, 0 100%)` : undefined;
 return (
  <div aria-hidden="true"
   style={{flexGrow: flex, flexBasis: 0, minWidth: '3px', height: `${barHeight(t, step.kind)}%`, background: KIND_COLOR[step.kind],
    borderRadius: '3px 3px 0 0', clipPath: rampClip, opacity: step.duration.type === 'time' ? 1 : 0.7}}/>
 );
}

const stepText = (step: CanonicalStep, ftp?: number | null) =>
 `${KIND_LABEL[step.kind]} ${formatDuration(step)} at ${formatTarget(step.target, step.ramp, ftp)}`;

/** The chart in words, for readers who can't see the bars: "Warm-up 10 min at …, 5 × (Work 4 min at …, Recovery 3 min at …)". */
export function structureSummary(structure: CanonicalStructure, ftp?: number | null) {
 return structure.steps.map(step => isRepeat(step)
  ? `${step.count} × (${step.steps.map(child => stepText(child, ftp)).join(', ')})`
  : stepText(step, ftp)).join(', ');
}

// Draws the canonical structure — the same data FIT export encodes. Repeat
// blocks stay grouped (with their count) instead of becoming unrelated bars.
export default function WorkoutStepChart({structure, ftp, compact = false}: {structure: CanonicalStructure; ftp?: number | null; compact?: boolean}) {
 const total = structure.steps.reduce((sum, s) =>
  sum + (isRepeat(s) ? s.count * s.steps.reduce((a, c) => a + layoutSeconds(c), 0) : layoutSeconds(s)), 0) || 1;

 return (
  <div>
   <div role="img" aria-label={`Workout structure: ${structureSummary(structure, ftp)}`}
    style={{display:'flex', alignItems:'flex-end', gap:'2px', height: compact ? '44px' : '96px', background:'#0d131c', borderRadius:'10px', padding: compact ? '4px' : '18px 8px 8px'}}>
    {structure.steps.map((step, i) => {
     if (!isRepeat(step)) return <Bar key={i} step={step} flex={layoutSeconds(step) / total} ftp={ftp}/>;
     const blockSeconds = step.count * step.steps.reduce((a, c) => a + layoutSeconds(c), 0);
     return (
      <div key={i} style={{flexGrow: blockSeconds / total, flexBasis: 0, height:'100%', display:'flex', alignItems:'flex-end', gap:'1px', position:'relative', borderTop: compact ? undefined : '1px dashed #3b4658'}}>
       {!compact && <span style={{position:'absolute', top:'-15px', left:0, fontSize:'10px', color:'#8ecbff', fontWeight:700}}>{step.count}×</span>}
       {Array.from({length: step.count}).flatMap((_, r) =>
        step.steps.map((child, j) => <Bar key={`${r}-${j}`} step={child} flex={layoutSeconds(child)} ftp={ftp}/>))}
      </div>
     );
    })}
   </div>
   {!compact && (
    <ol style={{listStyle:'none', margin:'10px 0 0', padding:0, display:'grid', gap:'6px', fontSize:'12px'}}>
     {structure.steps.map((s, i) => isRepeat(s) ? (
      <li key={i} style={{border:'1px solid #252e3e', borderRadius:'8px', padding:'6px 8px'}}>
       <strong style={{color:'#8ecbff'}}>Repeat {s.count}×</strong>
       <ol style={{listStyle:'none', margin:'4px 0 0', padding:0, display:'grid', gap:'4px'}}>
        {s.steps.map((c, j) => <StepRow key={j} step={c} ftp={ftp}/>)}
       </ol>
      </li>
     ) : <StepRow key={i} step={s} ftp={ftp}/>)}
    </ol>
   )}
  </div>
 );
}

function StepRow({step, ftp}: {step: CanonicalStep; ftp?: number | null}) {
 return (
  <li style={{color:'#c7cedb'}}>
   <div style={{display:'flex', gap:'8px', alignItems:'baseline', flexWrap:'wrap'}}>
    <span style={{width:'8px', height:'8px', borderRadius:'2px', background:KIND_COLOR[step.kind], flexShrink:0}}/>
    <strong style={{color:'#f5f7fb', minWidth:'64px'}}>{step.label || KIND_LABEL[step.kind]}</strong>
    <span>{formatDuration(step)}</span>
    <span style={{color:'#8ecbff'}}>{formatTarget(step.target, step.ramp, ftp)}</span>
    {step.cadence && <span>{formatCadence(step)}</span>}
   </div>
   {step.instruction && <p style={{margin:'2px 0 0 16px', color:'#828d9d'}}>{step.instruction}</p>}
  </li>
 );
}
