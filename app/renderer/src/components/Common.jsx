import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { resetFull, resetShort, timeLeft } from '../usageTime.js';

// Tên phím, thư mục, thùng rác theo hệ điều hành
export const isMac = /mac/i.test(navigator.platform);
const isWin = /win/i.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl+';
export const FILES_APP = isMac ? 'Finder' : isWin ? 'File Explorer' : 'thư mục';
export const TRASH = isMac ? 'Thùng rác của macOS' : isWin ? 'Thùng rác của Windows' : 'Thùng rác';

const PALETTE = ['#e07a5f', '#3d8bfd', '#81b29a', '#f2cc8f', '#b388eb', '#4ecdc4', '#ff8fab', '#90be6d', '#f9844a', '#577590'];
export const colorFor = (id = '') => PALETTE[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];
export const nameOf = (a) => a?.override?.displayName || a?.id;

export function Avatar({ agent, id, size = 32 }) {
  const aid = agent?.id ?? id ?? '?';
  const av = agent?.override?.avatar;
  const style = { width: size, height: size, fontSize: size * 0.45, background: agent?.virtual ? '#d97757' : colorFor(aid), color: agent?.virtual ? '#fff' : undefined };
  if (av && av.startsWith('data:')) return <img className="avatar" style={style} src={av} alt={aid} />;
  const text = av || aid.split('-').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return <div className="avatar" style={style} title={aid}>{text}</div>;
}

const FALLBACK_MODELS = [
  { value: 'default', name: 'Mặc định', supportsEffort: true, effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'opus', name: 'Opus', supportsEffort: true, effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'sonnet', name: 'Sonnet', supportsEffort: true, effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'haiku', name: 'Haiku', supportsEffort: true, effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
];
const EFFORT_VI = { low: 'thấp', medium: 'vừa', high: 'cao', xhigh: 'rất cao', max: 'tối đa' };
export const SOURCE_VI = { default: 'mặc định Claude Code', project: 'studio', 'agent-file': 'file agent', agent: 'agent (app)', conversation: 'cuộc trò chuyện', 'conversation-agent': 'cuộc trò chuyện · agent', turn: 'lượt này' };

// Bộ chọn model + effort. value = { model, effort }; '' = kế thừa cấp trên.
export function ModelEffortPicker({ models, value = {}, onChange, inheritLabel = 'kế thừa', compact }) {
  const list = models?.length ? models : FALLBACK_MODELS;
  const sel = list.find((m) => m.value === value.model);
  const levels = sel ? (sel.supportsEffort ? sel.effortLevels : []) : ['low', 'medium', 'high', 'xhigh', 'max'];
  return (
    <span className={'picker' + (compact ? ' compact' : '')}>
      <select value={value.model ?? ''} onChange={(e) => onChange({ ...value, model: e.target.value || null })} title="Model">
        <option value="">{compact ? 'Model: ' : ''}{inheritLabel}</option>
        {list.map((m) => <option key={m.value} value={m.value}>{m.name}</option>)}
      </select>
      <select value={value.effort ?? ''} onChange={(e) => onChange({ ...value, effort: e.target.value || null })} disabled={sel && !sel.supportsEffort} title="Effort">
        <option value="">{compact ? 'Effort: ' : ''}{inheritLabel}</option>
        {levels.map((l) => <option key={l} value={l}>{l} ({EFFORT_VI[l]})</option>)}
      </select>
    </span>
  );
}

// Hàng bấm được: chuột, Enter, Space như nhau (bỏ qua phím bấm trong nút con)
export const act = (fn) => ({ role: 'button', tabIndex: 0, onClick: fn, onKeyDown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(e); } } });
export const ago = (ts) => { const m = (Date.now() - (ts ?? 0)) / 6e4; return m < 1 ? 'vừa xong' : m < 60 ? `${Math.floor(m)} phút trước` : m < 1440 ? `${Math.floor(m / 60)} giờ trước` : m < 2880 ? 'hôm qua' : `${Math.floor(m / 1440)} ngày trước`; };
export const fmtTok = (n) => (n == null ? '—' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
export const TASK_VI = { running: 'Đang làm', queued: 'Chờ lượt', review: 'Cần bạn xem', todo: 'Chưa chạy', done: 'Xong' }; // thứ tự = thứ tự nhóm trong tab Việc
export const STATUS_VI = { idle: 'Rảnh', thinking: 'Đang nghĩ', working: 'Đang làm', waiting: 'Chờ duyệt', error: 'Lỗi', closed: 'Đã đóng' };

// Hộp thoại dùng <dialog> của trình duyệt: có sẵn giữ focus, Esc để đóng, chặn thao tác phía sau. busy: đang xử lý, chưa cho đóng
export function Modal({ title, className = '', busy, onClose, children }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false); // nội dung dựng sau khi hộp thoại đã mở, để autoFocus bên trong có tác dụng
  useLayoutEffect(() => { const el = ref.current; el.showModal(); setOpen(true); return () => el.close(); }, []); // close(): trả focus về nút vừa bấm
  return (
    <dialog ref={ref} className={'modal ' + className} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); if (!busy) onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current && !busy) { const r = ref.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose(); } }}>
      {open && children}
    </dialog>
  );
}
export const ModalHead = ({ title, onClose }) => <div className="modal-head"><h3>{title}</h3><button className="ghost icon-btn" aria-label="Đóng" onClick={onClose}><Icon name="x" /></button></div>;

