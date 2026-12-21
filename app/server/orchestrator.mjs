// Điều phối cuộc trò chuyện: chọn người nói (@tag / chủ trì / NEXT), dựng ngữ cảnh, quản lý phiên, ngân sách.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AgentSession, oneShot } from './runtime.mjs';
import { resolveModelEffort } from './config.mjs';
import { changedSince, resolveInProject, writesFromEvents } from './files.mjs';
import { agentMemoryDir, readMemory, splitKey, studioSession, sweepEmptyMemory } from './projects.mjs';
import { MANAGER_ID, MANAGER_PROMPT, managerServer } from './manager.mjs';
import { changedFiles, createWorktree, isGitRepo, mergeWorktree, removeWorktree } from './worktree.mjs';

const COLD_MS = 60 * 60 * 1000; // cache prompt 1 giờ
// Thành viên ảo "claude": Claude Code thuần, không vai trò agent (dùng khi chat không gọi agent nào)
export const CLAUDE_ID = 'claude';
const uid = () => crypto.randomUUID().slice(0, 8);

// Độ dài trả lời: gửi kèm MỖI lượt, để phiên cũ cũng nhận và đè được yêu cầu "phân tích đầy đủ" trong file agent.
export const REPLY_RULES = {
  short: 'Tối đa 5 câu hoặc 5 gạch đầu dòng. Vào thẳng ý: không chào, không nhắc lại câu hỏi, không tổng kết. Chỉ 1 khuyến nghị, không liệt kê phương án trừ khi được hỏi. Thiếu thông tin thì hỏi đúng 1 câu. Quy tắc này ưu tiên hơn yêu cầu phân tích đầy đủ trong vai trò của bạn.',
  normal: 'Trả lời vừa đủ ý, không chào, không lặp ý, không tổng kết.',
  detail: 'Trả lời đầy đủ, có cấu trúc, không lặp ý.',
};
const WORK_REPORT = 'Xong việc thì báo tối đa 5 dòng: ĐÃ LÀM / FILE / CẦN BẠN / TRẠNG THÁI: xong|bị chặn.';
const MINUTES_TEMPLATE = 'BIÊN BẢN\nQUYẾT ĐỊNH:\n- …\nVIỆC:\n- @tên — việc cần làm (xong khi: tiêu chí)\nCÂU HỎI MỞ:\n- …';
const WRAP_NOTE = `Mọi người đã góp ý xong. Tổng hợp và chốt biên bản theo mẫu (biên bản không tính vào giới hạn câu, không HANDOFF). Chưa đủ thông tin thì vẫn chốt: điều cần Tùng trả lời ghi vào CÂU HỎI MỞ.\n${MINUTES_TEMPLATE}`;
const TASK_CHAIN = 3; // HANDOFF trong task tự giao và chạy tiếp tối đa 3 bước
const fold = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
export const wantsDetail = (text = '') => /chi tiet|giai thich|noi ro|cu the hon|phan tich ky/.test(fold(text));

const ALL_RE = /(^|\s)@(all|everyone|moi-nguoi)\b/i;
const mentionsIn = (text, members) => {
  const out = [];
  for (const m of text.matchAll(/@([\w-]+)/g)) if (members.includes(m[1]) && !out.includes(m[1])) out.push(m[1]);
  return out;
};

// Tag mở đầu tin ("@a, @b và @c …") là gọi; @tên giữa câu ("theo phạm vi @b chốt") chỉ là nhắc tên.
const LEAD_RE = /^\s*(?:@[\w-]+(?:\s*(?:,|&|và|and)\s*|\s+|$))+/i;

// Ai nói trước: @all → cả nhóm; tag ở đầu tin → CHỈ những người đó (không có thì mọi người được tag);
// không tag → 1-1: agent kia, nhóm: chủ trì.
export function pickFirst(text, conv) {
  if (ALL_RE.test(text)) return [...conv.agents];
  const lead = mentionsIn(text.match(LEAD_RE)?.[0] ?? '', conv.agents);
  const tagged = lead.length ? lead : mentionsIn(text, conv.agents);
  if (tagged.length) return tagged;
  if (conv.type === 'direct') return conv.agents.slice(0, 1);
  return conv.host ? [conv.host] : [];
}

// Chỉ dòng "HANDOFF: @a, @b — việc" (hoặc NEXT: kiểu cũ) là chuyển việc. Nhắc @tên trong câu thì không.
export function parseHandoff(text, conv, self) {
  const to = []; let ask = '';
  for (const m of text.matchAll(/^[\s*_>-]*(?:HANDOFF|NEXT)[*_\s]*:[*_\s]*(.+)$/gim)) {
    if (/^none\b/i.test(m[1].trim())) continue;
    for (const a of mentionsIn(m[1], conv.agents)) if (a !== self && !to.includes(a)) to.push(a);
    ask ||= m[1].replace(/@[\w-]+[,\s]*/g, '').replace(/^[\s—–:-]+/, '').replace(/[*_]+$/, '').trim();
  }
  return { to, ask };
}

// Vòng sau chỉ có khi cuộc trò chuyện cho tự gọi nhau (Họp). Hỏi đáp: luôn rỗng.
// Họp: không còn ai được gọi thì chủ trì nói lượt cuối để chốt biên bản (wrap, không tính vào giới hạn lượt).
export function nextSpeakers(replies, conv, budgetLeft = Infinity) {
  if (conv.autoHandoff !== true || conv.type !== 'group') return { next: [], wrap: false, cut: 0 };
  const all = [];
  for (const r of replies) if (r) for (const a of parseHandoff(r.text, conv, r.agentId).to) if (!all.includes(a)) all.push(a);
  const next = all.slice(0, Math.max(0, budgetLeft));
  const cut = all.length - next.length;
  if (!next.length && conv.kind === 'meeting' && conv.host && !replies.some((r) => r?.agentId === conv.host)) return { next: [conv.host], wrap: true, cut };
  return { next, wrap: false, cut };
}

