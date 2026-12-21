// Server lõi AgentsStudio: WebSocket RPC + sự kiện. Chạy được độc lập: `node server/index.mjs`.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';
import { deleteSession } from '@anthropic-ai/claude-agent-sdk';
import { makeKey, memoryDir, memoryRoot, mergeScan, ownConfig, splitKey, trashBlock } from './projects.mjs';
import { removeWorktree } from './worktree.mjs';
import { Store } from './store.mjs';
import { scanProject, watchProject } from './scanner.mjs';
import { staticHealth, fullHealth } from './health.mjs';
import { loginConnector, logoutConnector } from './connectors.mjs';
import { isTrusted, trustBlocked, trustFolder, trustRoot } from './trust.mjs';
import { UsageMonitor } from './usage.mjs';
import { ProjectOrchestrator } from './orchestrator.mjs';
import { oneShot } from './runtime.mjs';
import { readProjectFile, sessionIdsFromEvents } from './files.mjs';

const TOKEN = process.env.STUDIO_TOKEN || 'dev';
const DATA_DIR = process.env.STUDIO_DATA_DIR || path.join(os.homedir(), '.agents-studio');
const store = new Store(path.join(DATA_DIR, 'studio-data'));
const usage = new UsageMonitor();
const studios = new Map();  // đường dẫn studio -> { scan, health, models, unwatch, summaryJob, lastList }: phần dùng chung
const projects = new Map(); // khoá project (xem projects.mjs) -> { studio, st, orch }
const clients = new Set();  // { ws, projects:Set(khoá), studios:Set }

function broadcast(key, event, data) {
  const msg = JSON.stringify({ event, project: key, data });
  for (const c of clients) if (!key || c.projects.has(key)) c.ws.send(msg);
}
// Phần chung của studio đổi: báo mọi project đang mở của studio đó
const openKeys = (studio) => [...projects].filter(([, pr]) => pr.studio === studio).map(([k]) => k);
const broadcastStudio = (studio, event, data) => { for (const k of openKeys(studio)) broadcast(k, event, data); };
usage.on('update', (plan) => broadcast(null, 'usage.plan', plan));

function resolveDir(p) {
  const dir = path.resolve(p);
  if (!fs.existsSync(dir)) throw new Error('Không tìm thấy folder: ' + dir);
  return dir;
}
function touchRecent(p) {
  store.touchRecent(resolveDir(p));
  return recentChanged();
}
// Báo mọi cửa sổ: trang home cập nhật danh sách, studio đang mở (nếu có) cập nhật tên
function recentChanged(p) {
  const list = store.recent();
  broadcast(null, 'recent.updated', list);
  if (p) broadcastStudio(path.resolve(p), 'project.renamed', store.studioName(p));
  return list;
}

// Danh sách project cho thanh chuyển nhanh, kèm số cuộc đang chạy và số yêu cầu chờ duyệt của project ở nền
const projectList = (studio) => store.listProjects(studio).map((x) => {
  const orch = projects.get(x.key)?.orch;
  return { ...x, missing: !fs.existsSync(x.path), running: orch?.running.size ?? 0, approvals: orch?.pendingApprovals().length ?? 0 };
});
function projectsChanged(studio) {
  const list = projectList(studio); const json = JSON.stringify(list); const st = studios.get(studio);
  if (st) { if (st.lastList === json) return list; st.lastList = json; }
  const msg = JSON.stringify({ event: 'studio.projects', data: { studio, projects: list } });
  for (const c of clients) if (c.studios.has(studio)) c.ws.send(msg);
  return list;
}

function getStudio(studio) {
  let st = studios.get(studio);
  if (!st) {
    resolveDir(studio);
    st = { scan: scanProject(studio), health: staticHealth(studio), models: [], logins: new Map() };
    st.rescan = () => { st.scan = scanProject(studio); for (const k of openKeys(studio)) { projects.get(k).refresh(); broadcast(k, 'project.scanned', projectView(k)); } };
    st.unwatch = watchProject(studio, st.rescan);
    studios.set(studio, st);
  }
  return st;
}

