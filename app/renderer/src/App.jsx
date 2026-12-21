import { Dialogs } from './components/Common.jsx';
import Launcher from './components/Launcher.jsx';
import ProjectView from './components/ProjectView.jsx';
import StudioView from './components/StudioView.jsx';

export default function App() { return <><View /><Dialogs /></>; }

function View() {
  const q = new URLSearchParams(location.search);
  const view = q.get('view') || (q.get('project') ? 'project' : 'launcher');
  if (view === 'launcher') return <Launcher />;
  if (view === 'panel') return <ProjectView projectPath={q.get('project')} panel={q.get('panel')} />;
  return <StudioView studio={q.get('project')} />;
}
