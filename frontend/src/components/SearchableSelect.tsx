import React, {useEffect, useRef, useState} from 'react';
import {ChevronDown, Search} from 'lucide-react';

export interface SearchableSelectOption {
 value: string;
 label: string;
 sublabel?: string;
}

// A dropdown that behaves like <select> but with a search box on top, for
// lists too long to scan by eye (e.g. a coach's full roster or template
// library). Uncontrolled by design: pass value="" to make it act as a
// one-off trigger that reverts to the placeholder after each pick, or pass
// the current value to make it behave like a normal persistent picker.
export default function SearchableSelect({options, value, onChange, placeholder, disabled}: {
 options: SearchableSelectOption[];
 value: string;
 onChange: (value: string) => void;
 placeholder: string;
 disabled?: boolean;
}) {
 const [open, setOpen] = useState(false);
 const [query, setQuery] = useState('');
 const containerRef = useRef<HTMLDivElement>(null);

 const selected = options.find(o => o.value === value);

 useEffect(() => {
  if (!open) return;
  const handleClickOutside = (event: MouseEvent) => {
   if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
    setOpen(false);
    setQuery('');
   }
  };
  document.addEventListener('mousedown', handleClickOutside);
  return () => document.removeEventListener('mousedown', handleClickOutside);
 }, [open]);

 const needle = query.trim().toLowerCase();
 const filtered = needle
  ? options.filter(o => o.label.toLowerCase().includes(needle) || o.sublabel?.toLowerCase().includes(needle))
  : options;

 const handleSelect = (option: SearchableSelectOption) => {
  onChange(option.value);
  setOpen(false);
  setQuery('');
 };

 return (
  <div ref={containerRef} style={{position:'relative', minWidth:'190px'}}>
   <button
    type="button"
    disabled={disabled}
    onClick={() => setOpen(o => !o)}
    style={{width:'100%', display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', background:'#121823', border:'1px solid #252e3e', color: selected ? '#f5f7fb' : '#8ecbff', padding:'8px 10px', borderRadius:'8px', fontSize:'13px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.7 : 1}}>
    <span style={{overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{selected ? selected.label : placeholder}</span>
    <ChevronDown size={14} style={{flexShrink:0, opacity:0.7}}/>
   </button>

   {open && (
    <div style={{position:'absolute', top:'calc(100% + 4px)', left:0, minWidth:'220px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'10px', boxShadow:'0 12px 28px rgba(0,0,0,0.45)', zIndex:1100, overflow:'hidden'}}>
     <div style={{display:'flex', alignItems:'center', gap:'6px', padding:'8px 10px', borderBottom:'1px solid #252e3e'}}>
      <Search size={14} style={{color:'#828d9d', flexShrink:0}}/>
      <input
       autoFocus
       type="text"
       value={query}
       onChange={e => setQuery(e.target.value)}
       placeholder="Search…"
       style={{flex:1, minWidth:0, background:'transparent', border:'none', color:'#f5f7fb', outline:'none', fontSize:'13px'}}
      />
     </div>
     <div style={{maxHeight:'240px', overflowY:'auto'}}>
      {filtered.length === 0 ? (
       <div style={{padding:'10px 12px', color:'#828d9d', fontSize:'13px'}}>No matches</div>
      ) : (
       filtered.map(option => (
        <div
         key={option.value}
         onClick={() => handleSelect(option)}
         style={{padding:'9px 12px', cursor:'pointer', fontSize:'13px', color:'#f5f7fb', background: option.value === value ? '#202837' : 'transparent'}}
         onMouseEnter={e => { if (option.value !== value) e.currentTarget.style.background = '#1b2330'; }}
         onMouseLeave={e => { if (option.value !== value) e.currentTarget.style.background = 'transparent'; }}>
         {option.label}
         {option.sublabel && <div style={{fontSize:'11px', color:'#828d9d', marginTop:'1px'}}>{option.sublabel}</div>}
        </div>
       ))
      )}
     </div>
    </div>
   )}
  </div>
 );
}
