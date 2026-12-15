import React from 'react';
import {Navigate, Route, Routes} from 'react-router-dom';
import {AuthGate} from '../auth/auth';
import App from '../App';
import {accountsEnabled} from '../features';
import {publicRoutes} from '../public/routes';
import SharedPage from '../public/pages/SharedPage';

// Path-based routing so every public page has its own crawlable URL. Public
// pages render outside the auth gate; everything else is the signed-in app.
// Off localhost there are no accounts yet, so any non-public path (/today,
// /login, /signup, …) goes to the public home page instead of the sign-in form.
export default function RootRoutes() {
 return (
  <Routes>
   {publicRoutes()}
   {/* A rider's shared ride or recap: public, outside sign-in, never indexed or in the sitemap. */}
   <Route path="/s/:slug" element={<SharedPage/>}/>
   <Route path="*" element={accountsEnabled() ? <AuthGate><App/></AuthGate> : <Navigate to="/" replace/>}/>
  </Routes>
 );
}
