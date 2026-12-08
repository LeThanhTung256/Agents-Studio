import { useEffect, useState } from 'react';
import { call, studio } from '../api.js';

export default function Launcher() {
  const [recent, setRecent] = useState([]);
  const [err, setErr] = useState(null);
  useEffect(() => { call('app.recent').then(setRecent).catch((e) => setErr(e.message)); }, []);
  const open = async (p) => { if (p) await studio.openProject(p); };
  return (
    <div className="launcher">
      <div className="launcher-card">
        <div className="brand"><span className="brand-mark">✳</span><h1>AgentsStudio</h1></div>
        <p className="muted">Các agent trong project là nhân sự của bạn: hỏi nhanh, họp, giao việc và theo dõi tiến độ.</p>
        <button className="primary big" onClick={async () => open(await studio.pickFolder())}>📂 Mở folder project…</button>
        {err && <div className="issue error">{err}</div>}
        <h3>Gần đây</h3>
        {recent.length === 0 && <div className="muted">Chưa có project nào.</div>}
        <ul className="recent">
          {recent.map((r) => (
            <li key={r.path} onClick={() => open(r.path)}>
              <span className="recent-icon">📁</span>
              <span className="recent-text"><b>{r.name}</b><span className="muted small">{r.path}</span></span>
              <span className="muted small">{new Date(r.openedAt).toLocaleDateString('vi-VN')}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
