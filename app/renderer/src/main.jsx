import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './layout.css';
import { applyTheme, loadTheme, watchTheme } from './theme.js';

applyTheme(loadTheme()); // trước khi vẽ để không nháy màu mặc định
watchTheme();
createRoot(document.getElementById('root')).render(<App />);
