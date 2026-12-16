import {apiFetch, API_BASE} from './index';

export interface WorkoutReminderSettings {
 morning: boolean;
 evening: boolean;
 email: boolean;
 push: boolean;
 email_verified: boolean;
 push_public_key: string;
}

export type ReminderChoice = 'morning' | 'evening' | 'email' | 'push';

const url = `${API_BASE}/workout-reminders/`;

export async function getWorkoutReminders(): Promise<WorkoutReminderSettings> {
 return (await apiFetch(url)).json();
}

export async function setWorkoutReminder(choice: ReminderChoice, enabled: boolean): Promise<WorkoutReminderSettings> {
 const response = await apiFetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({[choice]: enabled})});
 return response.json();
}