// Thay alert / confirm / prompt của hệ thống bằng hộp thoại theo theme. Dòng đầu là tiêu đề, phần sau là nội dung.
// ask: true/false; askText: chữ đã gõ hoặc null; tell: chỉ báo. Focus mặc định luôn ở nút an toàn.
let push = () => {};
const open = (x) => new Promise((done) => push({ ...x, done }));
export const ask = (text, ok, danger = true) => open({ text, ok, danger });
export const tell = (text) => open({ text, only: true });
export const askText = (text, value = '', ok = 'Lưu') => open({ text, value, ok });
export function Dialogs() {
  const [list, setList] = useState([]);
  useLayoutEffect(() => { push = (x) => setList((l) => [...l, { ...x, id: Math.random() }]); }, []);
  return list.map((x) => <Dialog key={x.id} {...x} onDone={(v) => { setList((l) => l.filter((y) => y !== x)); x.done(v); }} />);
}
function Dialog({ text, value, ok, danger, only, onDone }) {
  const [v, setV] = useState(value ?? '');
  const [title, ...rest] = text.split('\n'); const typing = value !== undefined, no = typing ? null : false;
  return (
    <Modal className="narrow ask" title={title} onClose={() => onDone(no)}>
      <h3>{title}</h3>
      {rest.join('\n').trim() && <div className="ask-body">{rest.join('\n').trim()}</div>}
      {typing && <input autoFocus aria-label={title} value={v} maxLength={60} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && v.trim()) onDone(v.trim()); }} />}
      <div className="row-btns"><div className="spacer" />{!only && <button autoFocus={!typing} onClick={() => onDone(no)}>Huỷ</button>}
        <button className={danger ? 'danger' : 'primary'} autoFocus={only} disabled={typing && !v.trim()} onClick={() => onDone(typing ? v.trim() : true)}>{only ? 'Đã hiểu' : ok}</button></div>
    </Modal>
  );
}
export const Empty = ({ icon, title, children }) => <div className="empty"><span className="empty-icon"><Icon name={icon} size={20} /></span>{title && <b>{title}</b>}<div className="muted small">{children}</div></div>;

