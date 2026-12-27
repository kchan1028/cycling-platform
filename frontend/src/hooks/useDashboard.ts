import {useEffect, useRef, useState} from 'react';
import type {Dashboard, LoadStatus, Ride} from '../types/types';
import {getDashboard, getActivities} from '../api/dashboard';
import {ensureTimeZone} from '../utils/timeZone';

export function useDashboard(fallback: Dashboard) {
 const [data, setData] = useState<Dashboard>(fallback);
 // Error only until the first success. A later refresh that fails keeps the rider's real numbers and sets
 // dashboardStale, so the page can say they may be out of date.
 const [dashboardStatus, setDashboardStatus] = useState<LoadStatus>('loading');
 const [dashboardStale, setDashboardStale] = useState(false);
 const [activities, setActivities] = useState<Ride[]>([]);
 const [activitiesStatus, setActivitiesStatus] = useState<LoadStatus>('loading');
 // Stays true once any load has worked: until then an empty list doesn't mean the rider has no rides.
 const [activitiesLoaded, setActivitiesLoaded] = useState(false);
 const zoneAsked = useRef(false);
 // Only the latest request of each kind counts, so a slow older reply can't replace newer numbers.
 const dashboardRequest = useRef(0);
 const activitiesRequest = useRef(0);

 const fetchDashboard = () => {
  setDashboardStatus(previous => previous === 'ready' ? previous : 'loading');
  const request = ++dashboardRequest.current;
  getDashboard()
   .then(d => {
    if (request !== dashboardRequest.current) return;
    setData(d); setDashboardStatus('ready'); setDashboardStale(false);
    // First visit: take the browser's time zone, so "today" is right before the
    // rider ever opens Profile. These numbers were counted in the default zone, so load them again.
    // If saving the zone fails, the next load tries again.
    if (d.athlete?.id && !d.athlete.timezone && !zoneAsked.current) {
     zoneAsked.current = true;
     ensureTimeZone().then(({timezone}) => { if (timezone) fetchDashboard(); else zoneAsked.current = false; });
    }
   })
   .catch(() => {
    if (request !== dashboardRequest.current) return;
    setDashboardStatus(previous => previous === 'ready' ? previous : 'error');
    setDashboardStale(true);
   });
 };

 const loadDashboard = () => {
  fetchDashboard();
  setActivitiesStatus('loading');
  const request = ++activitiesRequest.current;
  getActivities()
   .then(rides => {
    if (request !== activitiesRequest.current) return;
    setActivities(rides);
    setActivitiesStatus('ready'); setActivitiesLoaded(true);
   })
   .catch(() => { if (request === activitiesRequest.current) setActivitiesStatus('error'); });
 };

 useEffect(() => {
  loadDashboard();
 }, []);

 return {data, setData, dashboardStatus, dashboardStale, activities, activitiesStatus, activitiesLoaded, loadDashboard};
}
