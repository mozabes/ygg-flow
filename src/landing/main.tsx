import '@mozabes/ygg-ui/styles';
import '@mozabes/ygg-charts/styles';
import '@fontsource-variable/bricolage-grotesque';
import '../main.css';
import './landing.css';
import { createRoot } from 'react-dom/client';
import { Landing } from './Landing.tsx';

createRoot(document.getElementById('root')!).render(<Landing />);
