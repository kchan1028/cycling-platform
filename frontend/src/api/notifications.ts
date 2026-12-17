import {apiFetch, API_BASE} from './index';

// Every notification switch, as set in Profile, Notifications (backend views/notifications.py).
export interface NotificationSwitches {
 workout_morning: boolean;
 workout_evening: boolean;
 workout_email: boolean;
 workout_push: boolean;
 summary_today: boolean;
 summary_email: boolean;
 message_email: boolean;
 message_push: boolean;
 bike_email: boolean;
 bike_push: boolean;
 goal_email: boolean;
 goal_push: boolean;
 // Coaches only.
 coach_email?: boolean;
 athlete_goal_email?: boolean;
 athlete_goal_push?: boolean;
 all_emails_off: boolean;
}

export type NotificationSwitch = keyof NotificationSwitches;

export interface NotificationSettings extends NotificationSwitches {
 email_verified: boolean;
 health_consent: boolean;
 push_public_key: string;
 // Changed or kept at least once: the Guides step "Choose your notifications" is done.
 confirmed: boolean;
}

const url = `${API_BASE}/notifications/`;

export async function getNotificationSettings(): Promise<NotificationSettings> {
 return (await apiFetch(url)).json();
}

export async function setNotificationSwitch(name: NotificationSwitch, enabled: boolean): Promise<NotificationSettings> {
 const response = await apiFetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({[name]: enabled})});
 return response.json();
}

// Keeps the settings as they are, finishing the Guides step without changing a switch.
export async function confirmNotificationSettings(): Promise<NotificationSettings> {
 return (await apiFetch(url, {method: 'POST'})).json();
}
