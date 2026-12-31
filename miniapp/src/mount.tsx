import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initTelegram } from './lib/telegram';

import { startSync } from './lib/store';

export function mount() {
  initTelegram();
  startSync();

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
