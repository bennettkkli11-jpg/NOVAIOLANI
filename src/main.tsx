import {createRoot} from 'react-dom/client';
import {installScriptCorsGuard} from './services/scriptCorsGuard.ts';
import {AppErrorBoundary} from './components/AppErrorBoundary.tsx';
import App from './App.tsx';
import './index.css';

installScriptCorsGuard();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
