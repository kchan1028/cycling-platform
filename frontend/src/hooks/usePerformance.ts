import {useEffect, useState} from 'react';
import {useLocation} from 'react-router-dom';
import type {Performance} from '../types/types';
import {getPerformance} from '../api/performance';

// Fetches performance data when a route that displays it opens.
export function usePerformance() {
 const {pathname} = useLocation();
 const [perfData, setPerfData] = useState<Performance | null>(null);

 const [performanceError, setPerformanceError] = useState(false);

 const loadPerformance = () => {
  setPerformanceError(false);
  getPerformance()
   .then(setPerfData)
   .catch(() => setPerformanceError(true));
 };

 useEffect(() => {
  const route = pathname.replace(/\/$/, '');
  if (route === '/performance' || route === '/lab' || route === '/progression') loadPerformance();
 }, [pathname]);

 return {perfData, performanceError, loadPerformance};
}
