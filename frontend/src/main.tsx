import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import './public/public.css';
import RequestIndicator from './components/RequestIndicator';
import RootRoutes from './routes/RootRoutes';

createRoot(document.getElementById('root')).render(
 <BrowserRouter>
  <RootRoutes/>
  <RequestIndicator/>
 </BrowserRouter>
);
