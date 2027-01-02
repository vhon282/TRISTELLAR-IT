import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SoloCalendarPage } from './components/pages/SoloCalendarPage';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SoloCalendarPage />
  </StrictMode>
);
