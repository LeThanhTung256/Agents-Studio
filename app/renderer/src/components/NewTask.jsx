import { useState } from 'react';
import { call } from '../api.js';
import { nameOf } from './Common.jsx';

// Giao việc: người nhận, việc, tiêu chí xong. Chạy ngay ở chế độ Làm việc trong cuộc trò chuyện riêng của task.
export default function NewTask({ ctx, initial = {}, onClose }) {
  const { p, project, setSel } = ctx;
  const [f, setF] = useState({ owner: '', title: '', brief: '', acceptance: '', ...initial });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const agents = p.agents.filter((a) => !a.error && (!a.override?.hidden || a.id === f.owner));
  const create = async () => {
    try { const t = await call('task.create', { project, ...f, run: true }); setSel({ type: 'conv', id: t.convId }); onClose(); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Giao việc</h3>
        <select value={f.owner} onChange={set('owner')}>
          <option value="">— Chọn người nhận việc —</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{nameOf(a)}{a.domain ? ' · ' + a.domain : ''}</option>)}
        </select>
        <input placeholder="Việc gì (vd: Làm prototype ghép hình)" value={f.title} onChange={set('title')} />
        <textarea rows={3} placeholder="Yêu cầu cụ thể (không bắt buộc)" value={f.brief} onChange={set('brief')} />
        <input placeholder="Xong khi… (vd: mở index.html là chơi được)" value={f.acceptance} onChange={set('acceptance')} />
        {f.context && <details><summary className="small">Bối cảnh gửi kèm ({f.context.length} ký tự, cắt còn 2000)</summary><pre className="body">{f.context}</pre></details>}
        <div className="muted small">Chạy ở chế độ Làm việc, trong cuộc trò chuyện riêng (tab Việc). Người nhận báo xong kèm HANDOFF thì app tự giao tiếp, tối đa 3 bước, kèm kết quả.</div>
        {err && <div className="issue error">{err}</div>}
        <div className="row-btns"><div className="spacer" /><button onClick={onClose}>Huỷ</button><button className="primary" disabled={!f.owner || !f.title.trim()} onClick={create}>Giao & chạy</button></div>
      </div>
    </div>
  );
}
