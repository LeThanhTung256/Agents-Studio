import { useEffect, useRef, useState } from 'react';
import { ago, Avatar, MOD, nameOf, TASK_VI } from './Common.jsx';
import { convIcon } from './Workspace.jsx';
import Icon from './Icon.jsx';

// Cột trái khi thu gọn: mỗi cuộc một biểu tượng; trỏ chuột hoặc focus thì hiện khung thông tin
export default function Rail({ ctx, sel, onOpen }) {
  const { p, s, agentMap, setSel } = ctx;
  const [tip, setTip] = useState(null); // cuộc đang trỏ vào hoặc focus; vị trí tính lại mỗi lần vẽ
  const list = useRef(null);
  useEffect(() => { list.current.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [sel?.id]);
  const waiting = (id) => p.approvals.filter((a) => a.convId === id).length;
  // việc: chỉ những việc đang chạy, chờ bạn xem hoặc đang mở
  const open = (c) => { const t = c.taskId && p.tasks?.find((x) => x.id === c.taskId); return !c.taskId || s.running[c.id] || t?.status === 'review' || waiting(c.id) > 0 || sel?.id === c.id; };
  const show = (id) => (e) => setTip({ id, el: e.currentTarget });
  const c = tip && p.conversations.find((x) => x.id === tip.id);
  const last = c && s.messages[c.id]?.findLast((m) => m.text && m.role !== 'system');
  const task = c?.taskId && p.tasks?.find((t) => t.id === c.taskId);
  return (
    <aside className="sidebar rail" aria-label="Cuộc trò chuyện (thu gọn)" onMouseLeave={() => setTip(null)} onKeyDown={(e) => { if (e.key === 'Escape') setTip(null); }}>
      <button className="ghost icon-btn" title={`Mở cột trái (${MOD}B)`} aria-label="Mở cột trái" onClick={onOpen} onMouseEnter={() => setTip(null)}><Icon name="panel" className="left" /></button>
      <div className="rail-list" ref={list} onScroll={() => setTip((t) => t && { ...t })}>
        {p.conversations.filter(open).map((x) => {
          const n = waiting(x.id), on = sel?.type === 'conv' && sel.id === x.id;
          return (
            <button key={x.id} className={'rail-item' + (on ? ' on' : '')} aria-current={on ? 'true' : undefined} aria-label={x.title + (s.running[x.id] ? ', đang chạy' : '') + (n ? `, ${n} yêu cầu chờ duyệt` : '')} aria-describedby={tip?.id === x.id ? 'rail-tip' : undefined}
              onClick={() => setSel({ type: 'conv', id: x.id })} onMouseEnter={show(x.id)} onFocus={show(x.id)} onBlur={() => setTip(null)}>
              {x.agents.length > 1 && !x.taskId && x.kind !== 'meeting' ? <span className="rail-duo">{x.agents.slice(0, 2).map((a) => <Avatar key={a} agent={agentMap[a]} id={a} size={22} />)}</span> : convIcon(x, agentMap, x.type === 'direct' && !x.taskId ? 32 : 20)}
              {n > 0 ? <span className="badge">{n}</span> : s.running[x.id] && <span className="dot live" />}
            </button>
          );
        })}
      </div>
      {c && (
        <div className="rail-tip" id="rail-tip" role="tooltip" ref={(el) => { if (el) el.style.top = Math.max(8, Math.min(tip.el.getBoundingClientRect().top, innerHeight - el.offsetHeight - 8)) + 'px'; }}>
          <div>
            <b>{c.title}</b>
            <span className="muted">{task ? `Việc · ${TASK_VI[task.status]}` : c.kind === 'meeting' ? 'Cuộc họp' : c.type === 'group' ? 'Nhóm' : 'Trò chuyện riêng'} · {c.mode === 'discuss' ? 'Thảo luận' : 'Làm việc'}</span>
            <span>{c.agents.slice(0, 5).map((a) => nameOf(agentMap[a]) ?? a).join(', ')}{c.agents.length > 5 && ` và ${c.agents.length - 5} người nữa`}</span>
            <span>{s.running[c.id] ? <><span className="dot live" /> Đang chạy</> : <span className="muted">Đang rảnh</span>}{waiting(c.id) > 0 && <span className="warn"> · {waiting(c.id)} chờ duyệt</span>}<span className="muted"> · {ago(c.updatedAt)}</span></span>
            {last && <span className="rail-last muted">{last.role === 'user' ? 'Bạn' : nameOf(agentMap[last.agentId]) ?? last.agentId}: {last.text.slice(0, 240).replace(/[*#`>]+/g, '')}</span>}
          </div>
        </div>
      )}
    </aside>
  );
}
