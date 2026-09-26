import type {CanonicalRepeat, CanonicalStep, CanonicalStructure, CanonicalTarget} from '../../types/types';

// Display helpers for the canonical structured workout. The editor, chart,
// plan views and export panel all read the same structure through these.

export const KIND_COLOR: Record<CanonicalStep['kind'], string> = {
 warmup: '#5981a8', work: '#ff9f5a', recovery: '#4f9d69', rest: '#3b4658', cooldown: '#5981a8',
};
export const KIND_LABEL: Record<CanonicalStep['kind'], string> = {
 warmup: 'Warmup', work: 'Work', recovery: 'Recovery', rest: 'Rest', cooldown: 'Cooldown',
};

export const isRepeat = (step: CanonicalStep | CanonicalRepeat): step is CanonicalRepeat => step.kind === 'repeat';

export function formatDuration(step: CanonicalStep) {
 const d = step.duration;
 if (d.type === 'open') return 'Until lap press';
 if (d.type === 'distance') return d.meters >= 1000 ? `${+(d.meters / 1000).toFixed(2)} km` : `${d.meters} m`;
 return formatSeconds(d.seconds);
}

export function formatSeconds(total: number) {
 const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
 if (h) return `${h} h${m ? ` ${m} min` : ''}`;
 return m && s ? `${m} min ${s} s` : m ? `${m} min` : `${s} s`;
}

// `ftp` is only passed when the athlete has confirmed it; watts are display-only.
export function formatTarget(target: CanonicalTarget, ramp = false, ftp?: number | null) {
 const range = (low: number, high: number, unit: string) =>
  (low === 0 ? `<${high}` : low === high ? `${low}` : `${low}–${high}`) + unit;
 switch (target.type) {
  case 'power_ftp': {
   const watts = ftp ? ` (${range(Math.round(ftp * target.low / 100), Math.round(ftp * target.high / 100), ' W')})` : '';
   return (ramp ? `Ramp ${target.low}→${target.high}% FTP` : range(target.low, target.high, '% FTP')) + watts;
  }
  case 'power_watts': return ramp ? `Ramp ${target.low}→${target.high} W` : range(target.low, target.high, ' W');
  case 'hr_bpm': return range(target.low, target.high, ' bpm');
  case 'hr_max_pct': return range(target.low, target.high, '% max HR');
  case 'power_zone': return `Power zone ${target.zone}`;
  case 'hr_zone': return `HR zone ${target.zone}`;
  default: return 'No target';
 }
}

export function formatCadence(step: CanonicalStep) {
 if (!step.cadence) return '';
 const {low, high} = step.cadence;
 return `${low === high ? low : `${low}–${high}`} rpm`;
}

// Nominal seconds for layout: open/distance steps get a fixed share.
export const layoutSeconds = (step: CanonicalStep) => step.duration.type === 'time' ? step.duration.seconds : 300;

// Total time, or null when a step is distance/lap based (matches backend summary()).
export function totalSeconds(structure: CanonicalStructure): number | null {
 let total = 0;
 for (const step of structure.steps) {
  const children = isRepeat(step) ? step.steps : [step];
  const count = isRepeat(step) ? step.count : 1;
  for (const child of children) {
   if (child.duration.type !== 'time') return null;
   total += child.duration.seconds * count;
  }
 }
 return total;
}

export function stepCount(structure: CanonicalStructure) {
 return structure.steps.reduce((n, s) => n + (isRepeat(s) ? s.steps.length : 1), 0);
}
