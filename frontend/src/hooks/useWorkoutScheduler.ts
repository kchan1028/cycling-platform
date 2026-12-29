import {useState} from 'react';
import {dateKey} from '../utils/calendarDates';
import type {NewWorkoutDraft} from '../pages/Calendar';
import {defaultStructure} from '../components/workout/StructuredWorkoutEditor';

// Local UI state for scheduling a workout onto the calendar: the "Schedule
// Structured Workout" modal's open/closed state and draft fields, shared
// between the Performance tab (which can prefill and open it) and the
// Calendar tab (which owns the modal itself).
export function useWorkoutScheduler() {
 const [calendarDate, setCalendarDate] = useState(new Date());
 const [showAddModal, setShowAddModal] = useState(false);
 const [deviceSyncStatus, setDeviceSyncStatus] = useState('');
 const [newWorkout, setNewWorkout] = useState<NewWorkoutDraft>({
  name: '',
  scheduled_date: dateKey(new Date()),
  workout_type: 'Endurance',
  duration_minutes: 60,
  target_intensity: 0.68,
  notes: '',
  structure: defaultStructure(),
 });

 return {
  calendarDate, setCalendarDate,
  showAddModal, setShowAddModal,
  deviceSyncStatus, setDeviceSyncStatus,
  newWorkout, setNewWorkout,
 };
}

export type WorkoutScheduler = ReturnType<typeof useWorkoutScheduler>;
