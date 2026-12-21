// Lưu trữ đơn giản bằng file JSON/JSONL (không cần native module).
// Có interface rõ ràng để sau này đổi sang SQLite mà không đụng phần còn lại.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { makeKey, newProjectId, splitKey } from './projects.mjs';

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

// Phần dùng chung cho mọi project của studio; còn lại (chat, việc, file, bộ nhớ, phiên…) riêng từng project
const STUDIO_FIELDS = ['settings', 'agents', 'profiles', 'depts'];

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
  // [{ path, name (tên folder), openedAt, displayName?, favorite? }]: yêu thích trước, rồi mới mở gần nhất
  recent() { return this._read(path.join(this.dir, 'recent.json'), []).sort((a, b) => !!b.favorite - !!a.favorite || b.openedAt.localeCompare(a.openedAt)); }
  _saveRecent(list) {
    const f = path.join(this.dir, 'recent.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(list, null, 2));
    fs.renameSync(f + '.tmp', f);
  }
  touchRecent(p) {
    const all = this.recent();
    const list = [{ ...all.find((x) => x.path === p), path: p, name: path.basename(p), openedAt: new Date().toISOString() }, ...all.filter((x) => x.path !== p)];
    let n = 0;
    this._saveRecent(list.filter((x) => x.favorite || ++n <= 20)); // giới hạn 20 chỉ tính mục không yêu thích
  }
  updateRecent(p, { displayName, favorite }) {
    this._saveRecent(this.recent().map((x) => (x.path !== p ? x : {
      ...x, ...(displayName !== undefined && { displayName: displayName.trim() || undefined }), ...(favorite !== undefined && { favorite: !!favorite }),
    })));
  }
  removeRecent(p) { this._saveRecent(this.recent().filter((x) => x.path !== p)); }
  studioName(p) { return this.recent().find((x) => x.path === p)?.displayName ?? path.basename(p); }

  // ---- project state
  projectDir(p) { return path.join(this.dir, 'projects', crypto.createHash('sha1').update(p).digest('hex').slice(0, 12)); }
  project(p) {
    if (!this.projects.has(p)) {
      const { studio, id } = splitKey(p);
      const st = this._read(path.join(this.projectDir(p), 'state.json'), {});
      const s = {
        path: p,
        projects: st.projects ?? [],            // chỉ ở studio: [{ id, path, name?, addedAt, ownConfig? }] project được link
        mainRemoved: st.mainRemoved ?? false,   // chỉ ở studio: đã xoá project chính (chính folder studio)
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
      };
      if (id) for (const k of STUDIO_FIELDS) Object.defineProperty(s, k, { enumerable: true, get: () => this.project(studio)[k], set: (v) => { this.project(studio)[k] = v; } });
      this.projects.set(p, s);
    }
    return this.projects.get(p);
  }
  saveProject(p) {
    const s = this.project(p); const { studio, id } = splitKey(p);
    if (id) this.saveProject(studio);
    this._writeSoon('state:' + p, path.join(this.projectDir(p), 'state.json'), () => ({
      ...(id ? {} : { settings: s.settings, agents: s.agents, profiles: s.profiles, depts: s.depts, projects: s.projects, mainRemoved: s.mainRemoved }),
      conversations: s.conversations, sessions: s.sessions, tasks: s.tasks, convGroups: s.convGroups, memories: s.memories, files: s.files, fileRefs: s.fileRefs,
    }));
  }
  // ---- project trong studio. Luôn có ít nhất một project: hết project được link thì project chính hiện lại (trống)
  listProjects(studio) {
    const s = this.project(studio);
    const linked = s.projects.map((x) => ({ ...x, key: makeKey(studio, x.id), name: x.name || path.basename(x.path) }));
    return s.mainRemoved && linked.length ? linked : [{ id: null, key: studio, path: studio, name: path.basename(studio), main: true }, ...linked];
  }
  linkProject(studio, p) {
    const s = this.project(studio);
    if (p === studio) s.mainRemoved = false;
    else if (!s.projects.some((x) => x.path === p)) s.projects.push({ id: newProjectId(), path: p, addedAt: Date.now() });
    this.saveProject(studio);
    return this.listProjects(studio).find((x) => x.path === p);
  }
  renameProject(key, name) {
    const { studio, id } = splitKey(key); const x = this.project(studio).projects.find((y) => y.id === id);
    if (!x) throw new Error('Không thấy project');
    x.name = String(name ?? '').trim().slice(0, 60) || undefined; this.saveProject(studio);
  }
  setOwnConfig(key, on) {
    const { studio, id } = splitKey(key); const x = this.project(studio).projects.find((y) => y.id === id);
    if (!x) throw new Error('Không thấy project');
    x.ownConfig = !!on; this.saveProject(studio);
  }
  // Xoá sạch dữ liệu app của một project (chat, việc, nhật ký, bản sao riêng) và bỏ khỏi studio. Phần chung của studio giữ nguyên.
  removeProject(key) {
    const { studio, id } = splitKey(key); const s = this.project(studio);
    if (id) { s.projects = s.projects.filter((x) => x.id !== id); delete s.profiles['__project:' + id]; }
    else s.mainRemoved = true;
    this._drop(key);
    if (!id) { // state.json của project chính còn chứa phần chung: ghi lại phần đó
      const shared = Object.fromEntries([...STUDIO_FIELDS, 'projects', 'mainRemoved'].map((k) => [k, s[k]]));
      Object.assign(this.project(studio), shared, { files: {} });
    }
    this.saveProject(studio); this.flush(); // ghi ngay: app tắt đột ngột cũng không làm project đã xoá sống lại
  }
  removeStudio(studio) { this._drop(studio); this.removeRecent(studio); }
  _drop(key) {
    clearTimeout(this.timers.get('state:' + key)); this.timers.delete('state:' + key); this.writers.delete('state:' + key);
    this.projects.delete(key);
    fs.rmSync(this.projectDir(key), { recursive: true, force: true });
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
