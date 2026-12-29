import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initTelegram } from './lib/telegram';
import './styles.css';

import { startSync } from './lib/store';

initTelegram();
startSync();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
