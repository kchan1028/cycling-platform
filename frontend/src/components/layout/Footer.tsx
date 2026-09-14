import React from 'react';

export default function Footer() {
 return (
  <footer style={{textAlign: 'center', color: '#5b6472', fontSize: '13px', padding: '30px 20px'}}>
   © {new Date().getFullYear()} SurgeIQ Lab. Training guidance is approximate and does not replace coaching or medical advice.
  </footer>
 );
}
