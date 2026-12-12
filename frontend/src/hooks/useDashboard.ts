import {useEffect, useState} from 'react';
import type {Dashboard, Ride} from '../types/types';
import {getDashboard, getActivities} from '../api/dashboard';
import {ensureTimeZone} from '../utils/timeZone';

export function useDashboard(fallback: Dashboard) {
 const [data, setData] = useState<Dashboard>(fallback);
 const [api, setApi] = useState('Connecting…');
 const [activities, setActivities] = useState<Ride[]>([]);
 const [activitiesStatus, setActivitiesStatus] = useState<'loading' | 'ready' | 'error'>('loading');

 const loadDashboard = () => {
  getDashboard()
   .then(d => {
    setData(d); setApi('Live API');
    // First visit: take the browser's time zone, so "today" is right before the
    // rider ever opens Profile.
    if (d.athlete?.id && !d.athlete.timezone) ensureTimeZone();
   })
   .catch(() => setApi('Demo data'));

  setActivitiesStatus('loading');
  getActivities()
   .then(rides => {
    setActivities(rides);
    setActivitiesStatus('ready');
   })
   .catch(() => {
    setActivities([]);
    setActivitiesStatus('error');
   });
 };

 useEffect(() => {
  loadDashboard();
 }, []);

 return {data, setData, api, activities, activitiesStatus, loadDashboard};
}
