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

export async function getInbox(signal: AbortSignal, background = false): Promise<Inbox> {
 const response = await apiFetch(base, {signal, background});
 const inbox = await response.json();
 if (!Array.isArray(inbox?.threads)) throw new Error('Couldn’t read the inbox.');
 return inbox;
}

export async function getMessages(destination: MessageDestination, signal: AbortSignal, {before, background}: {before?: number; background?: boolean} = {}): Promise<MessagePage> {
 const response = await apiFetch(address(destination) + (before === undefined ? '' : `?before=${before}`), {signal, background});
 const page = await response.json();
 if (!Array.isArray(page?.items)) throw new Error('Couldn’t read messages.');
 return page;
}

export async function acknowledgeMessages(destination: MessageDestination, lastReadId: number) {
 await apiFetch(address(destination) + 'read/', {...post({last_read_id: lastReadId}), background: true});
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

// Whether this browser's subscription is registered to the signed-in account (not another rider's on a shared browser).
export async function messagePushIsMine(endpoint: string): Promise<boolean> {
 const response = await apiFetch(`${base}push/status/`, {...post({endpoint}), background: true});
 return (await response.json()).mine === true;
}

export async function disableMessagePush(endpoint: string) {
 await apiFetch(`${base}push/`, {...post({endpoint}), method: 'DELETE'});
}
