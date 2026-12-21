import { useEffect, useRef, useState } from 'react';
import { call, on, studio as shell } from '../api.js';
import ProjectView from './ProjectView.jsx';
import TrustBox from './TrustBox.jsx';
import { ask, Modal, ModalHead, MOD, tell } from './Common.jsx';
import Icon from './Icon.jsx';
import logo from '../assets/logo.png';

const showTab = (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // nhiều project thì hàng tab cuộn ngang: tab đang mở luôn thấy được
const lastKey = (studio) => 'studio.last:' + studio;

// Cửa sổ một studio: thanh project phía trên, mỗi project một ProjectView.
// Project đã mở được giữ nguyên ở nền (chỉ ẩn đi): chuyển qua lại tức thì, agent đang trả lời không bị mất chữ.
export default function StudioView({ studio }) {
  const [list, setList] = useState(null);
  const [active, setActive] = useState(null);
  const [visited, setVisited] = useState([]);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [config, setConfig] = useState(null); // project đang xem cài đặt .claude riêng
  const [err, setErr] = useState(null);
  const [name, setName] = useState(studio.split(/[\\/]/).pop()); // tên hiển thị của studio, đổi được ở trang home
  const [slot, setSlot] = useState(null); // chỗ trên thanh đầu cho nút của project đang mở
  const menuRef = useRef(null);

  const go = (key) => { setActive(key); setVisited((v) => (v.includes(key) ? v : [...v, key])); try { localStorage.setItem(lastKey(studio), key); } catch { /* bỏ qua */ } };
  useEffect(() => {
    const offs = [
      on('studio.projects', (d) => { if (d.studio === studio) setList(d.projects); }),
      on('studio.deleted', (d) => { if (d.studio === studio) window.close(); }),
    ];
    const named = (l) => { const r = l.find((x) => x.path === studio); if (r) setName(r.displayName || r.name); };
    offs.push(on('recent.updated', named)); call('app.recent').then(named).catch(() => {});
    call('studio.projects', { studio }).then((l) => {
      setList(l);
      let last = null; try { last = localStorage.getItem(lastKey(studio)); } catch { /* bỏ qua */ }
      go((l.find((x) => x.key === last && !x.missing) ?? l.find((x) => !x.missing) ?? l[0]).key);
    }).catch((e) => setErr(e.message));
    return () => offs.forEach((f) => f());
  }, [studio]);

  // project vừa bị xoá: bỏ khỏi nền, đang đứng ở đó thì chuyển sang project khác
  useEffect(() => {
    if (!list || !active) return;
    setVisited((v) => v.filter((k) => list.some((x) => x.key === k)));
    if (!list.some((x) => x.key === active)) go(list[0].key);
  }, [list, active]);

  // ⌘1–9 (Windows: Ctrl) chuyển project
  useEffect(() => {
    const k = (e) => { const i = '123456789'.indexOf(e.key); if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && i >= 0 && list?.[i] && !document.querySelector('dialog[open]')) /* hộp thoại của project bị ẩn vẫn khoá cả trang */ { e.preventDefault(); go(list[i].key); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [list]);
  useEffect(() => {
    if (!menu) return;
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && !menuRef.current?.contains(e.target))) setMenu(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  const link = async (create) => {
    setMenu(false); setErr(null);
    try {
      const path = await (create ? shell.newFolder() : shell.pickFolder()); if (!path) return;
      const x = await call('studio.linkProject', { studio, path, create });
      go(x.key);
      if (x.hasOwn) setConfig(x.key);
    } catch (e) { setErr(e.message); }
  };
  const rename = (x, name) => { setEditing(null); if (name !== x.name) call('studio.renameProject', { key: x.key, name }).catch((e) => setErr(e.message)); };

  if (!list) return <div className="center">{err ? <div className="issue error">{err}</div> : <span className="muted">Đang mở studio…</span>}</div>;
  return (
    <div className="studio">
      <header className="topbar">
        <button className="ghost icon-btn home-btn" onClick={() => shell.openLauncher()} title="Trang home: mở studio khác" aria-label="Trang home"><img src={logo} alt="" /></button>
      <nav className="projects" aria-label="Project của studio">
        <div className="project-tabs">
        {list.map((x, i) => (
          <div key={x.key} ref={x.key === active ? showTab : undefined} className={'project-tab' + (x.key === active ? ' on' : '') + (x.missing ? ' missing' : '')}>
            {editing === x.key
              ? <input className="title-input" autoFocus defaultValue={x.name} maxLength={60} aria-label={`Tên hiển thị của project ${x.name}`} onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => { if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return; if (e.key === 'Escape') e.target.value = x.name; e.target.blur(); }}
                  onBlur={(e) => rename(x, e.target.value)} />
              : <button className="project-open" aria-current={x.key === active ? 'page' : undefined} onClick={() => go(x.key)} onDoubleClick={() => !x.main && setEditing(x.key)}
                  title={`${x.path}${x.missing ? '\nKhông tìm thấy folder' : ''}${i < 9 ? `\n${MOD}${i + 1} để chuyển nhanh` : ''}${x.main ? '' : '\nBấm đúp để đổi tên hiển thị'}`}>
                  {x.missing && <Icon name="alert" size={14} />}{x.main && !x.missing && <Icon name="home" size={14} />}<span className="ellipsis">{x.main ? name : x.name}</span>
                  {x.running > 0 && <span className="dot live" title={`${x.running} cuộc đang chạy`} />}
                  {x.approvals > 0 && <span className="badge" title="Chờ bạn duyệt">{x.approvals}</span>}
                </button>}
            {x.key === active && !x.main && !x.missing && <button className={'ghost small' + (x.ownConfig ? ' own-on' : '')} aria-label={`.claude riêng của project ${x.name}`} title={x.ownConfig ? 'Đang dùng thêm .claude của project' : 'Dùng thêm .claude của project…'} onClick={() => setConfig(x.key)}><Icon name="settings" size={14} /></button>}
            {x.key === active && <button className="ghost small" aria-label={`Xoá project ${x.name} khỏi studio`} title="Xoá project khỏi studio" onClick={() => setRemoving(x.key)}><Icon name="x" size={14} /></button>}
          </div>
        ))}
        </div>
        <div className="project-add" ref={menuRef}>
          <button className="ghost" aria-haspopup="true" aria-expanded={menu} onClick={() => setMenu(!menu)} title="Thêm project" aria-label="Thêm project"><Icon name="plus" size={14} /><span>Project</span></button>
          {menu && <div className="project-menu">
            <button onClick={() => link(false)}><Icon name="link" />Link folder có sẵn…</button>
            <button onClick={() => link(true)}><Icon name="folder" />Tạo project mới…</button>
          </div>}
        </div>
        {err && <span className="issue error" role="alert">{err} <button className="ghost small" aria-label="Đóng thông báo" onClick={() => setErr(null)}><Icon name="x" size={12} /></button></span>}
      </nav>
        <div className="top-tools" ref={setSlot} />
      </header>
      <div className="studio-body">
        {visited.map((k) => <div key={k} className={'project-pane' + (k === active ? '' : ' off')}><ProjectView projectPath={k} active={k === active} slot={slot} onShow={() => go(k)} projectName={list.find((x) => x.key === k)?.name} /></div>)}
      </div>
      {config && <OwnConfig projectKey={config} onClose={() => setConfig(null)} />}
      {removing && <DeleteProject projectKey={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}

// Công tắc "Dùng thêm .claude của project": liệt kê những gì sẽ dùng, nhất là lệnh hook sẽ chạy trên máy
function OwnConfig({ projectKey, onClose }) {
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { call('studio.ownConfig', { key: projectKey }).then(setC).catch((e) => setErr(e.message)); }, [projectKey]);
  const set = async (on) => { setBusy(true); setErr(null); try { await call('studio.setOwnConfig', { key: projectKey, on }); onClose(); } catch (e) { setErr(e.message); setBusy(false); } };
  const f = c?.found;
  const row = (label, list) => list.length > 0 && <div><b>{list.length} {label}:</b> {list.join(', ')}</div>;
  return (
    <Modal title=".claude riêng của project" busy={busy} onClose={onClose}>
        <ModalHead title={`Dùng thêm .claude của project${c ? ` "${c.name}"` : ''}?`} onClose={onClose} />
        {c && !f && <div className="muted">Project này chưa có agent, skill, hook hay quy tắc quyền riêng trong .claude.</div>}
        {f && <>
          <div className="muted small">Cộng thêm vào đội của studio, chỉ ở project này.{c.on ? ' Đang bật.' : ''}</div>
          {row('agent', f.agents)}{row('skill', f.skills)}{row('quy tắc cho phép sẵn (không hỏi duyệt)', f.allow)}
          {c.clash.length > 0 && <div className="muted small">Trùng tên, dùng bản của studio: {c.clash.join(', ')}</div>}
          {f.allow.length > 0 && <TrustBox project={projectKey} which="project" />}
          {f.hooks.length > 0 && <div className="issue warn"><b>{f.hooks.length} hook sẽ tự chạy trên máy bạn, không qua Hộp duyệt:</b>
            {f.hooks.map((h, i) => <pre key={i} className="body">{h.event}: {h.command}</pre>)}</div>}
        </>}
        {c && <div className="muted small">Chỉ bật với code bạn tin tưởng: hook, agent được thêm vào .claude sau này cũng sẽ được dùng. Đổi cài đặt sẽ mở lại phiên của agent (tốn token khởi động); chat và bộ nhớ giữ nguyên. MCP (.mcp.json) và biến env của project không được nạp.</div>}
        {err && <div className="issue error">{err}</div>}
        <div className="row-btns"><div className="spacer" /><button autoFocus disabled={busy} onClick={onClose}>{c?.on ? 'Đóng' : 'Chỉ dùng của studio'}</button>
          {c && (c.on ? <button className="danger" disabled={busy} onClick={() => set(false)}>Tắt</button> : <button className="primary" disabled={busy || !f} onClick={() => set(true)}>Bật</button>)}</div>
    </Modal>
  );
}

// Xoá project: luôn xoá hết dữ liệu trong app; folder code chỉ vào Thùng rác khi bạn chọn, và hỏi lại lần nữa
function DeleteProject({ projectKey, onClose }) {
  const [x, setX] = useState(null);
  const [trash, setTrash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { call('studio.projectInfo', { key: projectKey }).then(setX).catch((e) => setErr(e.message)); }, [projectKey]);
  const remove = async () => {
    if (trash && !await ask(`Chuyển cả folder code vào Thùng rác?\n\n${x.path}`, 'Xoá dữ liệu và folder')) return;
    setBusy(true); setErr(null);
    try { await call('studio.deleteProject', { key: projectKey }); } catch (e) { setErr(e.message); setBusy(false); return; }
    if (trash) { try { await shell.trashItem(x.path); } catch (e) { tell(`Đã xoá dữ liệu của project, nhưng không chuyển được folder vào Thùng rác\n${x.path}\n${e.message}`); } }
    onClose();
  };
  return (
    <Modal className="narrow" title="Xoá project" busy={busy} onClose={onClose}>
        <ModalHead title={`Xoá project${x ? ` "${x.name}"` : ''}?`} onClose={onClose} />
        {x && <>
          <div>Xoá vĩnh viễn khỏi app: {x.conversations} cuộc trò chuyện, việc, nhật ký{x.main ? '' : ' và bộ nhớ của agent về project này'}. Không khôi phục được.</div>
          {x.running > 0 && <div className="issue warn">{x.running} cuộc đang chạy sẽ bị dừng.</div>}
          <div className="muted small">Agent, skill và các project khác của studio không bị ảnh hưởng.{x.main ? ' Bộ nhớ do chính Claude Code lưu cho folder studio (nếu có) cũng được giữ.' : ''} Thay đổi trong bản sao riêng chưa gộp sẽ mất.</div>
          {shell.trashItem && !x.main && (x.trashBlock
            ? <div className="muted small">Folder code được giữ nguyên. {x.trashBlock}</div>
            : <label><input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} /><span>Chuyển cả folder code vào Thùng rác<span className="mono muted block">{x.path}</span></span></label>)}
        </>}
        {err && <div className="issue error">{err}</div>}
        <div className="row-btns"><div className="spacer" /><button autoFocus disabled={busy} onClick={onClose}>Huỷ</button><button className="danger" disabled={!x || busy} onClick={remove}>{busy ? 'Đang xoá…' : trash ? 'Xoá dữ liệu và folder' : 'Xoá dữ liệu'}</button></div>
    </Modal>
  );
}
