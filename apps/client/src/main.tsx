import { StrictMode } from 'react';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { AppCrash } from './ui/AppCrash';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary name="app" fallback={() => <AppCrash />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
