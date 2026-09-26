import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, Route, Routes} from 'react-router-dom';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import './public/public.css';
import {AuthGate} from './auth/auth';
import App from './App';
import {publicRoutes} from './public/routes';

// Path-based routing so every public page has its own crawlable URL. Public
// pages render outside the auth gate; everything else is the signed-in app.
createRoot(document.getElementById('root')).render(
 <BrowserRouter>
  <Routes>
   {publicRoutes()}
   <Route path="*" element={<AuthGate><App/></AuthGate>}/>
  </Routes>
 </BrowserRouter>
);
