import { useEffect, useState } from 'react';
import { call } from '../api.js';

// Trust folder ngay trong app (thay cho `claude` trong Terminal). which: 'studio' | 'project'. Đã trust thì chỉ hiện một dòng, compact: ẩn hẳn.
export default function TrustBox({ project, which = 'studio', compact, onTrusted }) {
  const [t, setT] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { let on = true; call('folder.trustInfo', { project, which }).then((x) => on && setT(x)).catch((e) => on && setErr(e.message)); return () => { on = false; }; }, [project, which]);
  const trust = async () => { setBusy(true); setErr(null); try { setT(await call('folder.trust', { project, which })); onTrusted?.(); } catch (e) { setErr(e.message); } setBusy(false); };
  if (!t) return err ? <div className="issue error" role="alert">{err}</div> : null;
  if (t.trusted) return compact ? null : <div className="issue ok">✓ Đã trust: <span className="mono small">{t.path}</span></div>;
  const rows = [['lệnh hook chạy tự động', t.hooks.map((h) => `${h.event}: ${h.command}`)], ['quy tắc chạy không cần hỏi', t.allow], ['MCP server', t.mcp]].filter(([, l]) => l.length);
  return (
    <div className="issue warn trust-box">
      <b>Bạn có tin tưởng folder này không?</b>
      <div className="mono small">{t.path}</div>
      {t.wider && <div className="small">Claude Code trust theo cả repo git, nên sẽ gồm mọi thứ trong folder trên.</div>}
      <div className="small">Khi trust, Claude Code áp dụng các quy tắc quyền trong .claude của folder. Chỉ trust code của bạn hoặc từ nguồn bạn tin.</div>
      {rows.map(([label, list]) => <details key={label}><summary className="small">{list.length} {label}</summary><pre className="body">{list.join('\n')}</pre></details>)}
      {t.blocked ? <div className="small">{t.blocked}</div> : <div className="row-btns"><button className="primary" disabled={busy} onClick={trust}>{busy ? 'Đang lưu…' : 'Tin tưởng folder này'}</button><span className="small muted">Cuộc đang mở: bấm "Làm mới phiên" ở tab Tiến độ để áp dụng.</span></div>}
      {err && <div className="issue error" role="alert">{err}</div>}
    </div>
  );
}
