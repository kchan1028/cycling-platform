import React from 'react';

// "How this is worked out": a rule's working, with this rider's numbers, behind a disclosure that opens on tap.
// Until the owner confirms a rule's values (confirmed true from the API), it says they are a working estimate.
export default function RuleNote({confirmed, children}: {confirmed?: boolean; children: React.ReactNode}) {
 return <details className="rule-note">
  <summary>How this is worked out</summary>
  {!confirmed && <p className="rule-note-estimate">Working estimate: the app’s own values, not a published standard.</p>}
  {children}
 </details>;
}
