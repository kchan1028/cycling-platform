import {useEffect, useRef} from 'react';

const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const stack: object[] = [];

// Modal dialog behaviour: focus moves in on open, Tab/Shift+Tab and Escape apply to the topmost dialog only, focus returns to the trigger on close.
export function useDialog<T extends HTMLElement = HTMLDivElement>(open: boolean, onClose: () => void) {
 const ref = useRef<T>(null);
 const onCloseRef = useRef(onClose);
 onCloseRef.current = onClose;

 useEffect(() => {
  if (!open) return;
  const token = {};
  stack.push(token);
  const trigger = document.activeElement as HTMLElement | null;
  const el = ref.current;
  (el?.querySelector<HTMLElement>(FOCUSABLE) || el)?.focus();
  const onKey = (e: KeyboardEvent) => {
   if (stack[stack.length - 1] !== token) return;
   if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return; }
   if (e.key !== 'Tab' || !el) return;
   const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(n => n.offsetParent !== null || n === document.activeElement);
   if (!items.length) { e.preventDefault(); el.focus(); return; }
   const first = items[0], last = items[items.length - 1], active = document.activeElement;
   if (!el.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
   else if (e.shiftKey && (active === first || active === el)) { e.preventDefault(); last.focus(); }
   else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  return () => {
   document.removeEventListener('keydown', onKey);
   stack.splice(stack.indexOf(token), 1);
   if (trigger?.isConnected) trigger.focus();
  };
 }, [open]);

 return ref;
}
