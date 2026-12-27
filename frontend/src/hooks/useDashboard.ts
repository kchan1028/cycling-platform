import {useEffect, useRef, useState, type SetStateAction} from 'react';
import type {Dashboard, DashboardWarning, LoadStatus, Ride} from '../types/types';
import {getDashboard, getActivities} from '../api/dashboard';
import {ensureTimeZone} from '../utils/timeZone';

// The rider's dashboard, counted in their own time zone. A rider with none saved yet takes the browser's first, then
// the dashboard is read again: until then "today" may be the wrong day.
async function fetchInRidersZone(): Promise<{dashboard: Dashboard; zoneMissing: boolean}> {
 const dashboard = await getDashboard();
 if (dashboard.athlete?.timezone !== '') return {dashboard, zoneMissing: false};
 const {timezone} = await ensureTimeZone();
 return timezone ? {dashboard: await getDashboard(), zoneMissing: false} : {dashboard, zoneMissing: true};
}

// Once a load has worked, the rider's real data stays on screen: a refresh that fails warns that it may be out of date,
// and the warning stays until a refresh works.
export function useDashboard(fallback: Dashboard) {
 const [data, setData] = useState<Dashboard>(fallback);
 const [dashboardStatus, setDashboardStatus] = useState<LoadStatus>('loading');
 const [dashboardWarning, setDashboardWarning] = useState<DashboardWarning>({stale: false, zone: false});
 const [activities, setActivities] = useState<Ride[]>([]);
 const [activitiesStatus, setActivitiesStatus] = useState<LoadStatus>('loading');
 // Until a load has worked, an empty list doesn't mean the rider has no rides.
 const [activitiesLoaded, setActivitiesLoaded] = useState(false);
 const everLoaded = useRef({dashboard: false, activities: false});
 // Only the latest request of each kind counts, so a slow older reply can't replace newer numbers.
 const latest = useRef({dashboard: 0, activities: 0});
 const refreshing = useRef(false);

 const fetchDashboard = () => {
  if (!everLoaded.current.dashboard) setDashboardStatus('loading');
  const request = ++latest.current.dashboard;
  refreshing.current = true;
  fetchInRidersZone().then(({dashboard, zoneMissing}) => {
   if (request !== latest.current.dashboard) return;
   refreshing.current = false;
   everLoaded.current.dashboard = true;
   setData(dashboard); setDashboardStatus('ready'); setDashboardWarning({stale: false, zone: zoneMissing});
  }).catch(() => {
   if (request !== latest.current.dashboard) return;
   refreshing.current = false;
   if (everLoaded.current.dashboard) setDashboardWarning(previous => ({...previous, stale: true}));
   else setDashboardStatus('error');
  });
 };

 // For a change the server has already saved. A refresh under way may have been read before it, so it starts again.
 const changeData = (change: SetStateAction<Dashboard>) => {
  setData(change);
  if (refreshing.current) fetchDashboard();
 };

 const fetchActivities = () => {
  // An ordinary refresh shows as loading; after a failed one the warning stays until this works.
  setActivitiesStatus(previous => previous === 'error' && everLoaded.current.activities ? previous : 'loading');
  const request = ++latest.current.activities;
  getActivities().then(rides => {
   if (request !== latest.current.activities) return;
   everLoaded.current.activities = true;
   setActivities(rides); setActivitiesStatus('ready'); setActivitiesLoaded(true);
  }).catch(() => { if (request === latest.current.activities) setActivitiesStatus('error'); });
 };

 const loadDashboard = () => {
  fetchDashboard();
  fetchActivities();
 };

 useEffect(() => {
  loadDashboard();
 }, []);

 return {data, setData: changeData, dashboardStatus, dashboardWarning, activities, activitiesStatus, activitiesLoaded, loadDashboard};
}
