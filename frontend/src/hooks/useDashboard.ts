import {useEffect, useState} from 'react';
import type {Dashboard, LoadStatus, Ride} from '../types/types';
import {getDashboard, getActivities} from '../api/dashboard';
import {ensureTimeZone} from '../utils/timeZone';

export function useDashboard(fallback: Dashboard) {
 const [data, setData] = useState<Dashboard>(fallback);
 // Error only until the first success: a later refresh that fails keeps the rider's real numbers.
 const [dashboardStatus, setDashboardStatus] = useState<LoadStatus>('loading');
 const [activities, setActivities] = useState<Ride[]>([]);
 const [activitiesStatus, setActivitiesStatus] = useState<LoadStatus>('loading');

 const loadDashboard = () => {
  setDashboardStatus(previous => previous === 'ready' ? previous : 'loading');
  getDashboard()
   .then(d => {
    setData(d); setDashboardStatus('ready');
    // First visit: take the browser's time zone, so "today" is right before the
    // rider ever opens Profile.
    if (d.athlete?.id && !d.athlete.timezone) ensureTimeZone();
   })
   .catch(() => setDashboardStatus(previous => previous === 'ready' ? previous : 'error'));

  setActivitiesStatus('loading');
  getActivities()
   .then(rides => {
    setActivities(rides);
    setActivitiesStatus('ready');
   })
   .catch(() => setActivitiesStatus('error'));
 };

 useEffect(() => {
  loadDashboard();
 }, []);

 return {data, setData, dashboardStatus, activities, activitiesStatus, loadDashboard};
}
