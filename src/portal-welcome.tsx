import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CaptivePortalWelcomePage } from './components/portal/CaptivePortalWelcomePage';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CaptivePortalWelcomePage />
  </StrictMode>
);