// Biên bản: khối "BIÊN BẢN" với các mục QUYẾT ĐỊNH / VIỆC / CÂU HỎI MỞ, mỗi ý một gạch đầu dòng (hoặc ngay sau dấu hai chấm).
// VIỆC: "@tên — việc (xong khi: tiêu chí)". `agents`: mọi agent của project (người nhận việc có thể không dự họp).
export function parseMinutes(text = '', agents = []) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^bien ban\b/.test(fold(l.replace(/[*_#>]/g, '').trim())));
  if (start < 0) return null;
  const out = { decisions: [], tasks: [], open: [] };
  let cur = null;
  const add = (item) => {
    item = item.replace(/^[*_\s]+|[*_\s]+$/g, ''); if (!cur || !item || item === '…') return;
    if (cur !== out.tasks) return cur.push(item);
    const xk = item.match(/\(?\s*xong khi\s*:\s*([^)]*)\)?[\s.;,]*$/i);
    const title = item.replace(xk?.[0] ?? '', '').replace(/@[\w-]+[,:\s]*/g, '').replace(/^[\s—–:-]+/, '').trim();
    if (title) out.tasks.push({ owner: mentionsIn(item, agents)[0] ?? null, title, acceptance: xk?.[1].trim() ?? '' });
  };
  const body = [];
  for (const raw of lines.slice(start + 1)) {
    if (/^[\s*_>-]*(HANDOFF|NEXT)[*_\s]*:/i.test(raw)) break;
    body.push(raw);
    const bullet = raw.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) { add(bullet[1]); continue; }
    const plain = raw.replace(/[*_#>]/g, '').trim(), f = fold(plain);
    const head = [['quyet dinh', out.decisions], ['viec', out.tasks], ['cau hoi mo', out.open]].find(([k]) => f.startsWith(k));
    if (head) { cur = head[1]; add(plain.slice(plain.indexOf(':') + 1 || plain.length)); }
  }
  if (!out.decisions.length && !out.tasks.length && !out.open.length) return null;
  return { ...out, text: [lines[start], ...body].join('\n').trim() };
}

// "TRẠNG THÁI: xong | bị chặn" trong báo cáo Làm việc
// #[Tên cuộc trò chuyện] trong tin = nhờ agent nhớ lại cuộc đó (bộ nhớ tóm tắt, xem memory())
export const parseRefs = (text = '') => [...new Set([...text.matchAll(/#\[([^\]\n]{1,80})\]/g)].map((m) => m[1].trim()).filter(Boolean))];
const MEMORY_PROMPT = (c, body) => `Bạn là thư ký dự án. Tóm tắt cuộc trò chuyện "${c.title}" (thành viên: Tùng${c.agents.map((a) => ', @' + a).join('')}) thành BỘ NHỚ để các agent dùng lại ở cuộc trò chuyện khác. Tiếng Việt, tối đa 350 từ, gạch đầu dòng, theo các mục dưới đây (bỏ mục trống):
MỤC TIÊU:
ĐÃ CHỐT: quyết định, con số, tên gọi (giữ nguyên văn)
SẢN PHẨM: plan/GDD/spec/file đã làm: đường dẫn file đầy đủ + nội dung cốt lõi
THEO NGƯỜI: @tên: đã làm/đề xuất gì
CÒN MỞ: việc dở, câu hỏi chưa trả lời
Không bịa, không chào hỏi, bỏ ý đã bị thay thế. Chỉ trả về bộ nhớ.

--- Cuộc trò chuyện ---
${body}`;
export const parseStatus = (text = '') => { const m = fold(text).match(/trang thai[*_\s]*:[*_\s]*(xong|bi chan)/); return m ? (m[1] === 'xong' ? 'done' : 'blocked') : null; };

export class ProjectOrchestrator {
  // key: khoá lưu trữ; studioPath: folder chứa .claude; projectPath: folder code agent làm việc. Bỏ trống = studio cũng là project.
  constructor({ projectPath, key = null, studioPath = null, memDir = null, own = null, store, usage, getScan, emit, rescan = null }) {
    Object.assign(this, { projectPath, _key: key, _studio: studioPath, memDir, own, store, usage, getScan, emit, rescan }); // rescan: quét lại agent ngay (bot vừa tạo file agent)
    this.sessions = new Map(); // key -> AgentSession
    this.running = new Map();  // convId -> Set<{ stop: bool }>: một cuộc có thể có nhiều lượt chạy cùng lúc (gọi agent khác khi agent trước chưa xong)
    this._turnP = new Map();   // sessionKey -> lượt cuối đang chờ/chạy: cùng một agent thì xếp hàng, agent khác chạy ngay
    for (const t of Object.values(this.state.tasks)) if (t.status === 'running' || t.status === 'queued') t.status = t.status === 'running' ? 'review' : 'todo'; // server tắt giữa chừng
    this.workQueue = Promise.resolve(); this.workBusy = 0; // hàng chờ Làm việc, xem send()
    this.locks = new Map(); this.claimLog = new Map(); // file đang được ai sửa (rel -> người giữ), xem _claim
    if (!this.state.files) { // lần đầu: lấy file đã ghi từ nhật ký cũ
      this.state.files = {};
      const dir = this.store.projectDir?.(this.key);
      if (dir) for (const w of writesFromEvents(path.join(dir, 'events'))) if (fs.existsSync(w.abs)) this._trackFile(w.convId, w.agentId, w.abs, w.at);
      this.save();
    }
  }
  get key() { return this._key ?? this.projectPath; }
  get studioPath() { return this._studio ?? this.projectPath; }
  get state() { return this.store.project(this.key); }
  agentFile(id) { return this.getScan()?.agents.find((a) => a.id === id) ?? null; }
  save() { this.store.saveProject(this.key); }

  // ---------- conversations
  // kind: 'qa' (Hỏi đáp: agent không tự gọi nhau) | 'meeting' (Họp: chủ trì gọi người qua HANDOFF rồi chốt biên bản)
  createConversation({ title, agents = [], mode = 'discuss', host = null, kind = 'qa', taskId = null, groupId = null }) {
    const id = uid();
    if (!agents.length) { agents = [CLAUDE_ID]; title = title || 'Chat với Claude'; }
    const type = agents.length <= 1 ? 'direct' : 'group';
    const meeting = kind === 'meeting' && type === 'group';
    // Thảo luận và Họp chạy lần lượt: người sau thấy câu người trước nên không trả lời trùng ý
    const conv = { id, title: title || (type === 'direct' ? (agents[0] === CLAUDE_ID ? 'Chat với Claude' : `@${agents[0]}`) : 'Nhóm mới'), type, agents, kind: meeting ? 'meeting' : 'qa', mode: meeting ? 'discuss' : mode, parallel: !meeting && mode !== 'discuss', autoHandoff: meeting, taskId, groupId: groupId && this.state.convGroups[groupId] ? groupId : null, host: type === 'group' ? (host ?? this._defaultHost(agents)) : null, overrides: {}, createdAt: Date.now(), updatedAt: Date.now() };
    this.state.conversations[id] = conv; this.save();
    this.emit('conv.updated', conv);
    return conv;
  }
  _defaultHost(agents) { return agents.includes('producer') ? 'producer' : agents[0] ?? null; }
  updateConversation(id, patch) {
    const conv = this.state.conversations[id]; if (!conv) throw new Error('Không thấy cuộc trò chuyện');
    if (patch.overrides) conv.overrides = { ...conv.overrides, ...patch.overrides };
    if ('groupId' in patch && patch.groupId != null && !this.state.convGroups[patch.groupId]) throw new Error('Không thấy nhóm');
    for (const k of ['title', 'agents', 'mode', 'host', 'parallel', 'autoHandoff', 'kind', 'groupId']) if (k in patch) conv[k] = patch[k];
    if ('kind' in patch) { conv.autoHandoff = conv.kind === 'meeting'; if (conv.kind === 'meeting') conv.parallel = false; }
    conv.type = conv.agents.length <= 1 ? 'direct' : 'group';
    if (conv.type === 'group' && (!conv.host || !conv.agents.includes(conv.host))) conv.host = this._defaultHost(conv.agents);
    conv.updatedAt = Date.now(); this.save(); this.emit('conv.updated', conv);
    return conv;
  }
  deleteConversation(id) {
    for (const [k, s] of this.sessions) if (k.startsWith(id + ':')) { s.close(); this.sessions.delete(k); this._release(k); }
    const wt = this.state.conversations[id]?.worktree; if (wt) removeWorktree(wt.top, wt.dir);
    delete this.state.conversations[id];
    for (const k of Object.keys(this.state.sessions)) if (k.startsWith(id + ':')) delete this.state.sessions[k];
    for (const t of Object.values(this.state.tasks)) if (t.convId === id) { delete this.state.tasks[t.id]; this.emit('task.deleted', { id: t.id }); }
    delete this.state.memories[id];
    this.save(); this.emit('conv.deleted', { id });
  }

  effective(conv, agentId, turn, mode = conv.mode) {
    return resolveModelEffort({ settings: this.state.settings, agentFile: this.agentFile(agentId), agentOverride: this.state.agents[agentId], conv, agentId, turn, mode });
  }

  sessionsView() {
    const out = [];
    for (const [key, saved] of Object.entries(this.state.sessions)) {
      const live = this.sessions.get(key);
      out.push({ key, agentId: key.split(':')[1], mode: key.split(':')[2], status: live?.status ?? 'idle', live: !!live?.started, cold: Date.now() - (saved.lastActive ?? 0) > COLD_MS, ...saved });
    }
    return out;
  }

  // Mức phiên Thảo luận: false = đầy đủ, true = nhẹ, 'ultra' = siêu nhẹ (không CLAUDE.md/hook/skill; đo ở spike/03: −63% token khởi động)
  _liteLevel(conv) { return conv.mode === 'discuss' ? (this.state.settings.modes.discuss.lite ?? 'ultra') : false; }

  // Bối cảnh dự án cho phiên siêu nhẹ: Haiku tóm CLAUDE.md một lần, cache theo hash (như hồ sơ agent).
  // Project được link: gồm CLAUDE.md của studio và CLAUDE.md riêng của project (nếu có)
  _brief() {
    return (this._briefP ??= Promise.all([
      this._briefOf(this.studioPath, '__project'),
      this.memDir ? this._briefOf(this.projectPath, '__project:' + splitKey(this.key).id) : '',
    ]).then(([studio, own]) => (own ? `${studio}\n\nRiêng project ${path.basename(this.projectPath)}: ${own}` : studio)).finally(() => { this._briefP = null; }));
  }
  async _briefOf(dir, cacheKey) {
    let raw; try { raw = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'); } catch { return ''; }
    const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
    const cached = this.state.profiles[cacheKey];
    if (cached?.hash === hash) return cached.text;
    let text = '';
    try {
      text = (await oneShot(`Tóm tắt file CLAUDE.md dưới đây thành bối cảnh dự án cho một AI agent: tối đa 120 từ, tiếng Việt, chỉ giữ điều bất biến (dự án là gì, công nghệ, quy trình/quy tắc phối hợp bắt buộc). Chỉ trả về đoạn tóm tắt.\n\n${raw.slice(0, 12000)}`, { cwd: this.projectPath })).text;
    } catch { /* dùng bản cắt bên dưới */ }
    text ||= raw.slice(0, 800);
    this.state.profiles[cacheKey] = { hash, text, at: Date.now() }; this.save();
    return text;
  }

  // ---------- sessions
  _session(conv, agentId, eff, brief) {
    const key = `${conv.id}:${agentId}:${conv.mode}`;
    let s = this.sessions.get(key);
    if (s) return s;
    if (this.disposed) throw new Error('Project đã bị xoá');
    const saved = this.state.sessions[key];
    const file = this.agentFile(agentId);
    const lite = this._liteLevel(conv);
    let agentDef = null;
    if (lite === 'ultra' && file && !file.error) {
      const prof = this.state.profiles[agentId];
      const condensed = this.state.settings.modes.discuss.condensed && prof?.hash === file.hash ? prof.text : null;
      agentDef = { description: file.description || agentId, prompt: condensed || file.body };
    }
    // project được link: phiên siêu nhẹ không nạp settings nên nhét sẵn MEMORY.md; phiên khác lấy cấu hình từ folder studio
    const linked = this.memDir && agentId !== MANAGER_ID;
    const mem = linked && lite === 'ultra' ? readMemory(agentMemoryDir(this.memDir, agentId)) : '';
    const append = lite !== 'ultra' ? null : [brief && `Bối cảnh dự án (tóm tắt CLAUDE.md, đọc file gốc khi cần): ${brief}`, mem && `Bộ nhớ của bạn về project này:\n${mem}`].filter(Boolean).join('\n\n') || null;
    s = new AgentSession({
      studio: linked && lite !== 'ultra' ? studioSession({ studio: this.studioPath, memDir: this.memDir, agentId, agents: this.getScan()?.agents ?? [], canWrite: conv.mode === 'work', own: this.own?.() ? { root: this.projectPath, cwd: this._root(conv) } : null }) : null,
      key, projectPath: this._root(conv), claim: (abs) => this._claim(key, conv, agentId, abs), agentId, agentScope: file?.scope, agentExists: !!file,
      mode: conv.mode, lite, agentDef, workSession: conv.mode === 'work' ? (this.state.settings.modes.work.session ?? 'noConnectors') : null, append,
      sdkOptions: agentId === MANAGER_ID ? () => ({ settingSources: [], tools: [], skills: [], strictMcpConfig: true, mcpServers: { studio: managerServer(this) }, allowedTools: ['mcp__studio'], systemPrompt: MANAGER_PROMPT }) : null,
      strict: !!this.state.settings.strictApproval, auto: this.state.settings.autoApprove ?? 'off', resumeId: saved?.sessionId, prevCost: saved?.costTotal ?? saved?.totals?.cost /* phiên lưu trước khi có costTotal */, model: eff.model, effort: eff.effort,
    });
    const tag = { convId: conv.id, agentId, sessionKey: key };
    const log = (type, data) => this.store.logEvent(this.key, { type, ...tag, data });
    s.on('status', (d) => this.emit('agent.status', { ...tag, ...d }));
    s.on('delta', (text) => this.emit('message.delta', { ...tag, text }));
    s.on('activity', (d) => { this.emit('agent.activity', { ...tag, ...d, ts: Date.now() }); log('activity', d); });
    s.on('subActivity', (d) => this.emit('agent.activity', { ...tag, phase: 'sub', ...d, ts: Date.now() }));
    s.on('delegation', (d) => { this.emit('agent.delegation', { ...tag, ...d, ts: Date.now() }); log('delegation', d); });
    s.on('progress', (d) => this.emit('agent.progress', { ...tag, ...d }));
    s.on('approval', (a) => { this.emit('approval.new', { ...a, convId: conv.id }); log('approval', a); });
    s.on('approvalResolved', (d) => { this.emit('approval.resolved', d); log('approvalResolved', d); });
    s.on('rateLimit', (info) => this.usage.fromRateLimitEvent(info));
    s.on('init', (info) => { this.emit('session.init', { ...tag, info }); log('init', info); });
    s.on('result', (r) => {
      const st = this.state.sessions[key] ?? {};
      const totals = st.totals ?? { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      totals.cost += r.cost ?? 0; totals.input += r.usage?.input_tokens ?? 0; totals.output += r.usage?.output_tokens ?? 0;
      totals.cacheRead += r.usage?.cache_read_input_tokens ?? 0; totals.cacheWrite += r.usage?.cache_creation_input_tokens ?? 0;
      this.state.sessions[key] = { ...st, sessionId: r.sessionId ?? s.sessionId, lastActive: Date.now(), model: s.model, effort: s.effort, context: r.context, costTotal: r.costTotal || st.costTotal, totals };
      this.save();
      this.emit('session.usage', { ...tag, result: r, totals, context: r.context });
      log('result', r);
    });
    s.on('error', (e) => this.emit('agent.status', { ...tag, status: 'error', activity: e.message }));
    this.sessions.set(key, s);
    return s;
  }

  _prompt(conv, agentId, history, session, detail = false, note = null) {
    const saved = this.state.sessions[session.key] ?? {};
    let from = saved.lastSeen ?? 0;
    // Câu của chính agent chỉ bỏ khi phiên này đã có sẵn: phiên mới (đổi chế độ, làm mới) hoặc câu nói ở chế độ khác (phiên khác) thì phải gửi lại
    const known = (m) => m.role === 'agent' && m.agentId === agentId && saved.lastSeen != null && (m.mode ?? conv.mode) === conv.mode;
    // Có biên bản mới hơn chỗ agent đã đọc: gửi biên bản thay cho các tin trước nó
    const mi = conv.minutes ? history.findIndex((m) => m.id === conv.minutes.msgId) : -1;
    const useMinutes = mi >= from && !known(history[mi]);
    if (useMinutes) from = mi + 1;
    let fresh = history.slice(from).filter((m) => !known(m));
    // shortcut: chưa có biên bản thì bỏ tin cũ khi lịch sử dài; chốt biên bản (Họp) để agent nhận bản tóm tắt thay vào
    let skipped = 0;
    if (fresh.length > 20 || fresh.reduce((n, m) => n + (m.text?.length ?? 0), 0) > 8000) { skipped = Math.max(0, fresh.length - 12); fresh = fresh.slice(-12); }
    const rule = REPLY_RULES[detail ? 'detail' : this.state.settings.reply?.length ?? 'short'] ?? REPLY_RULES.short;
    const meetingHost = conv.kind === 'meeting' && conv.type === 'group' && conv.host === agentId;
    const footer = (conv.mode === 'work' ? `${rule} ${WORK_REPORT}` : rule) + (meetingHost ? ' Chủ trì họp: gọi người bằng HANDOFF (tối đa 3) hoặc chốt BIÊN BẢN (biên bản không tính vào giới hạn câu).' : '');
    // @f:[đường/dẫn] (kho file) → thêm đường dẫn đầy đủ để agent đọc được bằng Read
    const userText = (t) => t.replace(/@f:\[([^\]\n]+)\]/g, (_, p) => `file ${p} (${path.resolve(session.projectPath, p)})`);
    const memLine = (m) => `[bộ nhớ từ cuộc trò chuyện "${m.ref.title}": dùng làm bối cảnh; cần chi tiết thì đọc các file được nêu]\n${m.text}`;
    if (conv.type === 'direct' && (agentId === CLAUDE_ID || agentId === MANAGER_ID)) {
      const lines = fresh.filter((m) => m.role === 'user' || m.kind === 'memory' || m.agentId === agentId)
        .map((m) => (m.kind === 'memory' ? memLine(m) : m.role === 'agent' ? `[bạn đã trả lời trước đó]\n${m.text}` : userText(m.text)));
      return { text: `${lines.join('\n\n') || '(tiếp tục)'}\n\n(${footer})`, seenUpTo: history.length };
    }
    const lines = fresh.map((m) => (m.role === 'user' ? `Tùng (người dùng): ${userText(m.text)}` : m.role === 'agent' ? `@${m.agentId}: ${m.text}` : m.kind === 'memory' ? memLine(m) : `[hệ thống] ${m.text}`));
    if (skipped) lines.unshift(`(bỏ qua ${skipped} tin cũ hơn)`);
    if (useMinutes) lines.unshift(`[biên bản do @${conv.minutes.by} chốt]\n${conv.minutes.text}`);
    const parts = [];
    if (!saved.sessionId && !session.sessionId) {
      parts.push(`[AgentsStudio — cuộc trò chuyện "${conv.title}"]`);
      parts.push(`Thành viên: Tùng (người dùng, quản lý dự án)${conv.agents.map((a) => ', @' + a).join('')}.`);
      parts.push(conv.mode === 'discuss'
        ? 'Chế độ: THẢO LUẬN — chỉ đọc, không sửa file, chỉ nói trong chuyên môn của bạn.'
        : 'Chế độ: LÀM VIỆC — được dùng công cụ để thực hiện việc được giao; thay đổi có thể cần người dùng duyệt. Tạo/sửa file bằng Write/Edit, không nhét nội dung file vào lệnh Bash. Khi làm nhiều bước, báo tiến độ bằng dòng: [STEP i/n] mô tả bước.' + (conv.worktree
          ? ' Bạn làm trên BẢN SAO RIÊNG của project (git worktree); người dùng sẽ gộp về project sau, không cần commit.'
          : ' Có thể có agent khác cùng Làm việc trong project: nếu bị từ chối ghi vì file đang có người sửa, làm phần khác trước rồi thử lại, hoặc ghi vào CẦN BẠN.'));
      parts.push(agentId === CLAUDE_ID ? 'Bạn là @claude — trợ lý chung, không giữ vai trò chuyên môn cố định; hỗ trợ tổng hợp, giải thích, kiểm tra chéo.' : `Bạn là @${agentId}.`);
      parts.push('Chỉ nói phần của bạn. Không tự gọi người khác: nhắc tên ai đó không khiến họ trả lời. Nếu thật sự cần người khác làm gì, thêm 1 dòng cuối: "HANDOFF: @tên — việc cần họ làm".');
      if (conv.type === 'group') parts.push('Nếu người khác đã trả lời, không lặp ý: đồng ý thì ghi "+1 @tên" kèm ý mới nếu có.');
      if (meetingHost) parts.push(`Đây là CUỘC HỌP, bạn chủ trì: tin không tag ai sẽ đến bạn. Cần ý kiến ai thì gọi tối đa 3 người bằng 1 dòng cuối "HANDOFF: @a, @b — câu hỏi cho họ"; họ trả lời xong, app nhắc bạn chốt biên bản. Không cần ai thì tự trả lời và chốt biên bản luôn theo mẫu:\n${MINUTES_TEMPLATE}`);
      else if (conv.type === 'group' && conv.host === agentId) parts.push('Bạn là người chủ trì: tin không tag ai sẽ đến bạn. Tự trả lời nếu được; cần chuyên môn khác thì dùng HANDOFF.');
      else if (conv.kind === 'meeting') parts.push('Đây là cuộc họp: trả lời đúng điều chủ trì hỏi bạn.');
      parts.push('Trả lời bằng tiếng Việt.');
    }
    parts.push('--- Tin nhắn mới ---', ...(lines.length ? lines : ['(không có tin mới)']));
    if (note) parts.push(`[nhắc từ app] ${note}`);
    const busy = conv.mode === 'work' && !conv.worktree ? this.locksView().filter((l) => l.convId !== conv.id || l.agentId !== agentId) : [];
    if (busy.length) parts.push(`[điều phối] File đang được người khác sửa, đừng ghi vào: ${busy.map((l) => `${l.path} (@${l.agentId})`).join(', ')}`);
    parts.push(`--- Đến lượt bạn (@${agentId}) · ${footer} ---`);
    return { text: parts.join('\n'), seenUpTo: history.length };
  }

  _sys(convId, text, extra = {}) {
    const msg = { id: uid(), role: 'system', text, ts: Date.now(), ...extra };
    this.store.appendMessage(this.key, convId, msg);
    this.emit('message.new', { convId, message: msg });
    return msg;
  }

  // ---------- gửi tin & chạy vòng
  async send({ convId, text, turn = {}, force = false }) {
    const conv = this.state.conversations[convId]; if (!conv) throw new Error('Không thấy cuộc trò chuyện');
    const refs = this._resolveRefs(text, turn, conv, pickFirst(text, conv));
    const userMsg = { id: uid(), role: 'user', text, ts: Date.now(), turn, ...(refs.length ? { refs } : {}) };
    this.store.appendMessage(this.key, convId, userMsg);
    this.emit('message.new', { convId, message: userMsg });
    conv.updatedAt = userMsg.ts; this.save(); this.emit('conv.updated', conv); // gợi ý # xếp cuộc vừa trao đổi lên trước
    const missing = parseRefs(text).filter((t) => !refs.some((r) => r.title === t));
    if (missing.length) this._sys(convId, `Không tìm thấy cuộc trò chuyện ${missing.map((t) => `#[${t}]`).join(', ')}: agent sẽ không có bộ nhớ của cuộc đó.`);

    const plan = this.usage.plan; const pauseAt = this.state.settings.budget.pauseAtFiveHourPct;
    if (!force && plan.fiveHour?.pct != null && plan.fiveHour.pct >= pauseAt) {
      this._sys(convId, `Đã dùng ${plan.fiveHour.pct}% hạn mức 5 giờ (ngưỡng ${pauseAt}%). Gửi lại với "Vẫn gửi" nếu muốn tiếp tục.`, { kind: 'budget' });
      return { blocked: 'budget' };
    }

    const queue = pickFirst(text, conv);
    if (!queue.length) { this._sys(convId, 'Hãy @tag một thành viên hoặc chọn người chủ trì.'); return {}; }
    const detail = !!turn.detail || wantsDetail(text);
    const task = conv.taskId ? this.state.tasks[conv.taskId] : null;
    const ctl = { stop: false };
    const runs = this.running.get(convId) ?? new Set();
    runs.add(ctl); this.running.set(convId, runs);
    if (runs.size === 1) this.emit('conv.running', { convId, running: true });
    const go = async () => {
      if (task) this._setTask(task, { status: 'running' });
      for (const ref of refs) {
        if (ctl.stop) break;
        this.emit('agent.status', { convId, agentId: queue[0], status: 'thinking', activity: `đang nhớ lại #[${ref.title}]` });
        try { const mem = await this.memory(ref.id); this._sys(convId, mem.text, { kind: 'memory', ref, count: mem.count }); }
        catch (e) { this._sys(convId, `Không nhớ lại được #[${ref.title}]: ${e.message}`, { kind: 'error' }); }
      }
      if (ctl.stop && refs.length) this.emit('agent.status', { convId, agentId: queue[0], status: 'idle', activity: null });
      const maxAuto = this.state.settings.budget.maxAutoTurnsPerRound;
      const parallel = conv.parallel !== false; // cuộc Thảo luận mới mặc định lần lượt (createConversation)
      let autoTurns = 0; const spoken = []; let firstRound = true;

      // Chạy một agent: dựng ngữ cảnh từ `history`, gửi, lưu câu trả lời
      const runOne = async (agentId, history, useTurn, note) => {
        // agent này còn đang trả lời ở lượt khác của cùng cuộc: chờ xong rồi mới tới tin này
        const key = `${conv.id}:${agentId}:${conv.mode}`;
        const prev = this._turnP.get(key); let done; const mine = new Promise((r) => { done = r; });
        const tail = (prev ?? Promise.resolve()).then(() => mine);
        this._turnP.set(key, tail);
        if (prev) { this._sys(convId, `@${agentId} đang trả lời tin trước, tin này sẽ tới lượt ngay sau.`); await prev; history = this.store.messages(this.key, convId); }
        try { return await runTurn(agentId, history, useTurn, note); }
        finally { done(); if (this._turnP.get(key) === tail) this._turnP.delete(key); }
      };
      const runTurn = async (agentId, history, useTurn, note) => {
        if (ctl.stop) return null;
        if (this.memDir && ![CLAUDE_ID, MANAGER_ID].includes(agentId) && !this.agentFile(agentId)) { this._sys(convId, `Không tìm thấy @${agentId}: agent đã bị xoá, hoặc là agent riêng của project mà "Dùng thêm .claude của project" đang tắt.`, { kind: 'error' }); return null; }
        const eff = this.effective(conv, agentId, useTurn ? turn : {});
        const needBrief = agentId !== MANAGER_ID && this._liteLevel(conv) === 'ultra' && !this.sessions.has(`${conv.id}:${agentId}:${conv.mode}`);
        const s = this._session(conv, agentId, eff, needBrief ? await this._brief() : null);
        await s.applyModelEffort(eff.model, eff.effort).catch((e) => this._sys(convId, `Không đổi được model/effort cho @${agentId}: ${e.message}`));
        const { text: prompt, seenUpTo } = this._prompt(conv, agentId, history, s, useTurn && detail, note);
        const { mode } = conv; // người dùng có thể đổi chế độ khi lượt đang chạy
        let reply; const t0 = Date.now() - 2000; // trừ hao độ phân giải mtime
        try { reply = await s.send(prompt); } catch (e) { this._sys(convId, `@${agentId} gặp lỗi: ${e.message}`, { kind: 'error' }); return null; }
        finally { this._release(s.key); if (this.memDir) sweepEmptyMemory(this._root(conv)); }
        // file đổi trong lượt: bỏ file mà agent khác đã nhận sửa trong cùng khoảng thời gian
        // shortcut: file tạo bằng Bash khi 2 agent chạy song song vẫn có thể gán nhầm; bạn tự sửa file giữa lượt cũng bị tính vào
        if (conv.mode === 'work') {
          const root = this._root(conv);
          for (const f of changedSince(root, t0)) {
            const c = !conv.worktree && this.claimLog.get(path.relative(root, f));
            if (!c || c.key === s.key || c.at < t0) this._trackFile(convId, agentId, f, Date.now(), root, conv.worktree ? convId : null);
          }
          if (conv.worktree) { try { conv.worktree.changed = changedFiles(conv.worktree.dir, conv.worktree.base).length; this.emit('conv.updated', conv); } catch { /* bỏ qua */ } }
          this.save();
        }
        // câu của chính agent trong phiên này bị lọc khi dựng ngữ cảnh (xem _prompt), nên chỉ cần nhớ đã xem tới đâu
        this.state.sessions[s.key] = { ...(this.state.sessions[s.key] ?? {}), lastSeen: seenUpTo };
        this.save();
        const u = reply.result?.usage; // theo lượt (vòng chính), xem SDKResultSuccess.usage
        const handoff = conv.autoHandoff ? null : parseHandoff(reply.text, conv, agentId);
        // model chính = model có nhiều token ra nhất (modelUsage còn chứa lệnh phụ của Claude Code, thường là haiku)
        const mainModel = Object.entries(reply.result?.modelUsage ?? {}).sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0))[0]?.[0];
        const msg = { id: uid(), role: 'agent', agentId, mode, text: reply.text, ts: Date.now(), model: mainModel ?? s.model, requestedModel: eff.model, effort: eff.effort, modelSource: eff.modelSource, effortSource: eff.effortSource, cost: reply.result?.cost ?? null, context: reply.result?.context ?? null,
          usage: u ? { in: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, out: u.output_tokens ?? 0 } : null,
          handoff: handoff?.to.length ? handoff : null };
        this.store.appendMessage(this.key, convId, msg);
        this.emit('message.new', { convId, message: msg });
        spoken.push(agentId);
        const minutes = parseMinutes(reply.text, this._agentIds());
        if (minutes) { conv.minutes = { ...minutes, msgId: msg.id, by: agentId, ts: msg.ts }; conv.updatedAt = Date.now(); this.save(); this.emit('conv.updated', conv); }
        if (task) this._taskReply(conv, task, msg);
        return { agentId, text: reply.text };
      };

      try {
        let round = [...new Set(queue)]; let note = null;
        while (round.length && !ctl.stop) {
          let replies = [];
          if (parallel && round.length > 1) {
            // song song: mọi agent trong vòng cùng thấy ngữ cảnh tại thời điểm bắt đầu vòng
            const history = this.store.messages(this.key, convId);
            replies = await Promise.all(round.map((a) => runOne(a, history, firstRound, note)));
          } else {
            // lần lượt: người sau thấy câu trả lời của người trước
            for (const a of round) {
              if (ctl.stop) break;
              replies.push(await runOne(a, this.store.messages(this.key, convId), firstRound, note));
            }
          }
          firstRound = false;
          if (conv.type !== 'group') break;

          // vòng tiếp theo: chỉ theo dòng HANDOFF, và chỉ khi cuộc trò chuyện cho tự gọi nhau (Họp)
          const { next, wrap, cut } = nextSpeakers(replies, conv, maxAuto - autoTurns);
          if (cut) this._sys(convId, `Đã đạt giới hạn ${maxAuto} lượt tự động trong vòng này. Nhắn tiếp để các agent tiếp tục.`);
          round = next; note = wrap ? WRAP_NOTE : null;
          if (!wrap) autoTurns += next.length;
        }
        if (ctl.stop) this._sys(convId, 'Đã dừng theo yêu cầu.');
      } finally {
        if (task?.status === 'running') this._setTask(task, { status: 'review' }); // dừng/lỗi giữa chừng
        runs.delete(ctl);
        if (!runs.size) { this.running.delete(convId); this.emit('conv.running', { convId, running: false }); }
      }
      return { spoken };
    };
    if (conv.mode !== 'work') return go();
    // Làm việc: 'worktree' = bản sao riêng, chạy ngay · 'locks' = chung project, chạy song song, khoá theo file (_claim) · 'serial' = lần lượt
    const conc = this.state.settings.modes.work.concurrency ?? 'locks';
    if (this._ensureWorktree(conv, conc) || conc !== 'serial') return go();
    if (this.workBusy++ > 0) { this._sys(convId, 'Đang chờ lượt: một agent khác đang Làm việc trong project (chạy lần lượt để không ghi đè file của nhau).'); if (task) this._setTask(task, { status: 'queued' }); }
    const p = this.workQueue.then(go, go).finally(() => { this.workBusy--; });
    this.workQueue = p.catch(() => {});
    return p;
  }

  // ---------- file agent tạo/sửa (tab File): theo đường dẫn tương đối, nhớ các cuộc trò chuyện đã đụng tới
  // wt = id cuộc trò chuyện nếu file mới chỉ có trong bản sao riêng của cuộc đó (chưa gộp)
  _trackFile(convId, agentId, abs, at = Date.now(), root = this.projectPath, wt = null) {
    const rel = path.relative(root, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return; // shortcut: chỉ file trong project
    const f = (this.state.files[rel] ??= { path: rel, convIds: [], n: 0 });
    Object.assign(f, { agentId, at, n: f.n + 1, wt });
    if (convId && !f.convIds.includes(convId)) f.convIds.push(convId);
    this.emit('file.updated', f);
  }

  // ---------- điều phối Làm việc song song: agent nhận sửa file lúc gọi Write/Edit, giữ tới hết lượt
  _root(conv) { return conv.mode === 'work' && conv.worktree ? conv.worktree.cwd : this.projectPath; }
  locksView() { return [...this.locks.values()]; }
  _locksChanged() { this.emit('locks.updated', this.locksView()); }
  // Trả người đang giữ file (để chặn) hoặc null (đã nhận cho key này)
  _claim(key, conv, agentId, abs) {
    const rel = path.relative(this.projectPath, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null; // ngoài project (vd bản sao riêng): không cần khoá
    const cur = this.locks.get(rel);
    if (cur && cur.key !== key && this.sessions.get(cur.key)?.turn) return cur; // người giữ còn đang trong lượt
    this.claimLog.set(rel, { key, at: Date.now() });
    if (cur?.key !== key) { this.locks.set(rel, { path: rel, key, convId: conv.id, agentId, title: conv.title, at: Date.now() }); this._locksChanged(); }
    return null;
  }
  _release(key) {
    let n = 0; for (const [rel, l] of this.locks) if (l.key === key) { this.locks.delete(rel); n++; }
    if (n) this._locksChanged();
  }

  // ---------- bản sao riêng (git worktree) cho cuộc Làm việc
  _resetWork(conv) { for (const k of new Set([...Object.keys(this.state.sessions), ...this.sessions.keys()])) if (k.startsWith(conv.id + ':') && k.endsWith(':work')) this.resetSession(k); }
  // true nếu cuộc này chạy trong bản sao riêng. Phiên cũ của cuộc bị làm mới vì Claude Code lưu phiên theo thư mục.
  _ensureWorktree(conv, conc) {
    if (conv.worktree && fs.existsSync(conv.worktree.dir)) return true;
    if (conv.worktree) { delete conv.worktree; this._resetWork(conv); }
    if (conc !== 'worktree') return false;
    if (!isGitRepo(this.projectPath)) {
      if (!conv.wtWarned) { conv.wtWarned = true; this.save(); this._sys(conv.id, 'Project chưa dùng git nên không tạo được bản sao riêng: cuộc này chạy chung project, có khoá file để không ghi đè nhau.'); }
      return false;
    }
    try {
      const dir = path.join(this.store.projectDir?.(this.key) ?? path.join(this.store.dir, 'wt'), 'worktrees', conv.id);
      conv.worktree = { ...createWorktree(this.projectPath, dir), changed: 0, createdAt: Date.now() };
    } catch (e) { this._sys(conv.id, `Không tạo được bản sao riêng (${e.message}): cuộc này chạy chung project, có khoá file.`, { kind: 'error' }); return false; }
    this._resetWork(conv);
    this.save(); this.emit('conv.updated', conv);
    this._sys(conv.id, 'Đã tạo bản sao riêng của project cho cuộc này (gồm cả thay đổi chưa commit). Agent sửa file trong bản sao, project chính không đổi cho tới khi bạn bấm "Gộp vào project".');
    return true;
  }
  _wtFiles(convId, merged) {
    for (const [rel, f] of Object.entries(this.state.files)) if (f.wt === convId) {
      if (merged || fs.existsSync(path.join(this.projectPath, rel))) { f.wt = null; this.emit('file.updated', f); } else delete this.state.files[rel];
    }
  }
  mergeWorktree(convId) {
    const conv = this.state.conversations[convId]; if (!conv?.worktree) throw new Error('Cuộc này không có bản sao riêng');
    if (this.running.has(convId)) throw new Error('Agent đang làm việc, đợi xong hoặc bấm Dừng rồi gộp');
    const label = `agent (${conv.title})`.replace(/\s+/g, ' ').slice(0, 60);
    const r = mergeWorktree(conv.worktree, label);
    Object.assign(conv.worktree, { base: r.base, changed: 0 });
    this._wtFiles(convId, true); this.save(); this.emit('conv.updated', conv);
    const list = (a) => a.slice(0, 12).join(', ') + (a.length > 12 ? ` … (+${a.length - 12})` : '');
    const lines = [r.applied.length ? `Đã gộp ${r.applied.length} file vào project: ${list(r.applied)}.` : 'Không có thay đổi mới để gộp.'];
    if (r.conflicts.length) lines.push(`⚠ ${r.conflicts.length} file bị sửa ở cả hai nơi, đã đánh dấu chỗ đụng nhau bằng <<<<<<< trong file, cần sửa tay: ${list(r.conflicts)}.`);
    if (r.kept.length) lines.push(`⚠ Giữ nguyên bản của project cho ${r.kept.length} file (nhị phân hoặc bị xoá ở một bên): ${list(r.kept)}. Bản của agent vẫn còn trong bản sao tới khi bạn bỏ bản sao.`);
    this._sys(convId, lines.join('\n'), r.conflicts.length || r.kept.length ? { kind: 'error' } : {});
    return r;
  }
  discardWorktree(convId) {
    const conv = this.state.conversations[convId]; if (!conv?.worktree) throw new Error('Cuộc này không có bản sao riêng');
    if (this.running.has(convId)) throw new Error('Agent đang làm việc, đợi xong hoặc bấm Dừng');
    removeWorktree(conv.worktree.top, conv.worktree.dir);
    delete conv.worktree; this._resetWork(conv); this._wtFiles(convId, false);
    this.save(); this.emit('conv.updated', conv);
    this._sys(convId, 'Đã bỏ bản sao riêng. Thay đổi chưa gộp đã bị xoá; lượt Làm việc sau dùng bản sao mới (hoặc project chính, tuỳ cài đặt).');
  }

  // ---------- kho file của project: chỉ lưu đường dẫn tương đối; gõ @f: trong ô chat để chèn
  _fileRefsChanged() { this.save(); this.emit('filerefs.updated', this.state.fileRefs); return this.state.fileRefs; }
  addFileRefs(paths) {
    const rels = [].concat(paths ?? []).map((p) => resolveInProject(this.projectPath, p).rel); // kiểm hết trước khi thêm
    for (const rel of rels) if (!this.state.fileRefs.some((r) => r.path === rel)) this.state.fileRefs.push({ path: rel, addedAt: Date.now() });
    return this._fileRefsChanged();
  }
  removeFileRef(rel) { this.state.fileRefs = this.state.fileRefs.filter((r) => r.path !== rel); return this._fileRefsChanged(); }

  // ---------- bộ nhớ: mỗi cuộc trò chuyện có 1 bản tóm tắt (ghi rõ ai làm gì), agent nào được nhắc #[tên] cũng dùng được
  _resolveRefs(text, turn, conv, who = []) {
    const others = Object.values(this.state.conversations).filter((c) => c.id !== conv.id);
    return parseRefs(text).map((title) => {
      const picked = this.state.conversations[turn.refs?.[title]]; // chọn từ gợi ý # thì biết chính xác id
      if (picked && picked.id !== conv.id) return { id: picked.id, title };
      const has = (c) => (who.some((a) => c.agents.includes(a)) ? 1 : 0);
      // gõ tay, trùng tên: ưu tiên cuộc có agent được gọi, rồi cuộc mới nhất
      const hit = others.filter((c) => c.title.trim().toLowerCase() === title.toLowerCase())
        .sort((a, b) => has(b) - has(a) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
      return hit ? { id: hit.id, title } : null;
    }).filter(Boolean);
  }

  // Tóm tắt bằng Haiku, cache tới tin cuối cùng; có tin mới thì tóm lại
  memory(convId) {
    const c = this.state.conversations[convId]; if (!c) throw new Error('Không thấy cuộc trò chuyện');
    const msgs = this.store.messages(this.key, convId).filter((m) => m.role !== 'system');
    const upto = msgs.at(-1)?.id ?? null;
    const cached = this.state.memories[convId];
    if (cached?.upto === upto) return Promise.resolve(cached);
    if (!msgs.length) return Promise.resolve({ text: '(cuộc trò chuyện này chưa có nội dung)', count: 0 });
    this._memP ??= new Map();
    if (!this._memP.has(convId)) this._memP.set(convId, (async () => {
      const line = (m) => (m.role === 'user' ? `Tùng: ${m.text}` : `@${m.agentId}: ${m.text}`);
      let body = msgs.map(line).join('\n\n');
      // shortcut: cuộc rất dài chỉ giữ tin đầu (mục tiêu) + 60k ký tự cuối; cần đủ thì tóm theo từng đoạn rồi gộp
      if (body.length > 60000) body = `${line(msgs[0])}\n\n(… bỏ qua đoạn giữa …)\n\n${body.slice(-60000)}`;
      if (c.minutes) body = `[biên bản đã chốt]\n${c.minutes.text}\n\n${body}`;
      let r = null;
      try { r = await oneShot(MEMORY_PROMPT(c, body), { cwd: this.projectPath }); } catch { /* dùng bản dự phòng */ }
      if (!r?.text) return { text: c.minutes?.text ?? msgs.slice(-3).map(line).join('\n\n').slice(-2500), count: msgs.length }; // không cache, lần sau thử tóm lại
      const mem = { upto, count: msgs.length, text: r.text, cost: r.cost, at: Date.now() };
      this.state.memories[convId] = mem; this.save();
      return mem;
    })().finally(() => this._memP.delete(convId)));
    return this._memP.get(convId);
  }

  // ---------- nhóm cuộc trò chuyện (tab Home): tên + biểu tượng, gập/mở; xoá nhóm thì cuộc trò chuyện về "Chưa xếp nhóm"
  _groupsChanged() { this.save(); this.emit('groups.updated', Object.values(this.state.convGroups)); }
  _groupFields(patch) {
    const out = {};
    if ('name' in patch) { out.name = String(patch.name ?? '').trim().slice(0, 40); if (!out.name) throw new Error('Tên nhóm không được trống'); }
    if ('icon' in patch) out.icon = [...new Intl.Segmenter().segment(String(patch.icon ?? '').trim())][0]?.segment || '📁'; // đúng 1 ký tự hiển thị (emoji ghép như 👨‍💻 vẫn nguyên)
    if ('collapsed' in patch) out.collapsed = !!patch.collapsed;
    return out;
  }
  createGroup({ name, icon = '📁' }) {
    const g = { id: uid(), name: '', icon: '📁', collapsed: false, createdAt: Date.now(), ...this._groupFields({ name, icon }) };
    this.state.convGroups[g.id] = g; this._groupsChanged();
    return g;
  }
  updateGroup(id, patch) {
    const g = this.state.convGroups[id]; if (!g) throw new Error('Không thấy nhóm');
    Object.assign(g, this._groupFields(patch)); this._groupsChanged();
    return g;
  }
  deleteGroup(id) {
    if (!this.state.convGroups[id]) throw new Error('Không thấy nhóm');
    delete this.state.convGroups[id];
    for (const c of Object.values(this.state.conversations)) if (c.groupId === id) { c.groupId = null; this.emit('conv.updated', c); }
    this._groupsChanged();
  }

  // ---------- phòng ban: mặc định theo roster (agent-roster.md), đổi bằng agents[id].dept. Mỗi phòng có 1 cuộc nhắn tin chung.
  deptOf(a) { return this.state.agents[a.id]?.dept ?? a.group ?? 'Chưa phân nhóm'; }
  deptMembers(name) { return (this.getScan()?.agents ?? []).filter((a) => !a.error && !this.state.agents[a.id]?.hidden && this.deptOf(a) === name).map((a) => a.id); }
  deptNames() { return [...new Set([...Object.keys(this.state.depts), ...(this.getScan()?.agents ?? []).map((a) => this.deptOf(a))])]; }
  _deptsChanged() { this.save(); this.emit('depts.updated', this.deptsView()); }
  // Phòng dùng chung cả studio, cuộc nhắn tin của phòng riêng từng project: tìm theo id phòng (convId: dữ liệu cũ)
  _deptConv(meta) { return meta ? this.state.conversations[meta.convId] ?? Object.values(this.state.conversations).find((c) => meta.id && c.deptId === meta.id) ?? null : null; }
  deptsView() { return Object.fromEntries(Object.entries(this.state.depts).map(([n, m]) => [n, { ...m, convId: this._deptConv(m)?.id ?? null }])); }
  _deptName(name) { const n = String(name ?? '').trim().slice(0, 40); if (!n) throw new Error('Tên phòng ban không được trống'); return n; }
  createDept({ name, icon = '🏢' }) {
    name = this._deptName(name);
    if (this.deptNames().includes(name)) throw new Error(`Đã có phòng ${name}`);
    this.state.depts[name] = { icon: this._groupFields({ icon }).icon, createdAt: Date.now() };
    this._deptsChanged();
    return { name, ...this.state.depts[name] };
  }
  // Xếp agent vào phòng (phòng chưa có thì tạo). Về đúng phòng roster thì xoá override.
  assignDept(agentIds, name) {
    name = this._deptName(name);
    const scan = this.getScan()?.agents ?? []; const old = new Set();
    const unknown = agentIds.filter((id) => !scan.some((a) => a.id === id));
    if (unknown.length) throw new Error(`Không thấy agent ${unknown.join(', ')}`);
    if (!this.deptNames().includes(name)) this.state.depts[name] = { icon: '🏢', createdAt: Date.now() };
    for (const id of agentIds) {
      const a = scan.find((x) => x.id === id); old.add(this.deptOf(a));
      const o = { ...(this.state.agents[id] ?? {}) };
      if (name === a.group) delete o.dept; else o.dept = name;
      this.state.agents[id] = o; this.emit('agent.updated', { agentId: id, override: o });
    }
    this._deptsChanged();
    for (const d of [...old, name]) this._syncDeptConv(d);
    return { name, members: this.deptMembers(name) };
  }
  updateDept(name, { name: newName, icon } = {}) {
    if (!this.deptNames().includes(name)) throw new Error(`Không thấy phòng ${name}`);
    const meta = this.state.depts[name] ?? { icon: '🏢', createdAt: Date.now() };
    if (icon != null) meta.icon = this._groupFields({ icon }).icon;
    newName = newName == null ? name : this._deptName(newName);
    if (newName !== name) {
      if (this.deptNames().includes(newName)) throw new Error(`Đã có phòng ${newName}`);
      for (const a of this.getScan()?.agents ?? []) if (this.deptOf(a) === name) {
        const o = { ...(this.state.agents[a.id] ?? {}), dept: newName }; this.state.agents[a.id] = o; this.emit('agent.updated', { agentId: a.id, override: o });
      }
      delete this.state.depts[name];
      const hg = this.state.settings.hiddenGroups ?? [];
      if (hg.includes(name)) { this.state.settings.hiddenGroups = hg.map((g) => (g === name ? newName : g)); this.emit('project.settings', this.state.settings); }
    }
    this.state.depts[newName] = meta; this._deptsChanged();
    const c = this._deptConv(meta); if (c) this.updateConversation(c.id, { title: `${meta.icon} Phòng ${newName}` });
    return { name: newName, ...meta };
  }
  // Xoá phòng: thành viên về phòng theo roster; cuộc nhắn tin của phòng giữ lại như cuộc nhóm thường
  deleteDept(name) {
    for (const a of this.getScan()?.agents ?? []) if (this.state.agents[a.id]?.dept === name) {
      const o = { ...this.state.agents[a.id] }; delete o.dept; this.state.agents[a.id] = o; this.emit('agent.updated', { agentId: a.id, override: o });
    }
    delete this.state.depts[name]; this._deptsChanged();
    for (const d of this.deptNames()) this._syncDeptConv(d);
  }
  // Mở (hoặc tạo) cuộc nhắn tin của phòng, thành viên luôn khớp danh sách phòng hiện tại
  deptChat(name) {
    const members = this.deptMembers(name);
    if (!members.length) throw new Error(`Phòng ${name} chưa có ai`);
    const meta = this.state.depts[name] ??= { icon: '🏢', createdAt: Date.now() };
    if (this._deptConv(meta)) return this._syncDeptConv(name);
    const conv = this.createConversation({ title: `${meta.icon} Phòng ${name}`, agents: members });
    conv.deptId = meta.id ??= uid(); this._deptsChanged();
    return conv;
  }
  _syncDeptConv(name) {
    const c = this._deptConv(this.state.depts[name]); if (!c) return null;
    const members = this.deptMembers(name);
    return members.length && members.join() !== c.agents.join() ? this.updateConversation(c.id, { agents: members }) : c;
  }

  // ---------- công việc (task): mỗi task chạy trong cuộc trò chuyện Làm việc riêng với người nhận việc
  _agentIds() { return (this.getScan()?.agents ?? []).map((a) => a.id); }
  _setTask(t, patch) { Object.assign(t, patch, { updatedAt: Date.now() }); this.save(); this.emit('task.updated', t); return t; }

  createTask({ title, owner, brief = '', acceptance = '', context = '', parent = null, fromMinutes = null }) {
    if (!this._agentIds().includes(owner)) throw new Error('Không thấy agent ' + owner);
    title = (title || brief || 'Việc mới').trim().slice(0, 120);
    const id = uid(); const p = parent ? this.state.tasks[parent] : null;
    const conv = this.createConversation({ title, agents: [owner], mode: 'work', taskId: id });
    const t = { id, title, owner, brief, acceptance, context, parent, depth: p ? p.depth + 1 : 0, status: 'todo', convId: conv.id, result: null, cost: 0, createdAt: Date.now(), updatedAt: Date.now() };
    this.state.tasks[id] = t;
    const src = fromMinutes && this.state.conversations[fromMinutes.convId];
    const item = src?.minutes?.tasks?.[fromMinutes.index];
    if (item) { item.taskId = id; this.emit('conv.updated', src); }
    this.save(); this.emit('task.updated', t);
    return t;
  }
  updateTask(id, patch) {
    const t = this.state.tasks[id]; if (!t) throw new Error('Không thấy task');
    return this._setTask(t, Object.fromEntries(Object.entries(patch).filter(([k]) => ['title', 'status', 'brief', 'acceptance'].includes(k))));
  }
  _taskBrief(t) {
    return [`VIỆC: ${t.title}`, t.brief && t.brief !== t.title && `YÊU CẦU: ${t.brief}`, t.acceptance && `XONG KHI: ${t.acceptance}`,
      t.context && `BỐI CẢNH:\n${t.context.slice(0, 2000)}`,
      'Cần người khác làm tiếp thì thêm dòng "HANDOFF: @tên — việc", app sẽ giao cho họ kèm kết quả của bạn.'].filter(Boolean).join('\n');
  }
  // Task chạy qua send(): chung hàng chờ Làm việc với chat tay
  async runTask(id, { force = false } = {}) {
    const t = this.state.tasks[id]; if (!t) throw new Error('Không thấy task');
    try { const r = await this.send({ convId: t.convId, text: this._taskBrief(t), force }); if (r?.blocked) this._setTask(t, { status: 'todo' }); return r; }
    catch (e) { this._setTask(t, { status: 'todo' }); throw e; } // không chạy được (vd cuộc trò chuyện đang bận)
  }
  // Sau mỗi câu trả lời trong cuộc trò chuyện của task: cập nhật trạng thái; xong + HANDOFF → giao tiếp (tối đa TASK_CHAIN bước)
  _taskReply(conv, t, msg) {
    const done = parseStatus(msg.text) === 'done';
    this._setTask(t, { status: done ? 'done' : 'review', result: msg.text, cost: t.cost + (msg.cost ?? 0) });
    if (!done) return;
    const h = parseHandoff(msg.text, { agents: this._agentIds() }, t.owner);
    for (const a of h.to) {
      const child = this.createTask({ title: h.ask || `Tiếp nối: ${t.title}`, owner: a, brief: h.ask, context: `KẾT QUẢ CỦA @${t.owner} (việc "${t.title}"):\n${msg.text}`, parent: t.id });
      if (child.depth > TASK_CHAIN) { this._sys(conv.id, `Đã tạo việc cho @${a} nhưng chưa chạy (quá ${TASK_CHAIN} bước tự động): ${child.title}`); continue; }
      this._sys(conv.id, `Đã giao tiếp cho @${a}: ${child.title}`);
      this.runTask(child.id).catch((e) => this._sys(child.convId, `Không chạy được: ${e.message}`, { kind: 'error' }));
    }
  }

  async stop(convId) {
    for (const ctl of this.running.get(convId) ?? []) ctl.stop = true;
    for (const [k, s] of this.sessions) if (k.startsWith(convId + ':')) await s.stop();
  }

  // Gỡ agent khỏi mọi cuộc trò chuyện và đóng phiên của nó. Trả về danh sách cuộc trò chuyện bị ảnh hưởng.
  removeAgent(agentId) {
    const affected = [];
    for (const [k, s] of this.sessions) if (k.split(':')[1] === agentId) { s.close(); this.sessions.delete(k); }
    for (const k of Object.keys(this.state.sessions)) if (k.split(':')[1] === agentId) delete this.state.sessions[k];
    for (const conv of Object.values(this.state.conversations)) {
      if (!conv.agents.includes(agentId)) continue;
      affected.push(conv.title);
      this.updateConversation(conv.id, { agents: conv.agents.filter((a) => a !== agentId) });
      this._sys(conv.id, `@${agentId} đã bị xoá khỏi studio và được gỡ khỏi cuộc trò chuyện này.`);
    }
    this.save();
    return affected;
  }

  // Làm mới phiên: lượt sau mở phiên mới (system prompt được SDK ghi lại ở lượt đầu nên đổi cấu hình cần phiên mới).
  // Giữ totals để chi phí cuộc trò chuyện không bị mất.
  resetSession(key) {
    const live = this.sessions.get(key);
    if (live?.turn) throw new Error('Agent đang trả lời — đợi xong hoặc bấm Dừng');
    live?.close(); this.sessions.delete(key);
    const { totals } = this.state.sessions[key] ?? {};
    if (totals) this.state.sessions[key] = { totals }; else delete this.state.sessions[key];
    this.save();
    return this.sessionsView();
  }

  // Đổi nguồn cấu hình: mọi phiên phải mở lại; chat và bộ nhớ giữ nguyên
  resetAllSessions() {
    if (this.running.size) throw new Error('Có agent đang trả lời: đợi xong hoặc bấm Dừng rồi đổi');
    for (const k of new Set([...Object.keys(this.state.sessions), ...this.sessions.keys()])) this.resetSession(k);
    this.emit('sessions.updated', this.sessionsView());
  }
  decide(approvalId, decision) { for (const s of this.sessions.values()) s.decide(approvalId, decision); }
  pendingApprovals() {
    const out = [];
    for (const s of this.sessions.values()) for (const a of s.approvals.values()) { const { finish, ...rest } = a; out.push({ ...rest, convId: s.key.split(':')[0] }); }
    return out;
  }
  // Áp chế độ duyệt nghiêm ngặt ngay cho phiên đang mở
  setStrict(v) { for (const s of this.sessions.values()) s.strict = v; }
  setAuto(v) { for (const s of this.sessions.values()) s.auto = v; }
  closeAll() { for (const s of this.sessions.values()) s.close(); this.sessions.clear(); }
  // Project bị xoá: dừng mọi lượt, ngắt khỏi kho dữ liệu và UI để lượt đang dở không ghi lại dữ liệu vừa xoá
  dispose() {
    const last = { ...this.state };
    this.disposed = true; this.emit = () => {};
    this.store = { dir: this.store.dir, project: () => last, saveProject() {}, appendMessage() {}, messages: () => [], logEvent() {} };
    for (const runs of this.running.values()) for (const ctl of runs) ctl.stop = true;
    this.closeAll();
  }
}
