import {apiFetch, API_BASE} from './index';

export interface MessageThread {
 id: number;
 name: string;
 athlete_id: number;
 viewer_is_coach: boolean;
 unread?: number;
}

export interface Message {
 id: number;
 sender: string;
 body: string;
 mine: boolean;
 created_at: string;
}

export interface Inbox {
 threads: MessageThread[];
 announcements_unread?: number;
 can_announce: boolean;
 message_daily_email: boolean;
 push_public_key: string;
}

export interface MessagePage {items: Message[]; before: number | null}
export type MessageDestination = 'announcements' | number;

const base = `${API_BASE}/messages/`;

function address(destination: MessageDestination) {
 return destination === 'announcements' ? `${base}announcements/` : `${base}threads/${destination}/`;
}

function post(body: unknown): RequestInit {
 return {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
}

export async function getInbox(signal: AbortSignal): Promise<Inbox> {
 const response = await apiFetch(base, {signal});
 const inbox = await response.json();
 if (!Array.isArray(inbox?.threads)) throw new Error('Couldn’t read the inbox.');
 return inbox;
}

export async function getMessages(destination: MessageDestination, signal: AbortSignal, before?: number, mark = false): Promise<MessagePage> {
 const params = new URLSearchParams();
 if (before !== undefined) params.set('before', String(before));
 if (mark) params.set('mark', '1');
 const query = params.toString();
 const response = await apiFetch(address(destination) + (query ? `?${query}` : ''), {signal});
 const page = await response.json();
 if (!Array.isArray(page?.items)) throw new Error('Couldn’t read messages.');
 return page;
}

export async function sendMessage(destination: MessageDestination, body: string, client_id: string): Promise<Message> {
 const response = await apiFetch(address(destination), post({body, client_id}));
 return response.json();
}

export async function setMessageEmail(enabled: boolean) {
 const response = await apiFetch(`${base}email/`, post({enabled}));
 return response.json() as Promise<{message_daily_email: boolean}>;
}

export async function enableMessagePush(subscription: PushSubscription) {
 await apiFetch(`${base}push/`, post(subscription.toJSON()));
}

export async function disableMessagePush(endpoint: string) {
 await apiFetch(`${base}push/`, {...post({endpoint}), method: 'DELETE'});
}