function getProject(p) {
  const { studio, id } = splitKey(p); const key = id ? makeKey(studio, id) : studio;
  let pr = projects.get(key);
  if (!pr) {
    const st = getStudio(studio);
    const entry = id ? store.listProjects(studio).find((x) => x.id === id) : { path: studio };
    if (!entry) throw new Error('Project này đã bị xoá khỏi studio');
    const useOwn = () => !!id && !!store.project(studio).projects.find((x) => x.id === id)?.ownConfig;
    // scan = đội của studio, cộng .claude riêng của project nếu bật
    pr = { studio, st, refresh() {
      this.scan = useOwn() ? mergeScan(st.scan, entry.path) : st.scan;
      if (useOwn()) this.unwatch ??= watchProject(entry.path, () => { this.refresh(); broadcast(key, 'project.scanned', projectView(key)); });
      else { this.unwatch?.(); this.unwatch = null; }
    } };
    resolveDir(entry.path); pr.refresh();
    pr.orch = new ProjectOrchestrator({
      projectPath: resolveDir(entry.path), key, studioPath: studio, memDir: id ? memoryDir(studio, entry) : null,
      own: useOwn, store, usage, getScan: () => pr.scan, rescan: st.rescan,
      emit: (ev, d) => {
        if (['agent.updated', 'agent.profile', 'project.settings'].includes(ev)) broadcastStudio(studio, ev, d); // phần chung của studio
        else if (ev === 'depts.updated') for (const k of openKeys(studio)) broadcast(k, ev, projects.get(k).orch.deptsView());
        else broadcast(key, ev, d);
        if (['conv.running', 'approval.new', 'approval.resolved'].includes(ev)) projectsChanged(studio);
      },
    });
    projects.set(key, pr);
  }
  return [key, pr];
}

function projectView(key) {
  const { studio, st: stu, orch, scan } = projects.get(key); const st = store.project(key);
  const agents = scan.agents.map(({ body, ...a }) => ({ ...a, bodyPreview: body?.slice(0, 1200) ?? '', bodyChars: body?.length ?? 0, override: st.agents[a.id] ?? {}, profile: st.profiles[a.id]?.hash === a.hash ? st.profiles[a.id] : null }));
  return { path: key, root: orch.projectPath, studio, name: store.studioName(studio), agents, skills: scan.skills, hasClaudeMd: stu.scan.hasClaudeMd, settings: st.settings, health: stu.health, models: stu.models, logins: loginsView(stu), conversations: Object.values(st.conversations).sort((a, b) => b.updatedAt - a.updatedAt), sessions: orch.sessionsView(), tasks: Object.values(st.tasks), convGroups: Object.values(st.convGroups), depts: orch.deptsView(), files: Object.values(st.files ?? {}), fileRefs: st.fileRefs, locks: orch.locksView(), approvals: orch.pendingApprovals(), plan: usage.plan };
}

// Connector đang đăng nhập: tên -> { status: 'starting' | 'waiting' | 'error', url, error }
const loginsView = (st) => Object.fromEntries([...st.logins].map(([k, { job, ...v }]) => [k, v]));
function setLogin(studio, name, v) {
  const st = getStudio(studio);
  if (v) st.logins.set(name, { ...st.logins.get(name), ...v }); else st.logins.delete(name);
  broadcastStudio(studio, 'connectors.login', loginsView(st));
}
function setConnector(studio, name, status) {
  const st = getStudio(studio);
  st.health = { ...st.health, mcp: (st.health.mcp ?? []).map((x) => (x.name === name ? { ...x, status, error: null } : x)) };
  broadcastStudio(studio, 'health.updated', { health: st.health, models: st.models });
}
// Chỉ nhận connector có trong danh sách đã kiểm tra của studio
function knownConnector(project, name) {
  const [, { st, studio }] = getProject(project);
  if (!st.health.mcp?.some((x) => x.name === name)) throw new Error('Không thấy connector này. Bấm "Kiểm tra lại".');
  return { st, studio };
}

