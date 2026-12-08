// Lưu trữ đơn giản bằng file JSON/JSONL (không cần native module).
// Có interface rõ ràng để sau này đổi sang SQLite mà không đụng phần còn lại.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_SETTINGS = {
  modes: {
    discuss: { model: 'sonnet', effort: 'low', applyToAllAgents: true, lite: 'ultra', condensed: false }, // lite: false | true | 'ultra'
    work: { model: null, effort: 'medium', session: 'noConnectors', concurrency: 'locks' }, // session: 'full' | 'noConnectors' | 'project' · concurrency: 'serial' | 'locks' | 'worktree'
  },
  reply: { length: 'short' }, // short | normal — độ dài trả lời mặc định của agent
  strictApproval: false,
  autoApprove: 'off', // off | edits | all — tự cho phép thao tác mà không vào Hộp duyệt
  budget: { pauseAtFiveHourPct: 80, warnGroupSize: 3, maxAutoTurnsPerRound: 4 },
  hiddenGroups: [],
};

const deepMerge = (a, b) => {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b ?? a;
  const out = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(a?.[k], v) : v;
  return out;
};

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    fs.mkdirSync(this.dir, { recursive: true });
    this.projects = new Map();
    this.timers = new Map();
    this.writers = new Map();
  }
  _read(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
  _writeSoon(key, file, getData) {
    clearTimeout(this.timers.get(key));
    const write = () => {
      this.timers.delete(key);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(getData(), null, 2));
      fs.renameSync(file + '.tmp', file);
    };
    this.timers.set(key, setTimeout(write, 150));
    this.writers.set(key, write);
  }
  // Ghi ngay mọi thay đổi đang chờ (gọi trước khi tắt server để không mất dữ liệu)
  flush() { for (const [key, t] of this.timers) { clearTimeout(t); this.writers.get(key)(); } }

  // ---- recent projects
  recent() { return this._read(path.join(this.dir, 'recent.json'), []); }
  touchRecent(p) {
    const list = this.recent().filter((x) => x.path !== p);
    list.unshift({ path: p, name: path.basename(p), openedAt: new Date().toISOString() });
    fs.writeFileSync(path.join(this.dir, 'recent.json'), JSON.stringify(list.slice(0, 20), null, 2));
  }

  // ---- project state
  projectDir(p) { return path.join(this.dir, 'projects', crypto.createHash('sha1').update(p).digest('hex').slice(0, 12)); }
  project(p) {
    if (!this.projects.has(p)) {
      const st = this._read(path.join(this.projectDir(p), 'state.json'), {});
      this.projects.set(p, {
        path: p,
        settings: deepMerge(DEFAULT_SETTINGS, st.settings ?? {}),
        agents: st.agents ?? {},          // overrides của app: avatar, displayName, hidden, model, effort
        profiles: st.profiles ?? {},      // giới thiệu do Claude tóm tắt, cache theo hash file
        conversations: st.conversations ?? {},
        sessions: st.sessions ?? {},      // key -> { sessionId, lastActive, model, effort }
        tasks: st.tasks ?? {},            // id -> { title, owner, brief, acceptance, status, convId, result, cost, parent, depth }
        convGroups: st.convGroups ?? {},  // id -> { name, icon, collapsed, createdAt }: nhóm cuộc trò chuyện ở tab Home
        depts: st.depts ?? {},            // tên phòng ban -> { icon, createdAt, convId }; agent thuộc phòng theo agents[id].dept, mặc định theo roster
        memories: st.memories ?? {},
        fileRefs: st.fileRefs ?? [],      // [{ path, addedAt }]: kho file (chỉ tham chiếu) để chèn bằng @f:
        files: st.files ?? null,          // đường dẫn tương đối -> { path, convIds, agentId, at, n }: file agent tạo/sửa; null = chưa quét nhật ký cũ      // convId -> { upto, count, text, cost, at }: bộ nhớ tóm tắt để nhắc lại bằng #[tên]
      });
    }
    return this.projects.get(p);
  }
  saveProject(p) {
    const s = this.project(p);
    this._writeSoon('state:' + p, path.join(this.projectDir(p), 'state.json'), () => ({
      settings: s.settings, agents: s.agents, profiles: s.profiles, conversations: s.conversations, sessions: s.sessions, tasks: s.tasks, convGroups: s.convGroups, depts: s.depts, memories: s.memories, files: s.files, fileRefs: s.fileRefs,
    }));
  }
  updateSettings(p, patch) { const s = this.project(p); s.settings = deepMerge(s.settings, patch); this.saveProject(p); return s.settings; }
  updateAgent(p, name, patch) {
    const s = this.project(p);
    const cur = { ...(s.agents[name] ?? {}), ...patch };
    for (const k of Object.keys(cur)) if (cur[k] === null || cur[k] === '') delete cur[k];
    s.agents[name] = cur; this.saveProject(p); return cur;
  }

  // ---- messages (JSONL theo cuộc trò chuyện)
  msgFile(p, convId) { return path.join(this.projectDir(p), 'messages', convId + '.jsonl'); }
  appendMessage(p, convId, msg) {
    const f = this.msgFile(p, convId);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, JSON.stringify(msg) + '\n');
  }
  messages(p, convId) {
    try {
      return fs.readFileSync(this.msgFile(p, convId), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch { return []; }
  }

  // ---- nhật ký sự kiện (mọi event của mọi phiên)
  logEvent(p, ev) {
    const f = path.join(this.projectDir(p), 'events', new Date().toISOString().slice(0, 10) + '.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, JSON.stringify({ ts: Date.now(), ...ev }) + '\n');
  }
}
