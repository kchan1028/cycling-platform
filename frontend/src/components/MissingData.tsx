import React from 'react';

// Shown in place of a metric the rider's data can't support yet, saying what is missing.
export default function MissingData({children}: {children: React.ReactNode}) {
 return <p className="missing-data" style={{background:'#171e2c', border:'1px dashed #252e3e', borderRadius:'12px', padding:'12px 14px', color:'#828d9d', fontSize:'13px', margin:'12px 0 0'}}>{children}</p>;
}
