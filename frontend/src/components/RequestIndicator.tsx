import {useSyncExternalStore} from 'react';
import {isLoading, subscribeToRequests} from '../api/requestActivity';
import './requestIndicator.css';

export default function RequestIndicator() {
 const loading = useSyncExternalStore(subscribeToRequests, isLoading);
 return (
  <div aria-live="polite" aria-atomic="true" className="request-indicator">
   {loading && <span>Loading…</span>}
  </div>
 );
}
