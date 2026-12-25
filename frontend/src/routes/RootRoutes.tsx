import React from 'react';
import {Route, Routes} from 'react-router-dom';
import {AuthGate} from '../auth/auth';
import App from '../App';
import {accountsEnabled} from '../features';
import {publicRoutes} from '../public/routes';
import NotFoundPage from '../public/pages/NotFound';
import SharedPage from '../public/pages/SharedPage';

// Path-based routing so every public page has its own crawlable URL. Public
// pages render outside the auth gate; everything else is the signed-in app.
// A build without accounts (see features.ts) shows "Page not found" for any other
// path, app paths such as /today and /login included, never the sign-in form.
export default function RootRoutes() {
 return (
  <Routes>
   {publicRoutes()}
   {/* A rider's shared ride or recap: public, outside sign-in, never indexed or in the sitemap. */}
   <Route path="/s/:slug" element={<SharedPage/>}/>
   <Route path="*" element={accountsEnabled() ? <AuthGate><App/></AuthGate> : <NotFoundPage/>}/>
  </Routes>
 );
}
