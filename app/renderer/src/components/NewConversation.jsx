import { useMemo, useState } from 'react';
import { call } from '../api.js';
import { Avatar, nameOf, searchAgents } from './Common.jsx';

// Token khởi động mỗi phiên, đo bằng spike/03 (producer, sonnet): đầy đủ ~44k (P0), nhẹ ~16k, siêu nhẹ ~6k
const START_TOKENS = { false: 44000, true: 16000, ultra: 6000 };

export default function NewConversation({ ctx, initial = [], initialKind = 'qa', initialGroup = null, dm = false, onClose }) {
  const { p, project, setSel } = ctx;
  const [picked, setPicked] = useState(initial);
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState('discuss');
  const [kind, setKind] = useState(initialKind);
  const [groupId, setGroupId] = useState(initialGroup ?? '');
  const groups = p.convGroups ?? [];
  const meeting = kind === 'meeting' && picked.length > 1;
  const [q, setQ] = useState('');
  const list = useMemo(() => searchAgents(p.agents.filter((a) => !a.override?.hidden || picked.includes(a.id)), q), [p.agents, q, picked]);
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const warnAt = p.settings.budget.warnGroupSize;
  const perAgent = START_TOKENS[mode === 'work' && !meeting ? 'false' : String(p.settings.modes.discuss.lite ?? 'ultra')];
  const create = async () => {
    const conv = await call('conv.create', { project, title, agents: picked, mode: meeting ? 'discuss' : mode, kind, groupId: picked.length > 1 ? groupId || null : null });
    setSel({ type: 'conv', id: conv.id }); onClose();
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{dm ? 'Nhắn riêng' : kind === 'meeting' ? 'Cuộc họp mới' : 'Cuộc trò chuyện mới'}</h3>
        {dm && picked.length !== 1 && <div className="muted small">Chọn 1 người để nhắn riêng (chọn nhiều người sẽ thành cuộc trò chuyện nhóm ở tab Home).</div>}
        {kind === 'meeting' && picked.length < 2 && <div className="muted small">Chọn từ 2 người trở lên; người đầu tiên (hoặc producer) chủ trì.</div>}
        <input placeholder="Tên (vd: Họp thiết kế vòng lặp chính)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="seg">
          <button className={mode === 'discuss' ? 'on' : ''} onClick={() => setMode('discuss')}>Thảo luận (chỉ đọc, rẻ)</button>
          <button className={mode === 'work' ? 'on' : ''} disabled={meeting} onClick={() => setMode('work')}>Làm việc (đủ công cụ)</button>
        </div>
        {picked.length > 1 && groups.length > 0 && (
          <label className="row-btns small">Xếp vào nhóm
            <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Chưa xếp nhóm</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.icon} {g.name}</option>)}
            </select>
          </label>
        )}
        {picked.length > 1 && (
          <div className="seg">
            <button className={!meeting ? 'on' : ''} onClick={() => setKind('qa')} title="Agent chỉ đề xuất người cần hỏi, bạn bấm mới gọi">Hỏi đáp (bạn điều phối)</button>
            <button className={meeting ? 'on' : ''} onClick={() => setKind('meeting')} title="Chủ trì tự gọi tối đa 3 người, rồi chốt biên bản: quyết định, việc, câu hỏi mở">Họp (chủ trì điều phối, chốt biên bản)</button>
          </div>
        )}
        <input placeholder="Tìm theo tên, vai trò, nhóm… (vd: thiết kế, unity, qa)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="pick-list">
          {list.map((a) => (
            <label key={a.id} className={'pick' + (picked.includes(a.id) ? ' on' : '')}>
              <input type="checkbox" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} />
              <Avatar agent={a} size={22} /> <b>{nameOf(a)}</b> <span className="muted small">{a.domain ? a.domain + ' · ' : ''}{a.group}</span>
            </label>
          ))}
        </div>
        {picked.length >= warnAt && (
          <div className="issue warn">
            Thêm người vào nhóm chưa tốn gì: phiên của mỗi agent chỉ khởi động khi agent đó lên tiếng lần đầu, tốn ~{Math.round(perAgent / 1000)}k token (sau đó dùng cache 1 giờ). Nếu cả {picked.length} agent cùng nói (vd @all) thì ~{Math.round((picked.length * perAgent) / 1000)}k token.{mode === 'discuss' && p.settings.modes.discuss.lite !== 'ultra' ? ' Chọn phiên "Siêu nhẹ" trong Cài đặt để giảm ~60%.' : ''}
          </div>
        )}
        <div className="row-btns">
          <span className="muted small">{picked.length > 1 ? `Nhóm · chủ trì mặc định: ${picked.includes('producer') ? 'producer' : picked[0]}` : picked.length === 1 ? 'Trò chuyện 1-1' : 'Không chọn agent nào = chat thuần với Claude (không vai trò)'}</span>
          <div className="spacer" />
          <button onClick={onClose}>Huỷ</button>
          <button className="primary" onClick={create}>{picked.length ? 'Tạo' : '💬 Chat với Claude'}</button>
        </div>
      </div>
    </div>
  );
}
