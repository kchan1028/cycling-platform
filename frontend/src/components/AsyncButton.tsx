import BusyButton from './BusyButton';
import {useState, type ButtonHTMLAttributes} from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'> & {
 onClick: () => Promise<unknown>;
};

// Keep the lock local to this action, including any follow-up requests it awaits.
export default function AsyncButton({onClick, disabled, ...props}: Props) {
 const [busy, setBusy] = useState(false);

 async function run() {
  if (disabled || busy) return;
  setBusy(true);
  try {
   await onClick();
  } finally {
   setBusy(false);
  }
 }

 return <BusyButton {...props} type="button" onClick={run} disabled={disabled || busy} aria-busy={busy}/>;
}
