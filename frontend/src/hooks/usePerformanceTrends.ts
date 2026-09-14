import {useEffect, useState} from 'react';
import {useLocation} from 'react-router-dom';
import type {PerformanceTrends} from '../types/types';
import {getPerformanceTrends} from '../api/trends';

// Fetches the Last 30 Days / This Season / Last Season comparison only when
// the Performance Trends route is actually active.
export function usePerformanceTrends() {
 const {pathname} = useLocation();
 const [trends, setTrends] = useState<PerformanceTrends | null>(null);

 useEffect(() => {
  if (pathname === '/performance/trends') {
   getPerformanceTrends().then(setTrends).catch(() => {});
  }
 }, [pathname]);

 return trends;
}
