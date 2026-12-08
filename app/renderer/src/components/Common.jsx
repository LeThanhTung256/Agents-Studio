import { useMemo } from 'react';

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
export const SOURCE_VI = { default: 'mặc định Claude Code', project: 'project', 'agent-file': 'file agent', agent: 'agent (app)', conversation: 'cuộc trò chuyện', 'conversation-agent': 'cuộc trò chuyện · agent', turn: 'lượt này' };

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

export const fmtTime = (iso) => { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }); };
export const ago = (ts) => { const m = (Date.now() - (ts ?? 0)) / 6e4; return m < 1 ? 'vừa xong' : m < 60 ? `${Math.floor(m)} phút trước` : m < 1440 ? `${Math.floor(m / 60)} giờ trước` : m < 2880 ? 'hôm qua' : `${Math.floor(m / 1440)} ngày trước`; };
export const fmtTok = (n) => (n == null ? '—' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
export const TASK_VI = { running: 'Đang làm', queued: 'Chờ lượt', review: 'Cần bạn xem', todo: 'Chưa chạy', done: 'Xong' }; // thứ tự = thứ tự nhóm trong tab Việc
export const STATUS_VI = { idle: 'Rảnh', thinking: 'Đang nghĩ', working: 'Đang làm', waiting: 'Chờ duyệt', error: 'Lỗi', closed: 'Đã đóng' };

export function UsageBar({ plan }) {
  const items = [['5 giờ', plan?.fiveHour], ['7 ngày', plan?.sevenDay]];
  return (
    <div className="usage" title={plan?.source ? `Nguồn: ${plan.source} · cập nhật ${new Date(plan.updatedAt).toLocaleTimeString('vi-VN')}` : 'Chưa có dữ liệu gói'}>
      {items.map(([label, w]) => {
        const pct = w?.pct ?? null;
        const cls = pct == null ? '' : pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : '';
        return (
          <div key={label} className="usage-item">
            <span className="small">{label}</span>
            <div className={'bar ' + cls}><div style={{ width: (pct ?? 0) + '%' }} /></div>
            <span className="small">{pct == null ? '—' : pct + '%'}</span>
            <span className="small muted">reset {fmtTime(w?.resetsAt)}</span>
          </div>
        );
      })}
      {plan?.subscription && <span className="chip">{String(plan.subscription).toUpperCase()}</span>}
    </div>
  );
}

// Thành viên ảo: Claude thuần (không vai trò agent) — dùng cho chat không gọi agent nào
export const CLAUDE_AGENT = { id: 'claude', virtual: true, group: 'Trợ lý', groupOrder: -1, domain: 'Trợ lý chung, không vai trò', description: 'Claude Code thuần trong project, không theo prompt của agent nào.', model: 'inherit', tools: [], disallowedTools: [], skills: [], override: { displayName: 'Claude', avatar: '✳' } };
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
