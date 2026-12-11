import {useEffect, useState} from 'react';
import {useLocation} from 'react-router-dom';
import type {Workout} from '../types/types';
import {getWorkouts} from '../api/workouts';

// Fetches the workout list for Calendar and the ride details on Activities.
// setWorkouts is exposed directly too, since other flows (e.g. adding today's
// recommended workout from the Today tab) update the list without a full reload.
export function useWorkouts() {
 const {pathname} = useLocation();
 const [workouts, setWorkouts] = useState<Workout[]>([]);

 const loadWorkouts = () => {
  getWorkouts()
   .then(setWorkouts)
   .catch(() => setWorkouts([]));
 };

 useEffect(() => {
  if (pathname === '/calendar' || pathname === '/activities') loadWorkouts();
 }, [pathname]);

 return {workouts, setWorkouts, loadWorkouts};
}
