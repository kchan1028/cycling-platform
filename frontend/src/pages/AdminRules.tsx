import React, {useEffect, useMemo, useState} from 'react';
import {confirmAnalysisRule, getAnalysisRules, withdrawAnalysisRule, type AnalysisRule} from '../api/analysisRules';
import {parseRuleSections, type RuleDocSection} from '../utils/analysisRulesDoc';
// The doc is the one place each value is described in plain words; this page reads it rather than repeat it.
import rulesDoc from '../../../docs/analysis-rules.md?raw';
import './adminJobs.css';
import './adminRules.css';

function day(value: string) {
 return new Date(value).toLocaleDateString(undefined, {dateStyle: 'medium'});
}

// The rule's state in words first; colour only repeats it. The detail reads on from the label.
function ruleState(rule: AnalysisRule): {label: string; detail: string; tone: 'ok' | 'bad' | 'quiet'} {
 const confirmation = rule.confirmation;
 if (!confirmation) return {label: 'Working estimate', detail: ': not confirmed yet.', tone: 'quiet'};
 const who = `${confirmation.by || 'an account since deleted'} on ${day(confirmation.at)}`;
 if (!confirmation.current) {
  return {label: 'Working estimate', detail: `: confirmed by ${who}, but a value has changed since. Confirm the new values to drop “working estimate” again.`, tone: 'bad'};
 }
 return {label: 'Confirmed', detail: ` by ${who}. Screens don’t say “working estimate” for this rule.`, tone: 'ok'};
}

// Backticked names in the doc's text read as code.
function DocText({text}: {text: string}) {
 return <>{text.split(/(`[^`]+`)/).map((part, index) => part.startsWith('`') && part.endsWith('`')
  ? <code key={index}>{part.slice(1, -1)}</code> : part)}</>;
}

function RuleSection({rule, section, onChange}: {rule: AnalysisRule; section?: RuleDocSection; onChange: (rule: AnalysisRule) => void}) {
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const state = ruleState(rule);
 const inCode = Object.fromEntries(rule.values.map(value => [value.name, value.value]));
 const described = new Set(section?.rows.map(row => row.name));
 // A value in code the doc doesn't describe is still shown, and the rule can't be confirmed until the doc has it.
 const undescribed = rule.values.filter(value => !described.has(value.name));
 const rows = [...(section?.rows ?? []), ...undescribed.map(value => ({name: value.name, label: value.name, current: value.value, what: ''}))];
 const headingId = `rule-${rule.key}`;

 function act(action: (rule: AnalysisRule) => Promise<AnalysisRule>) {
  setSaving(true);
  setError('');
  action(rule).then(onChange).catch(err => setError(err.message)).finally(() => setSaving(false));
 }

 return (
  <section aria-labelledby={headingId + '-title'} id={headingId}>
   <h2 id={headingId + '-title'}>{section?.title ?? rule.key}</h2>
   <p className="rule-status" aria-live="polite">
    <span className={`job-state ${state.tone}`}>{state.label}</span>{state.detail}
   </p>
   <ul className="rule-values">
    {rows.map(row => (
     <li key={row.label}>
      <span className="rule-value-name">{row.name ? <code>{row.name}</code> : row.label}</span>
      <strong><DocText text={row.current}/></strong>
      {row.what && <p><DocText text={row.what}/></p>}
      {row.name && inCode[row.name] !== undefined && <small>In code: <code>{inCode[row.name]}</code></small>}
     </li>
    ))}
   </ul>
   {undescribed.length > 0 && <p className="rule-error">{undescribed.map(value => value.name).join(', ')} {undescribed.length === 1 ? 'isn’t' : 'aren’t'} described in docs/analysis-rules.md yet, so this rule can’t be confirmed until the doc says what {undescribed.length === 1 ? 'it does' : 'they do'}.</p>}
   {error && <p role="alert" className="rule-error">{error}</p>}
   <div className="rule-actions">
    {!rule.confirmed && <button type="button" className="rule-button" disabled={saving || undescribed.length > 0} onClick={() => act(confirmAnalysisRule)}>{rule.confirmation ? 'Confirm the new values' : 'Confirm these values'}</button>}
    {/* A confirmation of values since changed can be withdrawn too, so putting the old values back doesn't revive it. */}
    {rule.confirmation && <button type="button" className="rule-button quiet" disabled={saving} onClick={() => act(withdrawAnalysisRule)}>Withdraw confirmation</button>}
   </div>
  </section>
 );
}

export default function AdminRules() {
 const doc = useMemo(() => parseRuleSections(rulesDoc), []);
 const [rules, setRules] = useState<AnalysisRule[] | null>(null);
 const [error, setError] = useState('');

 useEffect(() => {
  let current = true;
  getAnalysisRules()
   .then(data => { if (current) setRules(data.rules); })
   .catch(err => { if (current) setError(err.message); });
  return () => { current = false; };
 }, []);

 const replace = (changed: AnalysisRule) => setRules(list => list && list.map(rule => rule.key === changed.key ? changed : rule));
 const title = (rule: AnalysisRule) => doc[rule.key]?.title ?? rule.key;

 return (
  <div className="admin-jobs admin-rules">
   <header>
    <div>
     <span className="kicker">Admin Tools</span>
     <h1>Analysis rules</h1>
     <p>The values the power profile, limiter sessions, suggested goals and the other analysis cards run on. They are the app’s own choices, so screens say “working estimate” until you confirm a rule here. Changing a value is a code change, and it clears that rule’s confirmation until you confirm it again.</p>
    </div>
   </header>
   {error && <p role="alert" className="rule-error">{error}</p>}
   {!rules && !error && <p style={{color: '#828d9d'}}>Loading…</p>}
   {rules && (
    <>
     <section aria-labelledby="rules-heading">
      <h2 id="rules-heading">Rules</h2>
      <div className="jobs-scroll" role="region" aria-label="Rules table" tabIndex={0}>
       <table>
        <caption className="sr-only">{rules.filter(rule => rule.confirmed).length} of {rules.length} rules confirmed.</caption>
        <thead><tr><th scope="col">Rule</th><th scope="col">State</th><th scope="col">Confirmed by</th><th scope="col">Confirmed on</th></tr></thead>
        <tbody>
         {rules.map(rule => (
          <tr key={rule.key}>
           <th scope="row"><a href={`#rule-${rule.key}`}>{title(rule)}</a></th>
           <td><span className={`job-state ${ruleState(rule).tone}`}>{ruleState(rule).label}</span>{rule.confirmation && !rule.confirmation.current && <small>Values changed</small>}</td>
           <td>{rule.confirmation ? rule.confirmation.by || 'Deleted account' : ''}</td>
           <td>{rule.confirmation ? day(rule.confirmation.at) : ''}</td>
          </tr>
         ))}
        </tbody>
       </table>
      </div>
     </section>
     {rules.map(rule => <RuleSection key={rule.key} rule={rule} section={doc[rule.key]} onChange={replace}/>)}
    </>
   )}
  </div>
 );
}
