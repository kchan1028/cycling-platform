import type {CanonicalRepeat, CanonicalStep, CanonicalStructure, CanonicalTarget} from '../../types/types';
import React from 'react';
import {ArrowDown, ArrowUp, Trash2} from 'lucide-react';
import WorkoutStepChart from './WorkoutStepChart';
import {formatSeconds, isRepeat, KIND_LABEL, totalSeconds} from './workoutFormat';

type Item = CanonicalStep | CanonicalRepeat;
type TargetMode = 'power_ftp' | 'below_ftp' | 'power_watts' | 'hr_bpm' | 'hr_max_pct' | 'hr_zone' | 'power_zone' | 'none';

const TARGET_MODES: {value: TargetMode; label: string}[] = [
 {value: 'power_ftp', label: '% FTP range'},
 {value: 'below_ftp', label: 'Below % FTP'},
 {value: 'power_watts', label: 'Watts range'},
 {value: 'hr_bpm', label: 'Heart rate (bpm)'},
 {value: 'hr_max_pct', label: '% max HR'},
 {value: 'hr_zone', label: 'HR zone'},
 {value: 'power_zone', label: 'Power zone'},
 {value: 'none', label: 'No target'},
];

const step = (kind: CanonicalStep['kind'], seconds: number, target: CanonicalTarget, label = ''): CanonicalStep =>
 ({kind, label, instruction: '', duration: {type: 'time', seconds}, target, cadence: null, ramp: false});

export const NEW_STEP: Record<string, () => Item> = {
 warmup: () => step('warmup', 600, {type: 'power_ftp', low: 50, high: 65}, 'Warmup'),
 work: () => step('work', 300, {type: 'power_ftp', low: 95, high: 105}),
 recovery: () => step('recovery', 180, {type: 'power_ftp', low: 50, high: 60}),
 repeat: () => ({kind: 'repeat', count: 4, steps: [
  step('work', 300, {type: 'power_ftp', low: 105, high: 110}), step('recovery', 180, {type: 'power_ftp', low: 50, high: 60})]}),
 cooldown: () => step('cooldown', 600, {type: 'power_ftp', low: 0, high: 60}, 'Cooldown'),
};

export const defaultStructure = (): CanonicalStructure => ({version: 1, steps: [
 NEW_STEP.warmup(), step('work', 2400, {type: 'power_ftp', low: 65, high: 75}, 'Endurance'), NEW_STEP.cooldown(),
]});

const inputStyle: React.CSSProperties = {background:'#121823', border:'1px solid #252e3e', color:'#f5f7fb', padding:'5px 7px', borderRadius:'6px', fontSize:'12px', minWidth:0};
const smallLabel: React.CSSProperties = {color:'#828d9d', fontSize:'10px', display:'block', marginBottom:'2px'};
const iconButton: React.CSSProperties = {background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'4px', borderRadius:'6px', cursor:'pointer', display:'flex'};

function targetMode(t: CanonicalTarget): TargetMode {
 return t.type === 'power_ftp' && t.low === 0 ? 'below_ftp' : t.type;
}

function targetForMode(mode: TargetMode, previous: CanonicalTarget): CanonicalTarget {
 const range = 'low' in previous ? previous : null;
 switch (mode) {
  case 'power_ftp': return {type: 'power_ftp', low: range?.low || 90, high: range?.high || 100};
  case 'below_ftp': return {type: 'power_ftp', low: 0, high: range?.high || 60};
  case 'power_watts': return {type: 'power_watts', low: 200, high: 240};
  case 'hr_bpm': return {type: 'hr_bpm', low: 130, high: 150};
  case 'hr_max_pct': return {type: 'hr_max_pct', low: 70, high: 80};
  case 'hr_zone': return {type: 'hr_zone', zone: 2};
  case 'power_zone': return {type: 'power_zone', zone: 2};
  default: return {type: 'none'};
 }
}

function NumberInput({value, onChange, min = 0, max, width = '64px', label}: {value: number; onChange: (n: number) => void; min?: number; max?: number; width?: string; label: string}) {
 return <input type="number" aria-label={label} value={Number.isFinite(value) ? value : ''} min={min} max={max}
  onChange={e => onChange(Number(e.target.value))} style={{...inputStyle, width}}/>;
}

