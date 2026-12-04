import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { setAiToken } from './lib/ai';
import { supabase } from './store/sync';
import './styles.css';

setAiToken(async () => (await supabase?.auth.getSession())?.data.session?.access_token);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
