// Bảng tìm & thêm nhân sự vào cuộc trò chuyện: ô tìm kiếm, lọc theo nhóm, ↑↓/Enter, thêm nhiều người liên tiếp.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, nameOf, searchAgents } from './Common.jsx';

export default function AddMemberPopover({ agents, members, warnAt, onAdd, onClose }) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [idx, setIdx] = useState(0);
  const [added, setAdded] = useState([]);
  const box = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const close = (e) => { if (box.current && !box.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [onClose]);

  const groups = useMemo(() => [...new Set(agents.map((a) => a.group))], [agents]);
  const list = useMemo(() => {
    const pool = agents.filter((a) => !members.includes(a.id) && !added.includes(a.id) && (showHidden || !a.override?.hidden) && (!group || a.group === group));
    return searchAgents(pool, q);
  }, [agents, members, added, q, group, showHidden]);
  useEffect(() => { setIdx(0); }, [q, group, showHidden]);
  useEffect(() => { box.current?.querySelector('.am-item.on')?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  const add = (a) => { if (!a) return; onAdd(a.id); setAdded((x) => [...x, a.id]); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); add(list[idx]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  const total = members.length;

  // gom theo nhóm khi không gõ tìm kiếm; khi tìm thì xếp theo độ khớp
  let lastGroup = null;
  return (
    <div className="am-pop" ref={box}>
      <input ref={inputRef} className="am-search" placeholder="Tìm theo tên, vai trò, nhóm… (vd: thiết kế, unity, qa)" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
      <div className="am-filters">
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Tất cả nhóm</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <label className="small"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> gồm agent đã ẩn</label>
      </div>
      <div className="am-list">
        {list.length === 0 && <div className="mention-empty">Không tìm thấy nhân sự phù hợp{q ? ` với “${q}”` : ''}.</div>}
        {list.map((a, i) => {
          const head = !q && a.group !== lastGroup ? a.group : null; lastGroup = a.group;
          return (
            <div key={a.id}>
              {head && <div className="mention-head">{head}</div>}
              <div className={'am-item' + (i === idx ? ' on' : '') + (a.override?.hidden ? ' dim' : '')} onMouseEnter={() => setIdx(i)} onClick={() => add(a)}>
                <Avatar agent={a} size={30} />
                <div className="mention-text">
                  <b>{nameOf(a)}</b>
                  <span>@{a.id}{a.domain ? ' · ' + a.domain : ''}{q ? ' · ' + a.group : ''}</span>
                </div>
                {a.model !== 'inherit' && <span className="chip tiny">{a.model}</span>}
                <span className="am-add">＋</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="am-foot">
        {added.length > 0 ? <span className="green">Đã thêm {added.length}: {added.map((x) => '@' + x).join(', ')}</span> : <span className="muted">↑↓ chọn · Enter thêm · Esc đóng</span>}
        {total >= warnAt && <div className="warn">Nhóm có {total} agent: mỗi agent là một phiên riêng, tốn thêm token khởi động.</div>}
        <div className="row-btns"><span className="muted small">{list.length} kết quả</span><div className="spacer" /><button className="small" onClick={onClose}>Xong</button></div>
      </div>
    </div>
  );
}
