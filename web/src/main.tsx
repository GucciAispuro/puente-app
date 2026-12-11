import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import { App } from './App';
import { connect } from './store';

connect();
createRoot(document.getElementById('root')!).render(<App />);
