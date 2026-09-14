import React from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter} from 'react-router-dom';
import './styles.css';
import {AuthGate} from './auth/auth';
import App from './App';

createRoot(document.getElementById('root')).render(
 <HashRouter>
  <AuthGate>
   <App/>
  </AuthGate>
 </HashRouter>
);
