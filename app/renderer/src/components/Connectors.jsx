import { useState } from 'react';
import { call } from '../api.js';
import { ask, colorFor } from './Common.jsx';
import Icon from './Icon.jsx';

const CLAUDE_CONNECTORS = 'https://claude.ai/settings/connectors';
const SOURCE = { claudeai: 'Tài khoản claude.ai', user: 'Cài trên máy này', project: 'Của studio', local: 'Cài trên máy này' };
const STATUS = { connected: ['Đã kết nối', 'ok'], 'needs-auth': ['Chưa đăng nhập', 'mut'], pending: ['Đang khởi động', 'warn'], disabled: ['Đang tắt', 'mut'], failed: ['Không chạy được', 'err'], unset: ['Plugin chưa có địa chỉ', 'mut'] };
const GROUPS = [['Cần đăng nhập', ['needs-auth']], ['Đã kết nối', ['connected']], ['Chưa dùng được', ['failed', 'pending', 'disabled', 'unset']]];
export const needLogin = (p) => (p.health?.mcp ?? []).filter((x) => x.status === 'needs-auth').length;

// Tab Kết nối: đăng nhập connector ngay trong app (trình duyệt mở trang của dịch vụ, xong thì tự nhận)
export default function Connectors({ ctx }) {
  const { p, project, s } = ctx;
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null); // connector đang ngắt
  const list = p.health?.mcp; const logins = p.logins ?? {};
  const session = p.settings.modes.work.session ?? 'noConnectors';
  const run = (method, name) => { setErr(null); return call(method, { project, name }).catch((e) => { setErr(e.message); return null; }); };
  const login = async (name) => { const r = await run('connector.login', name); if (r?.url) window.open(r.url, '_blank', 'noreferrer'); };
  const logout = async (x) => { if (!await ask(`Ngắt kết nối ${x.label}?\n\nClaude Code trên máy này cũng sẽ bị đăng xuất khỏi ${x.label}. Kết nối lại lúc nào cũng được.`, 'Ngắt kết nối')) return; setBusy(x.name); await run('connector.logout', x.name); setBusy(null); };
  const row = (x) => {
    const l = logins[x.name]; const [text, tone] = STATUS[x.status] ?? [x.status, 'mut']; const active = l && l.status !== 'error';
    return (
      <div key={x.name} className="conn">
        <span className="conn-logo" style={{ '--c': colorFor(x.label) }} aria-hidden="true">{x.label[0].toUpperCase()}</span>
        <div className="conn-text">
          <b>{x.label}</b>
          <div className="small muted">{x.source === 'plugin' ? `Plugin ${x.plugin}` : SOURCE[x.source] ?? x.source}{x.status === 'connected' && x.tools ? ` · ${x.tools} công cụ` : ''}</div>
          {active && <div className="small conn-wait" role="status">{l.status === 'starting' ? 'Đang mở trang đăng nhập…' : <>Đang chờ bạn đăng nhập trên trình duyệt. <a href={l.url} target="_blank" rel="noreferrer">Mở lại trang</a></>}</div>}
          {l?.status === 'error' && <div className="small red" role="alert">{l.error}</div>}
          {x.error && x.status === 'failed' && <div className="small red">{x.error}</div>}
        </div>
        {active ? <button onClick={() => run('connector.cancel', x.name)}>Huỷ</button> : <>
          <span className={'state ' + tone}>{text}</span>
          {x.status === 'needs-auth' && <button className="primary" onClick={() => login(x.name)}>Kết nối</button>}
          {x.status === 'connected' && x.canLogout && <button className="ghost" disabled={busy === x.name} onClick={() => logout(x)}>{busy === x.name ? 'Đang ngắt…' : 'Ngắt'}</button>}
        </>}
      </div>
    );
  };
  return (
    <div className="form">
      <div className="row-btns">
        <p className="muted grow">Cho agent dùng Figma, Notion, Gmail… Bấm Kết nối, đăng nhập trên trình duyệt rồi quay lại đây.</p>
        <button disabled={s.healthChecking} onClick={() => call('project.health', { project })}><Icon name="refresh" size={14} />{s.healthChecking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}</button>
      </div>
      <div className="setting-box">
        <label><input type="checkbox" className="switch" checked={session === 'full'} onChange={(e) => call('project.settings', { project, patch: { modes: { work: { session: e.target.checked ? 'full' : 'noConnectors' } } } })} />
          <span><b>Cho agent dùng connector của tài khoản claude.ai khi Làm việc</b><span className="small muted block">{session === 'project' ? 'Loại phiên đang là "Chỉ cấu hình project": agent chỉ thấy connector của studio. Bật để dùng tất cả.' : 'Đang tắt thì agent vẫn dùng được connector của plugin và cài trên máy. Bật tốn thêm khoảng 1k token mỗi phiên.'}</span></span></label>
        <p className="small muted">Chế độ Thảo luận không dùng connector. Cuộc trò chuyện đang mở cần bấm "Làm mới phiên" ở tab Tiến độ để thấy connector mới.</p>
      </div>
      {err && <div className="issue error" role="alert">{err}</div>}
      {!list && <div className="muted pad">{s.healthChecking ? 'Đang tìm connector, mất vài giây…' : 'Chưa có danh sách. Bấm "Kiểm tra lại".'}</div>}
      {list && GROUPS.map(([title, st]) => { const items = list.filter((x) => st.includes(x.status)); return items.length > 0 && <section key={title} aria-label={title}><h4>{title} <span className="muted">{items.length}</span></h4><div className="conn-list">{items.map(row)}</div></section>; })}
      {list && <div className="setting-box row-btns"><div className="grow"><b>Muốn thêm dịch vụ khác?</b><div className="small muted">Thêm trong phần Connectors của claude.ai rồi quay lại bấm "Kiểm tra lại".</div></div><button onClick={() => window.open(CLAUDE_CONNECTORS, '_blank', 'noreferrer')}>Mở claude.ai<Icon name="external" size={14} /></button></div>}
    </div>
  );
}
