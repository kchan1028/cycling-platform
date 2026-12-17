import {apiFetch, API_BASE} from './index';

export interface RuleConfirmation {
 // Names this confirmation: withdrawing sends it, so a newer one made since is kept.
 id: number;
 // The confirming account's name; empty once that account is deleted.
 by: string;
 at: string;
 // False when a value has changed since: the rule needs confirming again.
 current: boolean;
}

export interface AnalysisRule {
 key: string;
 // Each value as it is in code (JSON), in the rule's order.
 values: {name: string; value: string}[];
 // A hash of the values: confirming sends it back, so a confirmation is of the values the page showed.
 fingerprint: string;
 confirmed: boolean;
 confirmation: RuleConfirmation | null;
}

// Admin-only: every analysis rule and whether the owner has confirmed it.
export function getAnalysisRules(): Promise<{rules: AnalysisRule[]}> {
 return apiFetch(`${API_BASE}/admin/rules/`).then(r => r.json());
}

export function confirmAnalysisRule(rule: AnalysisRule): Promise<AnalysisRule> {
 return apiFetch(`${API_BASE}/admin/rules/${rule.key}/confirmation/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fingerprint: rule.fingerprint}),
 }).then(r => r.json());
}

// Sends the confirmation the page showed, so a newer one made since isn't withdrawn by mistake.
export function withdrawAnalysisRule(rule: AnalysisRule): Promise<AnalysisRule> {
 return apiFetch(`${API_BASE}/admin/rules/${rule.key}/confirmation/`, {
  method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: rule.confirmation?.id}),
 }).then(r => r.json());
}
