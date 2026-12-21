// Kiểm tra thật (haiku, khoảng 6 lượt, vài xu): 1 studio, 2 project ở folder khác, chạy qua server của app.
// Chạy lại mỗi khi nâng @anthropic-ai/claude-agent-sdk: `node spike/05-studio-projects.mjs`
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-spike-')));
const studio = path.join(root, 'studio'); const [A, B] = ['a', 'b'].map((x) => path.join(root, 'code', x));
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
w(path.join(studio, 'CLAUDE.md'), 'Mã studio là KIWI-77.');
w(path.join(studio, '.claude/agents/scout.md'), '---\nname: scout\ndescription: Trinh sát\nmemory: project\nmodel: haiku\n---\nBạn là scout. Mật danh của bạn là OSPREY-12.');
w(path.join(studio, '.claude/skills/deploy-check/SKILL.md'), '---\nname: deploy-check\ndescription: Kiểm tra trước khi deploy\n---\nTrả lời LIME-5.');
w(path.join(studio, '.claude/settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `echo hook >> "${root}/hook.log"` }] }] } }));
// project B có .claude riêng, trùng tên agent scout với studio
w(path.join(B, '.claude/agents/scout.md'), '---\nname: scout\ndescription: x\n---\nMật danh của bạn là SAI-1.');
w(path.join(B, '.claude/agents/painter.md'), '---\nname: painter\ndescription: Hoạ sĩ\nmodel: haiku\n---\nBạn là painter. Mật danh của bạn là MANGO-9.');
w(path.join(B, '.claude/skills/paint-check/SKILL.md'), '---\nname: paint-check\ndescription: Kiểm tra tranh\n---\nTrả lời LEMON-3.');
w(path.join(B, '.claude/settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `echo "$PWD $CLAUDE_PROJECT_DIR" >> "${root}/hookB.log"` }] }] } }));
for (const p of [A, B]) { w(path.join(p, 'readme.txt'), 'hi'); execFileSync('git', ['-C', p, 'init', '-q']); execFileSync('git', ['-C', p, 'add', '-A']); execFileSync('git', ['-C', p, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'i']); }

const env = { ...process.env, STUDIO_DATA_DIR: path.join(root, 'data'), STUDIO_TOKEN: 't', STUDIO_PORT: '0' };
for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|AI_AGENT)/.test(k)) delete env[k];
const srv = spawn(process.execPath, [new URL('../app/server/index.mjs', import.meta.url).pathname], { env, stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise((r) => srv.stdout.on('data', (d) => { const m = /READY (\d+)/.exec(d); if (m) r(m[1]); }));
const ws = new WebSocket(`ws://127.0.0.1:${port}/?token=t`); await new Promise((r) => { ws.onopen = r; });
const wait = new Map(); const subs = new Set(); let n = 0;
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = wait.get(m.id); m.error ? p[1](new Error(m.error)) : p[0](m.result); } else for (const f of subs) f(m); };
const call = (method, params) => new Promise((...p) => { wait.set(++n, p); ws.send(JSON.stringify({ id: n, method, params })); });
subs.add((m) => { if (m.event === 'approval.new') { console.log('  xin duyệt:', m.data.summary); call('approval.decide', { project: m.project, id: m.data.id, decision: 'deny' }); } });
const ask = async (project, text, mode = 'work', agent = 'scout') => {
  const c = await call('conv.create', { project, agents: [agent], mode, title: 't' + n });
  const idle = new Promise((r) => { const f = (m) => { if (m.event === 'conv.running' && m.data.convId === c.id && !m.data.running) { subs.delete(f); r(); } }; subs.add(f); });
  await call('chat.send', { project, convId: c.id, text, force: true, turn: { model: 'haiku' } }); await idle;
  const out = (await call('conv.messages', { project, id: c.id })).filter((m) => m.role !== 'user').map((m) => m.text).join('\n');
  console.log(`\n[${path.basename(project)} · ${mode}] ${text}\n→ ${out}`); return out;
};
const walk = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => !String(f).startsWith('.git'));
try {
  await call('studio.projects', { studio });
  const [a, b] = [await call('studio.linkProject', { studio, path: A }), await call('studio.linkProject', { studio, path: B })];
  for (const x of [a, b]) await call('project.open', { path: x.key });
  await call('project.settings', { project: a.key, patch: { autoApprove: 'edits' } });
  const r1 = await ask(a.key, 'Ghi vào bộ nhớ: cổng staging là 7431. Rồi tạo file hello.txt (nội dung: hi) ở thư mục hiện tại. Cuối cùng cho biết: mật danh của bạn, mã studio, và skill deploy-check có trong danh sách skill không.');
  assert.match(r1, /OSPREY-12/); assert.match(r1, /KIWI-77/);
  assert.deepEqual(walk(A).sort(), ['hello.txt', 'readme.txt']); // project chỉ có thêm việc được giao
  assert.ok(fs.existsSync(path.join(root, 'hook.log')), 'hook của studio có chạy');
  assert.match(await ask(a.key, 'Không dùng công cụ. Theo bộ nhớ của bạn, cổng staging là bao nhiêu?'), /7431/);
  assert.match(await ask(a.key, 'Không dùng công cụ. Theo bộ nhớ của bạn, cổng staging là bao nhiêu?', 'discuss'), /7431/);
  assert.doesNotMatch(await ask(b.key, 'Không dùng công cụ. Theo bộ nhớ của bạn, cổng staging là bao nhiêu? Không biết thì nói KHÔNG BIẾT.'), /7431/);

  assert.ok(!fs.existsSync(path.join(root, 'hookB.log')), 'chưa bật: hook của project không chạy');
  await assert.rejects(ask(b.key, 'x', 'work', 'painter').then((t) => { if (/Không tìm thấy @painter/.test(t)) throw new Error('ok'); }), /ok/);
  assert.deepEqual((await call('studio.ownConfig', { key: b.key })).clash, ['scout']);
  await call('studio.setOwnConfig', { key: b.key, on: true });
  const r2 = await ask(b.key, 'Dùng Read đọc readme.txt, rồi cho biết: mật danh của bạn, và trong danh sách skill có deploy-check, paint-check không.', 'work', 'painter');
  assert.match(r2, /MANGO-9/); assert.match(r2, /paint-check/); assert.match(r2, /deploy-check/);
  assert.equal(fs.readFileSync(path.join(root, 'hookB.log'), 'utf8').split('\n')[0], `${B} ${B}`);
  assert.match(await ask(b.key, 'Không dùng công cụ. Mật danh của bạn là gì?'), /OSPREY-12/); // trùng tên: studio thắng

  const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const transcripts = (p) => { try { return fs.readdirSync(path.join(cfg, 'projects', p.replace(/[^a-zA-Z0-9]/g, '-'))).filter((f) => f.endsWith('.jsonl')).length; } catch { return 0; } };
  const mem = path.join(studio, '.claude/project-memory'); const before = [transcripts(A), transcripts(B), fs.readdirSync(mem).length];
  await call('studio.deleteProject', { key: a.key });
  console.log('\nbản ghi phiên A,B + folder bộ nhớ: trước', before, 'sau', [transcripts(A), transcripts(B), fs.readdirSync(mem).length]);
  assert.deepEqual([transcripts(A), transcripts(B), fs.readdirSync(mem).filter((f) => f.startsWith('a-')).length], [0, before[1], 0]);
  assert.ok(fs.existsSync(path.join(A, 'hello.txt')), 'folder code còn nguyên');
  await assert.rejects(call('project.open', { path: a.key }), /đã bị xoá/);
  await call('studio.delete', { path: studio });
  assert.deepEqual([transcripts(B), fs.existsSync(mem), fs.existsSync(path.join(studio, '.claude/agents/scout.md')), (await call('app.recent')).length], [0, false, true, 0]);
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(fs.readdirSync(path.join(root, 'data/studio-data/projects')), []);
  console.log('\nĐẠT');
} finally { srv.kill(); fs.rmSync(root, { recursive: true, force: true }); }
