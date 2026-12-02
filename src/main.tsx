import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { isRetiredGuidePath } from './retired-guides';

const host = document.getElementById('root');
if (!host) throw new Error('Root element #root not found');

if (isRetiredGuidePath(window.location.pathname, import.meta.env.BASE_URL)) {
  window.location.replace(
    new URL(`${import.meta.env.BASE_URL}404.html`, window.location.origin).href,
  );
} else {
  createRoot(host).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
