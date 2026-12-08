// Server lõi AgentsStudio: WebSocket RPC + sự kiện. Chạy được độc lập: `node server/index.mjs`.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';
import { Store } from './store.mjs';
import { scanProject, watchProject } from './scanner.mjs';
import { staticHealth, fullHealth } from './health.mjs';
import { UsageMonitor } from './usage.mjs';
import { ProjectOrchestrator } from './orchestrator.mjs';
import { oneShot } from './runtime.mjs';
import { readProjectFile } from './files.mjs';

const TOKEN = process.env.STUDIO_TOKEN || 'dev';
const DATA_DIR = process.env.STUDIO_DATA_DIR || path.join(os.homedir(), '.agents-studio');
const store = new Store(path.join(DATA_DIR, 'studio-data'));
const usage = new UsageMonitor();
const projects = new Map(); // path -> { scan, health, orch, unwatch, models }
const clients = new Set();  // { ws, projects:Set }

function broadcast(projectPath, event, data) {
  const msg = JSON.stringify({ event, project: projectPath, data });
  for (const c of clients) if (!projectPath || c.projects.has(projectPath)) c.ws.send(msg);
}
usage.on('update', (plan) => broadcast(null, 'usage.plan', plan));

function getProject(p) {
  const projectPath = path.resolve(p);
  if (!fs.existsSync(projectPath)) throw new Error('Không tìm thấy folder: ' + projectPath);
  let pr = projects.get(projectPath);
  if (!pr) {
    pr = { scan: scanProject(projectPath), health: staticHealth(projectPath), models: [] };
    pr.orch = new ProjectOrchestrator({ projectPath, store, usage, getScan: () => pr.scan, emit: (ev, d) => broadcast(projectPath, ev, d),
      rescan: () => { pr.scan = scanProject(projectPath); broadcast(projectPath, 'project.scanned', projectView(projectPath)); } });
    pr.unwatch = watchProject(projectPath, () => { pr.scan = scanProject(projectPath); broadcast(projectPath, 'project.scanned', projectView(projectPath)); });
    projects.set(projectPath, pr);
    store.touchRecent(projectPath);
  }
  return [projectPath, pr];
}

function projectView(projectPath) {
  const pr = projects.get(projectPath); const st = store.project(projectPath);
  const agents = pr.scan.agents.map(({ body, ...a }) => ({ ...a, bodyPreview: body?.slice(0, 1200) ?? '', bodyChars: body?.length ?? 0, override: st.agents[a.id] ?? {}, profile: st.profiles[a.id]?.hash === a.hash ? st.profiles[a.id] : null }));
  return { path: projectPath, name: pr.scan.name, agents, skills: pr.scan.skills, hasClaudeMd: pr.scan.hasClaudeMd, settings: st.settings, health: pr.health, models: pr.models, conversations: Object.values(st.conversations).sort((a, b) => b.updatedAt - a.updatedAt), sessions: pr.orch.sessionsView(), tasks: Object.values(st.tasks), convGroups: Object.values(st.convGroups), depts: st.depts, files: Object.values(st.files ?? {}), fileRefs: st.fileRefs, locks: pr.orch.locksView(), approvals: pr.orch.pendingApprovals(), plan: usage.plan };
}

async function runHealth(projectPath) {
  const pr = projects.get(projectPath);
  broadcast(projectPath, 'health.checking', true);
  try {
    pr.health = await fullHealth(projectPath);
    if (pr.health.models?.length) pr.models = pr.health.models;
    if (pr.health.usage) usage.fromUsageApi(pr.health.usage);
  } catch (e) { pr.health = { ...staticHealth(projectPath), issues: [{ level: 'error', text: 'Kiểm tra thất bại: ' + e.message }] }; }
  broadcast(projectPath, 'health.updated', { health: pr.health, models: pr.models });
  return pr.health;
}

async function summarizeAgent(pp, pr, agentId) {
  const a = pr.scan.agents.find((x) => x.id === agentId); if (!a) throw new Error('Không thấy agent ' + agentId);
  const prompt = `Đây là file định nghĩa một AI agent trong dự án. Viết phần giới thiệu ngắn bằng tiếng Việt như hồ sơ nhân viên, dạng markdown, gồm đúng 3 mục:\n**Giới thiệu** (1-2 câu), **Chức năng chính** (3-5 gạch đầu dòng), **Nên giao khi** (2-3 gạch đầu dòng). Không thêm gì khác.\n\n---\nname: ${a.id}\ndescription: ${a.description}\ntools: ${a.tools.join(', ')}\n---\n${a.body.slice(0, 12000)}`;
  const r = await oneShot(prompt, { cwd: pp });
  if (!r.text) throw new Error('Claude không trả về nội dung');
  const st = store.project(pp); st.profiles[agentId] = { hash: a.hash, text: r.text, cost: r.cost, at: Date.now() }; store.saveProject(pp);
  broadcast(pp, 'agent.profile', { agentId, profile: st.profiles[agentId] });
  return st.profiles[agentId];
}

