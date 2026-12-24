import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/latin-400.css'; import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-600.css'; import '@fontsource/barlow/latin-700.css'; import '@fontsource/barlow-condensed/latin-600.css'; import '@fontsource/barlow-condensed/latin-700.css'; import '@fontsource/stix-two-text/latin-500.css'; import '@fontsource/stix-two-text/latin-500-italic.css'; import '@fontsource/stix-two-text/latin-700.css';
import '@fontsource/bodoni-moda/latin-800.css'; import '@fontsource/mrs-saint-delafield/latin-400.css'; import './pwa.ts'; import './ui/style.css'; import { App } from './ui/App.tsx';
createRoot(document.getElementById('root')!).render(<App />);
