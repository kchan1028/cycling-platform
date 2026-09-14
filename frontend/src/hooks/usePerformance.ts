import {useEffect, useState} from 'react';
import {useLocation} from 'react-router-dom';
import type {Performance} from '../types/types';
import {getPerformance} from '../api/performance';

// Fetches performance data only when the Performance or Lab route is actually active.
export function usePerformance() {
 const {pathname} = useLocation();
 const [perfData, setPerfData] = useState<Performance | null>(null);

 const loadPerformance = () => {
  getPerformance()
   .then(setPerfData)
   .catch(() => {});
 };

 useEffect(() => {
  if (pathname === '/performance' || pathname === '/lab') loadPerformance();
 }, [pathname]);

 return {perfData, loadPerformance};
}
