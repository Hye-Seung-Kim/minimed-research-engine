import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import MiniMedApp from './minimed/MiniMedApp.jsx';

createRoot(document.getElementById('root')).render(<StrictMode><MiniMedApp /></StrictMode>);
