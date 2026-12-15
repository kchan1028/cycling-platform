import React, {Children, Component, createRef, type ButtonHTMLAttributes} from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {'aria-busy': boolean};

// Capture the idle border box before React changes the label, icon or disabled
// styles. This also covers keyboard submits and file-picker callbacks.
export default class BusyButton extends Component<Props, {}, DOMRect | null> {
 private button = createRef<HTMLButtonElement>();

 getSnapshotBeforeUpdate(previous: Props) {
  if (previous['aria-busy'] || !this.props['aria-busy']) return null;
  return this.button.current?.getBoundingClientRect() ?? null;
 }

 componentDidUpdate(previous: Props, _state: {}, size: DOMRect | null) {
  const button = this.button.current;
  if (!button) return;
  if (previous['aria-busy'] && !this.props['aria-busy']) {
   button.removeAttribute('data-size-locked');
   button.removeAttribute('data-spinner-only');
   button.style.removeProperty('--idle-width');
   button.style.removeProperty('--idle-height');
  } else if (size && size.width && size.height) {
   button.setAttribute('data-size-locked', '');
   button.style.setProperty('--idle-width', size.width + 'px');
   button.style.setProperty('--idle-height', size.height + 'px');
   // Short controls like "Save" may not fit both a spinner and "Saving…".
   button.toggleAttribute('data-spinner-only', button.scrollWidth > button.clientWidth);
  }
 }

 render() {
  const {children, ...props} = this.props;
  return <button {...props} ref={this.button}>
   {Children.map(children, child =>
    props['aria-busy'] && typeof child === 'string' && child.trim() ? <span className="busy-label">{child}</span> : child
   )}
  </button>;
 }
}