const methods = {
  'app.recent': () => store.recent(),
  'app.plan': () => usage.plan,
  'project.open': async ({ path: p }, client) => {
    const [projectPath, pr] = getProject(p);
    client.projects.add(projectPath);
    if (!pr.health?.checkedAt && !pr.healthRunning) { pr.healthRunning = true; runHealth(projectPath).finally(() => { pr.healthRunning = false; }); }
    return projectView(projectPath);
  },
  'project.rescan': ({ project }) => { const [pp, pr] = getProject(project); pr.scan = scanProject(pp); return projectView(pp); },
  'project.health': ({ project }) => runHealth(getProject(project)[0]),
  'project.settings': ({ project, patch }) => {
    const [pp, pr] = getProject(project);
    const s = store.updateSettings(pp, patch);
    if ('strictApproval' in patch) pr.orch.setStrict(!!patch.strictApproval);
    if ('autoApprove' in patch) pr.orch.setAuto(patch.autoApprove);
    broadcast(pp, 'project.settings', s); return s;
  },
  'agent.update': ({ project, agentId, patch }) => {
    const [pp] = getProject(project); const o = store.updateAgent(pp, agentId, patch);
    broadcast(pp, 'agent.updated', { agentId, override: o }); return o;
  },
  'agent.summarize': async ({ project, agentId }) => {
    const [pp, pr] = getProject(project);
    return summarizeAgent(pp, pr, agentId);
  },
  // Viết giới thiệu cho nhiều agent, chạy nền (3 song song), báo tiến độ qua sự kiện summary.progress
  'agent.summarizeAll': ({ project, onlyMissing = true }) => {
    const [pp, pr] = getProject(project);
    if (pr.summaryJob?.running) throw new Error('Đang viết giới thiệu, đợi xong hoặc bấm Huỷ');
    const st = store.project(pp);
    const targets = pr.scan.agents.filter((a) => !a.error && (!onlyMissing || st.profiles[a.id]?.hash !== a.hash)).map((a) => a.id);
    const job = { running: true, cancel: false, total: targets.length, done: 0, failed: [], cost: 0, current: [] };
    pr.summaryJob = job;
    const emit = () => broadcast(pp, 'summary.progress', { running: job.running, total: job.total, done: job.done, failed: job.failed, cost: job.cost, current: job.current });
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
  'agent.summarizeCancel': ({ project }) => { const [, pr] = getProject(project); if (pr.summaryJob) pr.summaryJob.cancel = true; return true; },
  // Xoá agent: Electron đã chuyển file vào Thùng rác (alreadyRemoved) hoặc server chuyển vào .claude/.agents-trash/
  'agent.delete': ({ project, agentId, alreadyRemoved = false }) => {
    const [pp, pr] = getProject(project);
    const a = pr.scan.agents.find((x) => x.id === agentId);
    let movedTo = null;
    if (!alreadyRemoved) {
      if (!a) throw new Error('Không thấy agent');
      const trash = path.join(pp, '.claude', '.agents-trash');
      fs.mkdirSync(trash, { recursive: true });
      movedTo = path.join(trash, `${path.basename(a.file, '.md')}-${Date.now()}.md`);
      fs.renameSync(a.file, movedTo);
    }
    const affected = pr.orch.removeAgent(agentId);
    const st = store.project(pp); delete st.agents[agentId]; delete st.profiles[agentId]; store.saveProject(pp);
    pr.scan = scanProject(pp);
    broadcast(pp, 'project.scanned', projectView(pp));
    return { movedTo, affectedConversations: affected };
  },
  'conv.create': ({ project, ...o }) => getProject(project)[1].orch.createConversation(o),
  'conv.update': ({ project, id, patch }) => getProject(project)[1].orch.updateConversation(id, patch),
  'conv.delete': ({ project, id }) => getProject(project)[1].orch.deleteConversation(id),
  'conv.messages': ({ project, id }) => store.messages(getProject(project)[0], id),
  'file.read': ({ project, path: rel, wt }) => { // wt: id cuộc trò chuyện, đọc file trong bản sao riêng của cuộc đó
    const [pp, pr] = getProject(project); const c = wt && pr.orch.state.conversations[wt];
    return readProjectFile(c?.worktree?.cwd ?? pp, rel);
  },
  'worktree.merge': ({ project, convId }) => getProject(project)[1].orch.mergeWorktree(convId),
  'worktree.discard': ({ project, convId }) => getProject(project)[1].orch.discardWorktree(convId),
  'fileref.add': ({ project, paths }) => getProject(project)[1].orch.addFileRefs(paths),
  'fileref.remove': ({ project, path: rel }) => getProject(project)[1].orch.removeFileRef(rel),
  'memory.get': ({ project, id }) => getProject(project)[1].orch.memory(id), // gọi sớm khi chọn #cuộc để tóm sẵn
  'conv.effective': ({ project, id, turn, mode }) => {
    const [, pr] = getProject(project); const conv = store.project(pr.orch.projectPath).conversations[id];
    return Object.fromEntries(conv.agents.map((a) => [a, pr.orch.effective(conv, a, turn ?? {}, mode ?? conv.mode)]));
  },
  'chat.send': ({ project, convId, text, turn, force }) => {
    const [, pr] = getProject(project);
    pr.orch.send({ convId, text, turn, force }).catch((e) => broadcast(pr.orch.projectPath, 'conv.error', { convId, error: e.message }));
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
  const client = { ws, projects: new Set() };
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
const shutdown = () => { for (const pr of projects.values()) { pr.orch.closeAll(); pr.unwatch?.(); } store.flush(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
