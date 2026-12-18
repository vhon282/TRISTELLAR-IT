import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { VoucherRegistrationPage } from './components/vouchers/VoucherRegistrationPage';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <VoucherRegistrationPage />
  </StrictMode>
);
