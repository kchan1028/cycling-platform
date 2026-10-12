import {useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {getStravaStatus, connectStrava, syncStrava, disconnectStrava} from '../api/strava';

export function useStrava({loadDashboard, loadPerformance}: {
 loadDashboard: () => void;
 loadPerformance: () => void;
}) {
 const navigate = useNavigate();
 const [strava, setStrava] = useState({connected: false, loading: true, syncing: false, msg: ''});

 const checkStravaStatus = () => {
  getStravaStatus()
   .then(d => setStrava(prev => ({...prev, connected: d.connected, loading: false})))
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
  connectStrava()
   .then(d => {
    if (d.auth_url) {
     window.location.href = d.auth_url;
    }
   })
   .catch(err => setStrava(prev => ({...prev, msg: `Couldn't start the Strava connection: ${err.message}`})));
 };

 const handleSyncStrava = () => {
  setStrava(prev => ({...prev, syncing: true, msg: 'Syncing activities from Strava…'}));
  syncStrava()
   .then(d => {
    setStrava(prev => ({...prev, syncing: false, msg: `Synced ${d.synced || 0} activities (${d.new || 0} new).`}));
    loadDashboard();
    loadPerformance();
   })
   .catch(() => setStrava(prev => ({...prev, syncing: false, msg: 'Failed to sync Strava activities.'})));
 };

 const handleDisconnectStrava = () => {
  if (!window.confirm('Disconnecting revokes SurgeIQ Lab’s access on Strava and deletes the activities imported from it. Continue?')) return;
  disconnectStrava()
   .then(() => {
    setStrava({connected: false, loading: false, syncing: false, msg: 'Disconnected from Strava. Imported activities were deleted.'});
    loadDashboard();
    loadPerformance();
   })
   .catch(() => setStrava(prev => ({...prev, msg: 'Failed to disconnect from Strava.'})));
 };

 return {strava, checkStravaStatus, handleConnectStrava, handleSyncStrava, handleDisconnectStrava};
}
