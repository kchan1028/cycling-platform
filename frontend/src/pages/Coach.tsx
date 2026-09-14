import React from 'react';

export default function Coach({onReturnToday}: {onReturnToday: () => void}) {
 return (
  <div style={{padding:'40px 0', textAlign:'center', color:'#828d9d'}}>
   <h2>AI Coach Insights</h2>
   <p>Coming soon in the next platform update.</p>
   <button className="outline" onClick={onReturnToday} style={{cursor:'pointer', marginTop:'15px'}}>Return to Today</button>
  </div>
 );
}
