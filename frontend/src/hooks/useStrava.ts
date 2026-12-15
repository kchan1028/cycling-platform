import {useEffect, useRef, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {ApiRequestError} from '../api';
import {getStravaStatus, connectStrava, syncStrava, disconnectStrava, importStravaHistoryPage} from '../api/strava';

export interface StravaHistoryControls {
 running: boolean;
 pending: boolean;
 needsConnection: boolean;
 start: () => void;
 pause: () => void;
}

export function useStrava({loadDashboard, loadPerformance}: {
 loadDashboard: () => void;
 loadPerformance: () => void;
}) {
 const navigate = useNavigate();
 const [strava, setStrava] = useState({connected: false, loading: true, syncing: false, msg: ''});
 const [historyState, setHistoryState] = useState({pending: false, running: false, needsConnection: false});
 const operation = useRef<'sync' | 'history' | 'disconnect' | null>(null);
 const pauseRequested = useRef(false);

 const checkStravaStatus = () => {
  getStravaStatus()
   .then(d => {
    setStrava(prev => ({...prev, connected: d.connected, loading: false}));
    if (!operation.current) setHistoryState(prev => ({...prev, pending: !!d.history_pending}));
   })
   .catch(() => setStrava(prev => ({...prev, loading: false})));
 };

 useEffect(() => {
  checkStravaStatus();

  const params = new URLSearchParams(window.location.search);
  if (params.get('strava') === 'cancelled') {
   setStrava(prev => ({...prev, msg: 'Strava connection cancelled. You can try again.'}));
   navigate('/activities', {replace: true});
  }
  if (params.get('strava') === 'connected') {
   setStrava(prev => ({...prev, msg: 'Strava connected successfully! Activity sync completed.'}));
   navigate('/activities', {replace: true});
   window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  }
 }, []);

 const handleConnectStrava = () => {
  return connectStrava()
   .then(d => {
    if (d.auth_url) {
     window.location.href = d.auth_url;
    }
   })
   .catch(err => setStrava(prev => ({...prev, msg: `Couldn't start the Strava connection: ${err.message}`})));
 };

 const handleSyncStrava = () => {
  if (operation.current) return;
  operation.current = 'sync';
  setStrava(prev => ({...prev, syncing: true, msg: 'Syncing activities from Strava…'}));
  syncStrava()
   .then(d => {
    setStrava(prev => ({...prev, syncing: false, msg: `Synced ${d.synced || 0} activities (${d.new || 0} new).`}));
    loadDashboard();
    loadPerformance();
   })
   .catch(err => setStrava(prev => ({...prev, syncing: false, msg: `Failed to sync Strava activities. ${err.message ?? ''}`.trim()})))
   .finally(() => { operation.current = null; });
 };

 const startHistory = async () => {
  if (operation.current) return;
  operation.current = 'history';
  pauseRequested.current = false;
  setHistoryState(prev => ({...prev, running: true, needsConnection: false}));
  setStrava(prev => ({...prev, syncing: true, msg: 'Importing Strava history…'}));

  let importedPage = false;
  try {
   while (!pauseRequested.current) {
    const page = await importStravaHistoryPage(importedPage || historyState.pending);
    setHistoryState(prev => ({...prev, pending: !page.done}));
    const progress = `${page.scanned.toLocaleString()} checked · ${page.imported.toLocaleString()} new`;
    if (page.done) {
     setStrava(prev => ({...prev, msg: `Strava history import complete. ${progress}.`}));
     return;
    }
    importedPage = true;
    setStrava(prev => ({...prev, msg: `Importing Strava history… ${progress}.`}));
   }
   setStrava(prev => ({...prev, msg: 'Strava history paused. Resume to continue where you left off.'}));
  } catch (err) {
   if (err instanceof ApiRequestError && err.status === 409) {
    setHistoryState(prev => ({...prev, needsConnection: true}));
   }
   setStrava(prev => ({...prev, msg: err instanceof Error ? err.message : 'Could not import Strava history.'}));
  } finally {
   operation.current = null;
   setHistoryState(prev => ({...prev, running: false}));
   setStrava(prev => ({...prev, syncing: false}));
   if (importedPage) {
    loadDashboard();
    loadPerformance();
   }
  }
 };

 const history: StravaHistoryControls = {
  ...historyState,
  start: startHistory,
  pause: () => {
   pauseRequested.current = true;
   setStrava(prev => ({...prev, msg: 'Pausing Strava history after this page…'}));
  },
 };

 const handleDisconnectStrava = () => {
  if (operation.current) return;
  if (!window.confirm('Disconnecting revokes SurgeIQ Lab’s access on Strava and deletes the activities imported from it. Continue?')) return;
  operation.current = 'disconnect';
  setStrava(prev => ({...prev, syncing: true}));
  disconnectStrava()
   .then(() => {
    setHistoryState({pending: false, running: false, needsConnection: false});
    setStrava({connected: false, loading: false, syncing: false, msg: 'Disconnected from Strava. Imported activities were deleted.'});
    loadDashboard();
    loadPerformance();
   })
   .catch(() => setStrava(prev => ({...prev, syncing: false, msg: 'Failed to disconnect from Strava.'})))
   .finally(() => { operation.current = null; });
 };

 return {strava, history, checkStravaStatus, handleConnectStrava, handleSyncStrava, handleDisconnectStrava};
}