function StepEditor({value, onChange}: {value: CanonicalStep; onChange: (s: CanonicalStep) => void}) {
 const set = (changes: Partial<CanonicalStep>) => onChange({...value, ...changes});
 const t = value.target;
 const mode = targetMode(t);
 const d = value.duration;
 const isPower = t.type === 'power_ftp' || t.type === 'power_watts';

 return (
  <div style={{display:'grid', gap:'6px'}}>
   <div style={{display:'flex', gap:'8px', flexWrap:'wrap', alignItems:'end'}}>
    <label><span style={smallLabel}>Step</span>
     <select value={value.kind} onChange={e => set({kind: e.target.value as CanonicalStep['kind']})} style={inputStyle}>
      {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
     </select>
    </label>
    <label style={{flex:'1 1 120px'}}><span style={smallLabel}>Name</span>
     <input value={value.label} maxLength={50} placeholder={KIND_LABEL[value.kind]} onChange={e => set({label: e.target.value})} style={{...inputStyle, width:'100%'}}/>
    </label>
    <label><span style={smallLabel}>Ends</span>
     <select value={d.type} onChange={e => set({duration: e.target.value === 'time' ? {type: 'time', seconds: 300}
      : e.target.value === 'distance' ? {type: 'distance', meters: 5000} : {type: 'open'}})} style={inputStyle}>
      <option value="time">After time</option>
      <option value="distance">After distance</option>
      <option value="open">Lap button</option>
     </select>
    </label>
    {d.type === 'time' && (
     <span style={{display:'flex', gap:'4px', alignItems:'end'}}>
      <label><span style={smallLabel}>Min</span><NumberInput label="Minutes" value={Math.floor(d.seconds / 60)} width="56px"
       onChange={m => set({duration: {type: 'time', seconds: Math.max(0, m) * 60 + (d.seconds % 60)}})}/></label>
      <label><span style={smallLabel}>Sec</span><NumberInput label="Seconds" value={d.seconds % 60} max={59} width="50px"
       onChange={sec => set({duration: {type: 'time', seconds: Math.floor(d.seconds / 60) * 60 + Math.min(59, Math.max(0, sec))}})}/></label>
     </span>
    )}
    {d.type === 'distance' && (
     <label><span style={smallLabel}>Km</span><NumberInput label="Kilometres" value={d.meters / 1000} width="64px"
      onChange={km => set({duration: {type: 'distance', meters: Math.round(km * 1000)}})}/></label>
    )}
   </div>
   <div style={{display:'flex', gap:'8px', flexWrap:'wrap', alignItems:'end'}}>
    <label><span style={smallLabel}>Target</span>
     <select value={mode} onChange={e => set({target: targetForMode(e.target.value as TargetMode, t), ramp: false})} style={inputStyle}>
      {TARGET_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
     </select>
    </label>
    {'low' in t && mode !== 'below_ftp' && (
     <label><span style={smallLabel}>{value.ramp ? 'From' : 'Low'}</span><NumberInput label="Target low" value={t.low} onChange={n => set({target: {...t, low: n}})}/></label>
    )}
    {'high' in t && (
     <label><span style={smallLabel}>{mode === 'below_ftp' ? 'Below' : value.ramp ? 'To' : 'High'}</span><NumberInput label="Target high" value={t.high} onChange={n => set({target: {...t, high: n}})}/></label>
    )}
    {'zone' in t && (
     <label><span style={smallLabel}>Zone</span><NumberInput label="Zone" value={t.zone} min={1} max={t.type === 'hr_zone' ? 5 : 7} width="50px" onChange={n => set({target: {...t, zone: n}})}/></label>
    )}
    {isPower && mode !== 'below_ftp' && (
     <label style={{fontSize:'12px', color:'#c7cedb', display:'flex', gap:'4px', alignItems:'center', paddingBottom:'5px'}}>
      <input type="checkbox" checked={value.ramp} onChange={e => set({ramp: e.target.checked})}/> Ramp
     </label>
    )}
    <label style={{fontSize:'12px', color:'#c7cedb', display:'flex', gap:'4px', alignItems:'center', paddingBottom:'5px'}}>
     <input type="checkbox" checked={!!value.cadence} onChange={e => set({cadence: e.target.checked ? {low: 85, high: 95} : null})}/> Cadence
    </label>
    {value.cadence && (
     <span style={{display:'flex', gap:'4px', alignItems:'end'}}>
      <label><span style={smallLabel}>Rpm low</span><NumberInput label="Cadence low" value={value.cadence.low} width="56px" onChange={n => set({cadence: {...value.cadence!, low: n}})}/></label>
      <label><span style={smallLabel}>Rpm high</span><NumberInput label="Cadence high" value={value.cadence.high} width="56px" onChange={n => set({cadence: {...value.cadence!, high: n}})}/></label>
     </span>
    )}
   </div>
   <input value={value.instruction || ''} maxLength={200} placeholder="Instruction for the rider (optional), e.g. stay seated, smooth pedalling"
    onChange={e => set({instruction: e.target.value})} style={{...inputStyle, width:'100%'}}/>
  </div>
 );
}

function Row({children, onUp, onDown, onRemove, nested = false}: {children: React.ReactNode; onUp?: () => void; onDown?: () => void; onRemove: () => void; nested?: boolean}) {
 return (
  <div style={{display:'flex', gap:'8px', background: nested ? '#121823' : '#0f151f', border:'1px solid #202837', borderRadius:'10px', padding:'10px'}}>
   <div style={{flex:1, minWidth:0}}>{children}</div>
   <div style={{display:'flex', flexDirection:'column', gap:'4px'}}>
    {onUp && <button type="button" aria-label="Move up" onClick={onUp} style={iconButton}><ArrowUp size={12}/></button>}
    {onDown && <button type="button" aria-label="Move down" onClick={onDown} style={iconButton}><ArrowDown size={12}/></button>}
    <button type="button" aria-label="Remove step" onClick={onRemove} style={{...iconButton, color:'#ff7070'}}><Trash2 size={12}/></button>
   </div>
  </div>
 );
}

function move<T>(list: T[], from: number, to: number) {
 const copy = [...list];
 const [item] = copy.splice(from, 1);
 copy.splice(to, 0, item);
 return copy;
}

// Builds a cycling workout from steps (warmup, work, recovery, repeat blocks,
// cooldown). It edits the canonical structure directly — the same data the
// chart draws and the FIT/ZWO/ERG exporters encode.
export default function StructuredWorkoutEditor({value, onChange, ftp}: {value: CanonicalStructure; onChange: (s: CanonicalStructure) => void; ftp?: number | null}) {
 const steps = value.steps;
 const setSteps = (next: Item[]) => onChange({...value, steps: next});
 const setAt = (i: number, item: Item) => setSteps(steps.map((s, j) => j === i ? item : s));
 const total = totalSeconds(value);

 const addButton = (key: string, label: string, color: string, onClick: () => void) => (
  <button key={key} type="button" onClick={onClick}
   style={{background:'#121823', border:'1px solid #252e3e', color, padding:'6px 10px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
   + {label}
  </button>
 );

 return (
  <div style={{display:'grid', gap:'10px'}}>
   {steps.length > 0 && <WorkoutStepChart structure={value} ftp={ftp} compact/>}
   <div style={{display:'flex', justifyContent:'space-between', fontSize:'12px', color:'#828d9d'}}>
    <span>{steps.length} block{steps.length === 1 ? '' : 's'}</span>
    <span style={{color:'#9cff78', fontWeight:700}}>{total === null ? 'Includes lap/distance steps' : `Total ${formatSeconds(total)}`}</span>
   </div>

   {steps.map((item, i) => {
    const up = i > 0 ? () => setSteps(move(steps, i, i - 1)) : undefined;
    const down = i < steps.length - 1 ? () => setSteps(move(steps, i, i + 1)) : undefined;
    const remove = () => setSteps(steps.filter((_, j) => j !== i));
    if (!isRepeat(item)) {
     return <Row key={i} onUp={up} onDown={down} onRemove={remove}><StepEditor value={item} onChange={s => setAt(i, s)}/></Row>;
    }
    const setChildren = (children: CanonicalStep[]) => setAt(i, {...item, steps: children});
    return (
     <Row key={i} onUp={up} onDown={down} onRemove={remove}>
      <div style={{display:'flex', alignItems:'center', gap:'8px', marginBottom:'8px'}}>
       <strong style={{fontSize:'12px', color:'#8ecbff'}}>Repeat</strong>
       <NumberInput label="Repeat count" value={item.count} min={1} max={100} width="56px" onChange={n => setAt(i, {...item, count: n})}/>
       <span style={{fontSize:'12px', color:'#828d9d'}}>times</span>
      </div>
      <div style={{display:'grid', gap:'6px'}}>
       {item.steps.map((child, j) => (
        <Row key={j} nested
         onUp={j > 0 ? () => setChildren(move(item.steps, j, j - 1)) : undefined}
         onDown={j < item.steps.length - 1 ? () => setChildren(move(item.steps, j, j + 1)) : undefined}
         onRemove={() => setChildren(item.steps.filter((_, k) => k !== j))}>
         <StepEditor value={child} onChange={c => setChildren(item.steps.map((s, k) => k === j ? c : s))}/>
        </Row>
       ))}
       <div style={{display:'flex', gap:'6px'}}>
        {addButton('w', 'Work', '#ff9f5a', () => setChildren([...item.steps, NEW_STEP.work() as CanonicalStep]))}
        {addButton('r', 'Recovery', '#4f9d69', () => setChildren([...item.steps, NEW_STEP.recovery() as CanonicalStep]))}
       </div>
      </div>
     </Row>
    );
   })}

   <div style={{display:'flex', gap:'6px', flexWrap:'wrap'}}>
    {addButton('warmup', 'Warmup', '#8ecbff', () => setSteps([...steps, NEW_STEP.warmup()]))}
    {addButton('work', 'Work', '#ff9f5a', () => setSteps([...steps, NEW_STEP.work()]))}
    {addButton('recovery', 'Recovery', '#4f9d69', () => setSteps([...steps, NEW_STEP.recovery()]))}
    {addButton('repeat', 'Repeat block', '#ffb84d', () => setSteps([...steps, NEW_STEP.repeat()]))}
    {addButton('cooldown', 'Cooldown', '#8ecbff', () => setSteps([...steps, NEW_STEP.cooldown()]))}
   </div>
  </div>
 );
}
