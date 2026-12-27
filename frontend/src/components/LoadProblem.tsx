import {Link} from 'react-router-dom';

// A failed load with the way forward that can work: missing consent is fixed in My profile, anything else by retrying.
export default function LoadProblem({message, onRetry}: {message: string; onRetry: () => void}) {
 const needsConsent = /training data consent in My profile/.test(message);
 return <div>
  <p role="alert">{message}</p>
  {needsConsent
   ? <p><Link to="/profile#data-privacy">Open consent settings in My profile</Link></p>
   : <button type="button" className="outline" onClick={onRetry}>Try again</button>}
 </div>;
}
