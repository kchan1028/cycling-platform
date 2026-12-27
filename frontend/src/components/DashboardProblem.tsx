import type {DashboardWarning} from '../types/types';
import LoadError from './LoadError';

// Says why the numbers on screen may be wrong. `stale` is the page's own words for a refresh that failed.
export default function DashboardProblem({warning, stale, onRetry}: {warning: DashboardWarning; stale: string; onRetry: () => void}) {
 const messages = [
  warning.stale && stale,
  warning.zone && 'Your time zone couldn’t be saved, so today’s numbers may be for the wrong day. Try again, or choose your time zone in My profile.',
 ].filter(Boolean);
 return messages.length ? <LoadError message={messages.join(' ')} onRetry={onRetry}/> : null;
}
