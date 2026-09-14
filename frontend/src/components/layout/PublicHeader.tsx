import React from 'react';
import {Link} from 'react-router-dom';
import {Zap} from 'lucide-react';

export default function PublicHeader() {
 return (
  <header style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '24px clamp(20px, 5vw, 60px)', maxWidth: '1200px', margin: '0 auto'}}>
   <div style={{display: 'flex', gap: '9px', alignItems: 'center', fontSize: '21px', fontWeight: 800}}>
    <Zap style={{color: '#9cff78'}}/> SurgeIQ Lab
   </div>
   <Link to="/today" className="outline" style={{textDecoration: 'none', padding: '10px 18px', borderRadius: '10px', fontWeight: 700, fontSize: '14px'}}>
    Sign in
   </Link>
  </header>
 );
}
