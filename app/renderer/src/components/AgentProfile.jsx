import { useState } from 'react';
import { call, studio } from '../api.js';
import Icon, { Chevron } from './Icon.jsx';
import { ask, askText, Avatar, deptNames, deptOf, isMac, ModelEffortPicker, nameOf, tell, TRASH } from './Common.jsx';

const EMOJIS = ['🎬', '🧠', '🎨', '🎵', '🛠️', '🧪', '📈', '🗺️', '✍️', '🛡️', '🚀', '🎮', '🤖', '📦', '🧩', '🔊'];

export default function AgentProfile({ ctx, agent: a }) {
  const { project, p, setModal } = ctx;
  const [busy, setBusy] = useState(false);
  const [showBody, setShowBody] = useState(false);
  const upd = (patch) => call('agent.update', { project, agentId: a.id, patch });
  const pickImage = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => { // thu nhỏ còn 128px để lưu gọn
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const g = c.getContext('2d'); const sz = Math.min(img.width, img.height);
        g.drawImage(img, (img.width - sz) / 2, (img.height - sz) / 2, sz, sz, 0, 0, 128, 128);
        upd({ avatar: c.toDataURL('image/png') }); URL.revokeObjectURL(url);
      };
      img.src = url;
    };
    inp.click();
  };
  const summarize = async () => { setBusy(true); try { await call('agent.summarize', { project, agentId: a.id }); } catch (e) { tell('Không viết được giới thiệu\n' + e.message); } setBusy(false); };
  const remove = async () => {
    const inConvs = p.conversations.filter((c) => c.agents.includes(a.id)).map((c) => '• ' + c.title);
    const where = studio.isElectron ? `${TRASH} (khôi phục được từ ${isMac ? 'Finder' : 'đó'})` : 'thư mục .claude/.agents-trash/ của studio';
    const msg = [
      `Xoá agent @${a.id}?`,
      '',
      `File ${a.file} sẽ được chuyển vào ${where}.`,
      a.scope === 'user' ? '⚠️ Đây là agent DÙNG CHUNG (~/.claude/agents): xoá sẽ ảnh hưởng MỌI studio.' : 'Claude Code (CLI) cũng sẽ không còn thấy agent này.',
      inConvs.length ? `\nAgent sẽ bị gỡ khỏi ${inConvs.length} cuộc trò chuyện:\n${inConvs.join('\n')}` : '',
    ].join('\n');
    if (!await ask(msg, 'Xoá agent')) return;
    try {
      let alreadyRemoved = false;
      if (studio.trashItem) { await studio.trashItem(a.file); alreadyRemoved = true; }
      await call('agent.delete', { project, agentId: a.id, alreadyRemoved });
      ctx.setSel(null);
    } catch (e) { tell('Không xoá được agent\n' + e.message); }
  };
  const fileModel = a.model === 'inherit' ? `inherit (theo studio: Thảo luận ${p.settings.modes.discuss.model ?? 'mặc định'}, Làm việc ${p.settings.modes.work.model ?? 'mặc định'})` : a.model;

  return (
    <div className="profile">
      <div className="profile-head">
        <Avatar agent={a} size={88} />
        <div className="grow">
          <input className="title-input big" defaultValue={nameOf(a)} key={a.id + (a.override?.displayName ?? '')} onBlur={(e) => upd({ displayName: e.target.value === a.id ? null : e.target.value })} />
          <div className="muted">@{a.id} · {a.group}{a.domain ? ' · ' + a.domain : ''} · {a.scope === 'user' ? 'agent dùng chung' : a.scope === 'own' ? 'agent riêng của project' : 'agent của studio'}</div>
          <details className="avatar-edit"><summary className="small">Đổi ảnh đại diện</summary>
          <div className="avatar-tools">
            {EMOJIS.map((e) => <button key={e} className="ghost emoji" onClick={() => upd({ avatar: e })}>{e}</button>)}
            <button className="ghost" onClick={pickImage}>Tải ảnh…</button>
            {a.override?.avatar && <button className="ghost" onClick={() => upd({ avatar: null })}>Bỏ avatar</button>}
          </div></details>
        </div>
        <div className="col">
          <button className="primary" onClick={() => setModal({ type: 'newConv', agents: [a.id] })}><Icon name="chat" />Nhắn riêng</button>
          <button onClick={() => setModal({ type: 'newTask', initial: { owner: a.id } })}><Icon name="task" />Giao việc</button>
          <label className="small">Phòng ban{' '}
            <select value={deptOf(a)} onChange={async (e) => { const v = e.target.value === '+' ? await askText('Tên phòng ban mới', '', 'Tạo') : e.target.value; if (v) call('dept.assign', { project, agents: [a.id], dept: v }).catch((er) => tell('Không chuyển được phòng\n' + er.message)); }}>
              {deptNames(p).map((n) => <option key={n} value={n}>{n}</option>)}<option value="+">＋ Phòng mới…</option>
            </select>
          </label>
          <label className="small"><input type="checkbox" checked={!!a.override?.hidden} onChange={(e) => upd({ hidden: e.target.checked || null })} /> Ẩn khỏi danh bạ</label>
          <button className="ghost danger small" onClick={remove}><Icon name="trash" size={14} />Xoá agent</button>
        </div>
      </div>

      <div className="cards">
        <div className="card wide">
          <h4>Giới thiệu</h4>
          {a.profile ? <div className="pre">{a.profile.text}</div> : <div className="pre">{a.description}</div>}
          {a.whenToUse && <p className="muted small">Nên dùng khi: {a.whenToUse}</p>}
          <button className="small" disabled={busy} onClick={summarize}>{busy ? 'Đang tóm tắt…' : a.profile ? 'Tóm tắt lại' : 'Để Claude viết giới thiệu (Haiku, rất ít token)'}</button>
        </div>
        <div className="card">
          <h4>Model & effort</h4>
          <div className="kv"><span>Trong file agent</span><b>{fileModel}</b></div>
          <div className="kv"><span>Ghi đè trong app</span><ModelEffortPicker models={p.models} value={{ model: a.override?.model, effort: a.override?.effort }} onChange={(v) => upd(v)} /></div>
          <p className="muted small">Áp dụng cho mọi cuộc trò chuyện, trừ khi cuộc trò chuyện hoặc lượt gửi chọn khác.</p>
        </div>
        <div className="card">
          <h4>Năng lực</h4>
          <div className="kv"><span>Công cụ</span><span className="chips">{a.tools.length ? a.tools.map((t) => <span key={t} className="chip">{t}</span>) : <span className="muted">tất cả (kế thừa)</span>}</span></div>
          {a.disallowedTools.length > 0 && <div className="kv"><span>Bị cấm</span><span className="chips">{a.disallowedTools.map((t) => <span key={t} className="chip red">{t}</span>)}</span></div>}
          {a.skills.length > 0 && <div className="kv"><span>Skill</span><span className="chips">{a.skills.map((t) => <span key={t} className="chip">{t}</span>)}</span></div>}
          <div className="kv"><span>Số lượt tối đa</span><b>{a.maxTurns ?? '—'}</b></div>
          <div className="kv"><span>Bộ nhớ</span><b>{a.memory ?? '—'}</b></div>
          <div className="kv"><span>Cách ly</span><b>{a.isolation ?? '—'}</b></div>
        </div>
        <div className="card wide">
          <h4 className="clickable" onClick={() => setShowBody(!showBody)}><Chevron open={showBody} /> Prompt gốc (đọc từ file)</h4>
          <div className="muted small">{a.file}</div>
          {showBody && <pre className="body">{a.bodyPreview}{a.bodyPreview.length >= 1200 ? '\n…' : ''}</pre>}
        </div>
      </div>
    </div>
  );
}