// Folder xét trust luôn lấy từ project đang mở, không nhận đường dẫn tuỳ ý từ giao diện
function trustInfo(project, which) {
  const [, pr] = getProject(project); const dir = which === 'project' ? pr.orch.projectPath : pr.studio; const root = trustRoot(dir);
  let mcp = []; try { mcp = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8')).mcpServers ?? {}); } catch { /* không có */ }
  const { hooks = [], allow = [] } = ownConfig(dir) ?? {};
  return { dir, path: root, wider: root !== fs.realpathSync(dir), trusted: isTrusted(dir) === true, blocked: trustBlocked(dir), hooks, allow, mcp };
}

async function runHealth(studio) {
  const st = getStudio(studio);
  broadcastStudio(studio, 'health.checking', true);
  try {
    st.health = await fullHealth(studio);
    if (st.health.models?.length) st.models = st.health.models;
    if (st.health.usage) usage.fromUsageApi(st.health.usage);
  } catch (e) { st.health = { ...staticHealth(studio), issues: [{ level: 'error', text: 'Kiểm tra thất bại: ' + e.message }] }; }
  broadcastStudio(studio, 'health.updated', { health: st.health, models: st.models });
  return st.health;
}

// Xoá toàn bộ dữ liệu của một project: chat, việc, nhật ký, bản sao riêng, bộ nhớ agent, bản ghi phiên của Claude Code.
// Không đụng folder code (UI chuyển vào Thùng rác riêng nếu bạn chọn).
async function wipeProject(entry, studio) {
  const { key, id } = entry; const state = store.project(key);
  projects.get(key)?.orch.dispose(); projects.get(key)?.unwatch?.(); projects.delete(key);
  const sessionIds = [...new Set([...Object.values(state.sessions).map((x) => x.sessionId).filter(Boolean), ...sessionIdsFromEvents(path.join(store.projectDir(key), 'events'))])];
  for (const c of Object.values(state.conversations)) if (c.worktree) removeWorktree(c.worktree.top, c.worktree.dir);
  store.removeProject(key);
  await new Promise((r) => setTimeout(r, 500)); // chờ tiến trình Claude vừa ngắt ghi nốt
  if (id) fs.rmSync(memoryDir(studio, entry), { recursive: true, force: true });
  await Promise.allSettled(sessionIds.map((x) => deleteSession(x)));
  broadcast(key, 'project.deleted', { key });
}

async function summarizeAgent(pp, pr, agentId) {
  const a = pr.scan.agents.find((x) => x.id === agentId); if (!a) throw new Error('Không thấy agent ' + agentId);
  const prompt = `Đây là file định nghĩa một AI agent trong dự án. Viết phần giới thiệu ngắn bằng tiếng Việt như hồ sơ nhân viên, dạng markdown, gồm đúng 3 mục:\n**Giới thiệu** (1-2 câu), **Chức năng chính** (3-5 gạch đầu dòng), **Nên giao khi** (2-3 gạch đầu dòng). Không thêm gì khác.\n\n---\nname: ${a.id}\ndescription: ${a.description}\ntools: ${a.tools.join(', ')}\n---\n${a.body.slice(0, 12000)}`;
  const r = await oneShot(prompt, { cwd: pr.studio });
  if (!r.text) throw new Error('Claude không trả về nội dung');
  const st = store.project(pp); st.profiles[agentId] = { hash: a.hash, text: r.text, cost: r.cost, at: Date.now() }; store.saveProject(pp);
  broadcastStudio(pr.studio, 'agent.profile', { agentId, profile: st.profiles[agentId] });
  return st.profiles[agentId];
}

const methods = {
  'app.recent': () => store.recent(),
  // Trang home gọi trước khi mở cửa sổ: cửa sổ đã mở sẵn chỉ được đưa lên trước, không gọi project.open
  'recent.touch': ({ path: p }) => touchRecent(p),
  'recent.update': ({ path: p, patch }) => { store.updateRecent(p, patch); return recentChanged(p); },
  'recent.remove': ({ path: p }) => { store.removeRecent(p); return recentChanged(p); }, // chỉ bỏ khỏi danh sách, dữ liệu studio giữ nguyên
  'app.plan': () => usage.plan,
  // ---- studio và các project của nó
  'studio.projects': ({ studio }, client) => { const s = resolveDir(studio); getStudio(s); client.studios.add(s); return projectList(s); },
  // create: tạo folder mới (chưa tồn tại); không thì link folder có sẵn
  'studio.linkProject': ({ studio, path: p, create = false }) => {
    const s = resolveDir(studio); const dir = path.resolve(p);
    if (create) { try { fs.mkdirSync(dir); } catch (e) { throw new Error(e.code === 'EEXIST' ? `Đã có folder ${dir}. Chọn "Link folder có sẵn" để dùng nó.` : `Không tạo được folder: ${e.message}`); } }
    else if (!fs.statSync(resolveDir(dir)).isDirectory()) throw new Error('Hãy chọn một folder');
    const x = store.linkProject(s, dir); projectsChanged(s);
    return { ...x, hasOwn: !x.main && !x.ownConfig && !!ownConfig(dir) };
  },
  // .claude riêng của project: xem trước những gì sẽ dùng, và bật/tắt
  'studio.ownConfig': ({ key }) => {
    const x = store.listProjects(splitKey(key).studio).find((y) => y.key === key && y.id); if (!x) throw new Error('Không thấy project');
    const found = ownConfig(resolveDir(x.path)); const { st } = getProject(key)[1];
    const clash = found ? [...found.agents.filter((a) => st.scan.agents.some((b) => b.id === a && b.scope !== 'user')), ...found.skills.filter((k) => st.scan.skills.includes(k))] : [];
    return { on: !!x.ownConfig, path: x.path, name: x.name, found, clash };
  },
  'studio.setOwnConfig': ({ key, on }) => {
    const [pp, pr] = getProject(key);
    pr.orch.resetAllSessions(); store.setOwnConfig(pp, on); pr.refresh();
    broadcast(pp, 'project.scanned', projectView(pp));
    return projectsChanged(pr.studio);
  },
  'studio.renameProject': ({ key, name }) => { store.renameProject(key, name); return projectsChanged(splitKey(key).studio); },
  // Cho hộp xác nhận xoá: sẽ mất những gì, folder có chuyển vào Thùng rác được không
  'studio.projectInfo': ({ key }) => {
    const { studio } = splitKey(key); const x = projectList(studio).find((y) => y.key === key); if (!x) throw new Error('Không thấy project');
    const known = [...new Set([studio, ...store.recent().map((r) => r.path)])];
    const other = known.flatMap((s) => store.listProjects(s)).filter((y) => y.key !== key && !y.main).map((y) => y.path);
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    return { ...x, conversations: Object.keys(store.project(key).conversations).length,
      trashBlock: x.missing ? 'Folder không còn trên máy.' : trashBlock(real(x.path), { studios: known.map(real), otherProjects: other.map(real), home: real(os.homedir()) }) };
  },
  'studio.deleteProject': async ({ key }) => {
    const { studio } = splitKey(key); const x = store.listProjects(studio).find((y) => y.key === key); if (!x) throw new Error('Không thấy project');
    await wipeProject(x, studio);
    return projectsChanged(studio);
  },
  // Xoá studio khỏi app cùng dữ liệu của MỌI project. Folder studio (agent, skill) và folder code giữ nguyên.
  'studio.delete': async ({ path: p }) => {
    const s = path.resolve(p); // không đòi folder còn tồn tại: studio đã bị dời/xoá vẫn dọn được dữ liệu
    const main = { id: null, key: s, path: s };
    for (const x of [...store.listProjects(s).filter((y) => y.id), main]) await wipeProject(x, s);
    fs.rmSync(memoryRoot(s), { recursive: true, force: true });
    for (const l of studios.get(s)?.logins.values() ?? []) l.job?.cancel();
    studios.get(s)?.unwatch?.(); studios.delete(s);
    store.removeStudio(s);
    for (const c of clients) if (c.studios.has(s)) c.ws.send(JSON.stringify({ event: 'studio.deleted', data: { studio: s } }));
    return recentChanged();
  },
  'project.open': async ({ path: p }, client) => {
    const [projectPath, pr] = getProject(p);
    client.projects.add(projectPath); const { st, studio } = pr;
    touchRecent(studio);
    if (!st.health?.checkedAt && !st.healthRunning) { st.healthRunning = true; runHealth(studio).finally(() => { st.healthRunning = false; }); }
    return projectView(projectPath);
  },
  'project.rescan': ({ project }) => { const [pp, pr] = getProject(project); pr.st.rescan(); return projectView(pp); },
  'project.health': ({ project }) => runHealth(getProject(project)[1].studio),
  // Trả về link đăng nhập để cửa sổ đang bấm mở trình duyệt; phần chờ chạy nền, báo qua connectors.login / health.updated
  'connector.login': async ({ project, name }) => {
    const { st, studio } = knownConnector(project, name);
    st.logins.get(name)?.job?.cancel();
    const job = loginConnector(studio, name); const mine = () => st.logins.get(name)?.job === job; // bấm lại/huỷ: lượt cũ không ghi đè
    setLogin(studio, name, { job, status: 'starting', url: null, error: null });
    job.done.then(() => { if (mine()) { setLogin(studio, name, null); setConnector(studio, name, 'connected'); } })
      .catch((e) => { if (mine()) setLogin(studio, name, { job: null, status: 'error', url: null, error: e.message }); });
    const url = await job.url.catch(() => null); // lỗi đã báo qua job.done
    if (url && mine()) setLogin(studio, name, { status: 'waiting', url });
    return { url: mine() ? url : null };
  },
  'connector.cancel': ({ project, name }) => { const { st, studio } = knownConnector(project, name); st.logins.get(name)?.job?.cancel(); setLogin(studio, name, null); return true; },
  'connector.logout': async ({ project, name }) => { const { studio } = knownConnector(project, name); await logoutConnector(studio, name); setConnector(studio, name, 'needs-auth'); return true; },
  'folder.trustInfo': ({ project, which }) => trustInfo(project, which),
  'folder.trust': async ({ project, which }) => {
    await trustFolder(trustInfo(project, which).dir);
    for (const [s, st] of studios) if (st.health.trusted === false && isTrusted(s)) { // cùng repo git có thể có nhiều studio
      st.health = { ...st.health, trusted: true, issues: (st.health.issues ?? []).filter((i) => i.id !== 'trust') };
      broadcastStudio(s, 'health.updated', { health: st.health, models: st.models });
    }
    return trustInfo(project, which);
  },
  'project.settings': ({ project, patch }) => {
    const [pp, pr] = getProject(project);
    const s = store.updateSettings(pp, patch);
    for (const k of openKeys(pr.studio)) {
      if ('strictApproval' in patch) projects.get(k).orch.setStrict(!!patch.strictApproval);
      if ('autoApprove' in patch) projects.get(k).orch.setAuto(patch.autoApprove);
    }
    broadcastStudio(pr.studio, 'project.settings', s); return s;
  },
  'agent.update': ({ project, agentId, patch }) => {
    const [pp, pr] = getProject(project); const o = store.updateAgent(pp, agentId, patch);
    broadcastStudio(pr.studio, 'agent.updated', { agentId, override: o }); return o;
  },
  'agent.summarize': async ({ project, agentId }) => {
    const [pp, pr] = getProject(project);
    return summarizeAgent(pp, pr, agentId);
  },
  // Viết giới thiệu cho nhiều agent, chạy nền (3 song song), báo tiến độ qua sự kiện summary.progress
  'agent.summarizeAll': ({ project, onlyMissing = true }) => {
    const [pp, pr] = getProject(project);
    if (pr.st.summaryJob?.running) throw new Error('Đang viết giới thiệu, đợi xong hoặc bấm Huỷ');
    const st = store.project(pp);
    const targets = pr.scan.agents.filter((a) => !a.error && (!onlyMissing || st.profiles[a.id]?.hash !== a.hash)).map((a) => a.id);
    const job = { running: true, cancel: false, total: targets.length, done: 0, failed: [], cost: 0, current: [] };
    pr.st.summaryJob = job;
    const emit = () => broadcastStudio(pr.studio, 'summary.progress', { running: job.running, total: job.total, done: job.done, failed: job.failed, cost: job.cost, current: job.current });
    const queue = [...targets];
    const worker = async () => {
      while (queue.length && !job.cancel) {
        const id = queue.shift(); job.current.push(id); emit();
        try { const r = await summarizeAgent(pp, pr, id); job.cost += r.cost ?? 0; } catch (e) { job.failed.push({ id, error: e.message }); }
        job.current = job.current.filter((x) => x !== id); job.done++; emit();
      }
    };
    Promise.all([worker(), worker(), worker()]).finally(() => { job.running = false; emit(); });
    emit();
    return { total: job.total };
  },
  'agent.summarizeCancel': ({ project }) => { const [, pr] = getProject(project); if (pr.st.summaryJob) pr.st.summaryJob.cancel = true; return true; },
  // Xoá agent: Electron đã chuyển file vào Thùng rác (alreadyRemoved) hoặc server chuyển vào .claude/.agents-trash/
  'agent.delete': ({ project, agentId, alreadyRemoved = false }) => {
    const [pp, pr] = getProject(project);
    const a = pr.scan.agents.find((x) => x.id === agentId); const own = a?.scope === 'own';
    let movedTo = null;
    if (!alreadyRemoved) {
      if (!a) throw new Error('Không thấy agent');
      const trash = path.join(own ? pr.orch.projectPath : pr.studio, '.claude', '.agents-trash');
      fs.mkdirSync(trash, { recursive: true });
      movedTo = path.join(trash, `${path.basename(a.file, '.md')}-${Date.now()}.md`);
      fs.renameSync(a.file, movedTo);
    }
    // agent riêng của project: chỉ gỡ ở project đó. Agent của studio: gỡ khỏi mọi project (project có folder bị mất thì bỏ qua)
    const affected = store.listProjects(pr.studio).filter((x) => fs.existsSync(x.path) && (!own || x.key === pp)).flatMap((x) => getProject(x.key)[1].orch.removeAgent(agentId));
    const st = store.project(pp); delete st.agents[agentId]; delete st.profiles[agentId]; store.saveProject(pp);
    pr.st.rescan();
    return { movedTo, affectedConversations: affected };
  },
  'conv.create': ({ project, ...o }) => getProject(project)[1].orch.createConversation(o),
  'conv.update': ({ project, id, patch }) => getProject(project)[1].orch.updateConversation(id, patch),
  'conv.delete': ({ project, id }) => getProject(project)[1].orch.deleteConversation(id),
  'conv.messages': ({ project, id }) => store.messages(getProject(project)[0], id),
  'file.read': ({ project, path: rel, wt }) => { // wt: id cuộc trò chuyện, đọc file trong bản sao riêng của cuộc đó
    const [, pr] = getProject(project); const c = wt && pr.orch.state.conversations[wt];
    return readProjectFile(c?.worktree?.cwd ?? pr.orch.projectPath, rel);
  },
  'worktree.merge': ({ project, convId }) => getProject(project)[1].orch.mergeWorktree(convId),
  'worktree.discard': ({ project, convId }) => getProject(project)[1].orch.discardWorktree(convId),
  'fileref.add': ({ project, paths }) => getProject(project)[1].orch.addFileRefs(paths),
  'fileref.remove': ({ project, path: rel }) => getProject(project)[1].orch.removeFileRef(rel),
  'memory.get': ({ project, id }) => getProject(project)[1].orch.memory(id), // gọi sớm khi chọn #cuộc để tóm sẵn
  'conv.effective': ({ project, id, turn, mode }) => {
    const [pp, pr] = getProject(project); const conv = store.project(pp).conversations[id];
    return Object.fromEntries(conv.agents.map((a) => [a, pr.orch.effective(conv, a, turn ?? {}, mode ?? conv.mode)]));
  },
  'chat.send': ({ project, convId, text, turn, force }) => {
    const [pp, pr] = getProject(project);
    pr.orch.send({ convId, text, turn, force }).catch((e) => broadcast(pp, 'conv.error', { convId, error: e.message }));
    return { accepted: true };
  },
  'chat.stop': ({ project, convId }) => getProject(project)[1].orch.stop(convId),
  'approval.decide': ({ project, id, decision }) => getProject(project)[1].orch.decide(id, decision),
  'sessions.list': ({ project }) => getProject(project)[1].orch.sessionsView(),
  // Giao việc: tạo task (một cuộc trò chuyện Làm việc riêng với người nhận) và chạy ngay nếu run=true
  'task.create': ({ project, run = false, ...o }) => {
    const [pp, pr] = getProject(project);
    const t = pr.orch.createTask(o);
    if (run) pr.orch.runTask(t.id).catch((e) => broadcast(pp, 'conv.error', { convId: t.convId, error: e.message }));
    return t;
  },
  'task.update': ({ project, id, patch }) => getProject(project)[1].orch.updateTask(id, patch),
  'dept.create': ({ project, name, icon }) => getProject(project)[1].orch.createDept({ name, icon }),
  'dept.update': ({ project, name, patch }) => getProject(project)[1].orch.updateDept(name, patch),
  'dept.delete': ({ project, name }) => getProject(project)[1].orch.deleteDept(name),
  'dept.assign': ({ project, agents, dept }) => getProject(project)[1].orch.assignDept(agents, dept),
  'dept.chat': ({ project, name }) => getProject(project)[1].orch.deptChat(name),
  'group.create': ({ project, name, icon }) => getProject(project)[1].orch.createGroup({ name, icon }),
  'group.update': ({ project, id, patch }) => getProject(project)[1].orch.updateGroup(id, patch),
  'group.delete': ({ project, id }) => getProject(project)[1].orch.deleteGroup(id),
  'task.run': ({ project, id, force }) => {
    const [pp, pr] = getProject(project); const t = store.project(pp).tasks[id];
    pr.orch.runTask(id, { force }).catch((e) => broadcast(pp, 'conv.error', { convId: t?.convId, error: e.message }));
    return { accepted: true };
  },
  'session.reset': ({ project, key }) => {
    const [pp, pr] = getProject(project);
    const sessions = pr.orch.resetSession(key);
    broadcast(pp, 'sessions.updated', sessions);
    return sessions;
  },
};

const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('AgentsStudio server'); });
const wss = new WebSocketServer({ server: srv });
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  if (url.searchParams.get('token') !== TOKEN) { ws.close(4001, 'unauthorized'); return; }
  const client = { ws, projects: new Set(), studios: new Set() };
  clients.add(client);
  ws.on('close', () => clients.delete(client));
  ws.on('message', async (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const fn = methods[msg.method];
    try {
      if (!fn) throw new Error('Không có method ' + msg.method);
      const result = await fn(msg.params ?? {}, client);
      ws.send(JSON.stringify({ id: msg.id, result: result ?? null }));
    } catch (e) {
      ws.send(JSON.stringify({ id: msg.id, error: e.message }));
    }
  });
});

const PORT = Number(process.env.STUDIO_PORT || 0);
srv.listen(PORT, '127.0.0.1', () => console.log('STUDIO_READY ' + srv.address().port));
const shutdown = () => { for (const pr of projects.values()) { pr.orch.closeAll(); pr.unwatch?.(); } for (const st of studios.values()) { st.unwatch?.(); for (const l of st.logins.values()) l.job?.cancel(); } store.flush(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
