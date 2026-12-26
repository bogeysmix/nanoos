import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { AuthProvider } from '@nanoos/shared/auth';
import '@nanoos/shared/styles.css';
import './workspace.css';
import './pages/data/data.css';
import './pages/share/share.css';
import './pages/todos.css';
import './pages/requests.css';
import './pages/costs.css';
import './pages/fame/fame.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
