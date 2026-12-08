import Launcher from './components/Launcher.jsx';
import ProjectView from './components/ProjectView.jsx';

export default function App() {
  const q = new URLSearchParams(location.search);
  const view = q.get('view') || (q.get('project') ? 'project' : 'launcher');
  if (view === 'launcher') return <Launcher />;
  return <ProjectView projectPath={q.get('project')} panel={view === 'panel' ? q.get('panel') : null} />;
}
