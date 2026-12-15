import {apiFetch, API_BASE} from './index';

// One scheduled critical power test and its fit from the 3- and 12-minute efforts (when it can be fitted).
export interface CpTestResult {
 workout_id: number; date: string; ride_id: number | null;
 status: 'not_ridden' | 'no_power' | 'expired' | 'too_short' | 'not_separate' | 'not_all_out' | 'fitted';
 cp_watts?: number; w_prime_joules?: number; three_minute_watts?: number; twelve_minute_watts?: number;
 revision?: string;   // sent back when accepting, so a changed result isn't accepted unseen
}
export interface PowerModelValue {cp_watts: number; w_prime_joules: number; ride_id: number; workout_id: number; tested_on: string; tested_at: string; revision: string}
export interface CpTestState {
 tests: CpTestResult[];
 current: PowerModelValue | null;                                  // the accepted test in use
 proposal: (PowerModelValue & {id: string; sent_at: string}) | null;   // waiting for the coach
 minutes: number;
}

const base = (athleteId?: string) => athleteId === undefined ? `${API_BASE}/cp-test/`
 : `${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/cp-test/`;
const post = (body: unknown): RequestInit => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

function asState(reply: unknown): CpTestState {
 const data = reply as CpTestState | null;
 if (!data || !Array.isArray(data.tests) || typeof data.minutes !== 'number') throw new Error('The server sent an unexpected reply.');
 return data;
}

export const getCpTests = (athleteId?: string) => apiFetch(base(athleteId)).then(r => r.json()).then(asState);
export const scheduleCpTest = (date: string, athleteId?: string) => apiFetch(base(athleteId), post({date})).then(r => r.json()).then(asState);
// Takes the test as the rider's CP and W′, or sends it to their coach.
export const acceptCpTest = (test: CpTestResult) =>
 apiFetch(`${API_BASE}/cp-test/accept/`, post({workout_id: test.workout_id, revision: test.revision})).then(r => r.json()).then(asState);
export const decideCpProposal = (athleteId: string, proposalId: string, approve: boolean) =>
 apiFetch(`${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/cp-proposal/`, post({approve, proposal_id: proposalId}))
  .then(r => r.json()).then(asState);
