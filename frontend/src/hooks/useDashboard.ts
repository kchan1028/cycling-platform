import {useEffect, useState} from 'react';
import type {Dashboard, Ride} from '../types/types';
import {getDashboard, getActivities} from '../api/dashboard';

export function useDashboard(fallback: Dashboard) {
 const [data, setData] = useState<Dashboard>(fallback);
 const [api, setApi] = useState('Connecting…');
 const [activities, setActivities] = useState<Ride[]>([]);

 const loadDashboard = () => {
  getDashboard()
   .then(d => { setData(d); setApi('Live API'); })
   .catch(() => setApi('Demo data'));

  getActivities()
   .then(setActivities)
   .catch(() => setActivities([]));
 };

 useEffect(() => {
  loadDashboard();
 }, []);

 return {data, setData, api, activities, loadDashboard};
}
