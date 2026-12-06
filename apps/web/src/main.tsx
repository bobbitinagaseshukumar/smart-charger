import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { warmBackendServer } from './services/webServices';
import './styles/global.css';

warmBackendServer();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