const RING_R = 11, RING_C = 2 * Math.PI * RING_R;
// Hạn mức gói: vòng tròn tiến độ + giờ làm mới luôn hiện; rê chuột/focus ra khung chi tiết. Tự cập nhật mỗi phút
export function UsageBar({ plan }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 6e4); return () => clearInterval(t); }, []);
  const items = [['5 giờ', plan?.fiveHour], ['7 ngày', plan?.sevenDay]].filter(([, w]) => w?.pct != null);
  if (!items.length) return null;
  return (
    <div className="usage">
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}><defs><linearGradient id="usage-rainbow" gradientUnits="userSpaceOnUse" x1="4" y1="26" x2="26" y2="4">
        {['#e40303', '#ff8c00', '#ffed00', '#12a144', '#3f6dff', '#a63fd0'].map((c, i) => <stop key={c} offset={i / 5} stopColor={c} />)}
      </linearGradient></defs></svg>
      {items.map(([label, w]) => {
        const pct = Math.max(0, Math.min(100, w.pct));
        const cls = pct >= 95 ? 'u-danger' : pct >= 80 ? 'u-warn' : '';
        const short = resetShort(w.resetsAt, now), left = timeLeft(w.resetsAt, now), full = resetFull(w.resetsAt);
        const sub = short ? <><i className="when">làm mới </i>{short}</> : w.resetsAt ? 'đang làm mới' : null;
        return (
          <div key={label} className={'usage-item ' + cls} tabIndex={0} aria-label={`Hạn mức ${label}: ${pct}%${left ? ', ' + left + ' nữa làm mới' : ''}`}>
            <svg className="usage-ring" width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
              <circle className="usage-track" cx="15" cy="15" r={RING_R} />
              <circle className="usage-arc" cx="15" cy="15" r={RING_R} strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - pct / 100)} transform="rotate(-90 15 15)" />
              <text x="15" y="15" textAnchor="middle" dominantBaseline="central">{Math.round(pct)}</text>
            </svg>
            <span className="usage-text"><b>{label}</b>{sub && <span className="muted">{sub}</span>}</span>
            <div className="usage-tip" role="tooltip">
              <b>{label}: đã dùng {pct}%</b>
              <span>{left ? `${left} nữa làm mới` : w.resetsAt ? 'Đã đến lúc làm mới, đang chờ số liệu mới' : 'Chưa rõ giờ làm mới'}</span>
              {full && <span className="muted">Làm mới lúc {full}</span>}
              {plan.subscription && <span className="muted">Gói {plan.subscription}</span>}
              {plan.updatedAt && <span className="muted">Cập nhật {new Date(plan.updatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Thành viên ảo: Claude thuần (không vai trò agent) — dùng cho chat không gọi agent nào
export const CLAUDE_AGENT = { id: 'claude', virtual: true, group: 'Trợ lý', groupOrder: -1, domain: 'Trợ lý chung, không vai trò', description: 'Claude Code thuần trong studio, không theo prompt của agent nào.', model: 'inherit', tools: [], disallowedTools: [], skills: [], override: { displayName: 'Claude', avatar: '✳' } };
export const withClaude = (agents = []) => (agents.some((a) => a.id === 'claude') ? agents : [CLAUDE_AGENT, ...agents]);
// Bot quản lý: sắp xếp phòng ban, nhóm, tạo cuộc trò chuyện/phòng họp (server/manager.mjs). Không vào danh sách chọn thành viên.
export const MANAGER_ID = 'manager-bot';
export const MANAGER_AGENT = { id: MANAGER_ID, virtual: true, group: 'Trợ lý', domain: 'Bot quản lý: phòng ban, nhóm, cuộc trò chuyện, phòng họp', description: '', model: 'inherit', tools: [], disallowedTools: [], skills: [], override: { displayName: 'Bot quản lý', avatar: '🤖' } };
export function useAgentMap(agents) { return useMemo(() => Object.fromEntries([...withClaude(agents ?? []), MANAGER_AGENT].map((a) => [a.id, a])), [agents]); }
// Phòng ban của agent: bạn xếp (override.dept) hoặc theo roster
export const deptOf = (a) => a.override?.dept ?? a.group;
export const deptNames = (p) => [...new Set([...Object.keys(p.depts ?? {}), ...p.agents.map(deptOf)])];

// Tìm nhân sự: không phân biệt dấu/hoa thường; khớp id, tên hiển thị, lĩnh vực, nhóm, mô tả.
// Trả về điểm (nhỏ = khớp tốt hơn) hoặc -1 nếu không khớp.
export const norm = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
// Từ khoá tiếng Việt → tiếng Anh (file agent viết bằng tiếng Anh)
const VI_EN = {
  'lap trinh': ['programmer', 'code', 'engineer'], 'thiet ke': ['design'], 'am thanh': ['audio', 'sound'], 'nhac': ['audio', 'music'],
  'kiem thu': ['qa', 'test'], 'chat luong': ['qa', 'quality'], 'my thuat': ['art'], 'nghe thuat': ['art'], 'do hoa': ['art', 'shader', 'technical-artist'],
  'cot truyen': ['narrative', 'story'], 'kich ban': ['narrative', 'writer'], 'viet': ['writer'], 'the gioi': ['world'],
  'giao dien': ['ui', 'ux'], 'trai nghiem': ['ux'], 'hieu nang': ['performance'], 'toi uu': ['performance', 'optimization'], 'mang': ['network'],
  'bao mat': ['security'], 'kinh te': ['economy'], 'man choi': ['level'], 'cap do': ['level'], 'phat hanh': ['release'], 'ban dich': ['localization'],
  'dich': ['localization'], 'cong dong': ['community'], 'du lieu': ['analytics'], 'phan tich': ['analytics', 'performance'], 'quan ly': ['producer', 'lead', 'director'],
  'lanh dao': ['director', 'leadership'], 'truong': ['lead', 'director'], 'cong cu': ['tools'], 'ai': ['ai-programmer'], 'nguyen mau': ['prototyper', 'prototype'],
  'tiep can': ['accessibility'], 'van hanh': ['live-ops', 'devops'], 'trien khai': ['devops', 'release'],
};
function scoreOne(a, q) {
  const names = [norm(a.id), norm(a.override?.displayName ?? '')];
  const words = (s) => s.split(/[\s\-_/,.]+/);
  if (names.some((n) => n.startsWith(q))) return 0;
  if (names.some((n) => words(n).some((w) => w.startsWith(q)))) return 1;
  if (names.some((n) => n.includes(q))) return 2;
  if (q.length >= 2 && names.some((n) => n && words(n).map((w) => w[0]).join('').startsWith(q))) return 2; // viết tắt: ql → qa-lead
  if ([a.domain, a.group].some((x) => words(norm(x ?? '')).some((w) => w.startsWith(q)))) return 3;
  if ([a.description, a.whenToUse, a.profile?.text].some((x) => norm(x ?? '').includes(q))) return 4;
  return -1;
}
export function agentScore(a, query) {
  const q = norm(query).trim();
  if (!q) return 0;
  const direct = scoreOne(a, q);
  if (direct >= 0 || q.length < 2) return direct;
  // thử từ khoá tiếng Việt quy đổi
  let best = -1;
  for (const [vi, ens] of Object.entries(VI_EN)) {
    if (!(vi.startsWith(q) || q.startsWith(vi))) continue;
    for (const en of ens) { const sc = scoreOne(a, en); if (sc >= 0 && (best < 0 || sc + 1 < best)) best = sc + 1; }
  }
  return best;
}
export const searchAgents = (agents, query) => {
  if (!norm(query).trim()) return [...agents].sort((x, y) => (x.groupOrder ?? 99) - (y.groupOrder ?? 99) || x.id.localeCompare(y.id));
  return agents.map((a) => [a, agentScore(a, query)]).filter(([, s]) => s >= 0).sort((x, y) => x[1] - y[1]).map(([a]) => a);
};
