// node --test server/
import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from './store.mjs';
import { agentMemoryDir, inlineAgents, makeKey, memoryDir, mergeScan, ownConfig, splitKey, studioPermissions, studioSession, trashBlock } from './projects.mjs';
import { autoAllowed } from './runtime.mjs';
import { scanProject } from './scanner.mjs';
import { ProjectOrchestrator } from './orchestrator.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'studio-proj-'));
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

test('store: project của studio dùng chung agent/cài đặt/phòng ban, riêng chat; xoá project chỉ mất dữ liệu của nó', () => {
  const dir = tmp(); const s = new Store(dir); const st = '/x/studio';
  s.project(st).conversations.m = { id: 'm' }; s.updateAgent(st, 'gd', { displayName: 'Lan' });
  const a = s.linkProject(st, '/code/a'); const b = s.linkProject(st, '/code/b');
  assert.equal(s.linkProject(st, '/code/a').key, a.key); // link lại folder đã có: không nhân đôi
  assert.deepEqual([splitKey(a.key), splitKey(st)], [{ studio: st, id: a.id }, { studio: st, id: null }]);
  s.project(a.key).conversations.ca = { id: 'ca' }; s.appendMessage(a.key, 'ca', { id: 1 }); s.saveProject(a.key);
  s.project(b.key).conversations.cb = { id: 'cb' }; s.appendMessage(b.key, 'cb', { id: 2 });
  s.updateSettings(b.key, { autoApprove: 'edits' }); s.updateAgent(a.key, 'gd', { avatar: '🎨' });
  assert.equal(s.project(a.key).settings.autoApprove, 'edits');
  assert.deepEqual(s.project(st).agents.gd, { displayName: 'Lan', avatar: '🎨' });
  s.flush();

  const s2 = new Store(dir); // mở lại app
  assert.deepEqual([st, a.key, b.key].map((k) => Object.keys(s2.project(k).conversations)), [['m'], ['ca'], ['cb']]);
  s2.saveProject(a.key); s2.removeProject(a.key); s2.flush();
  assert.equal(fs.existsSync(s2.projectDir(a.key)), false);
  assert.deepEqual([s2.listProjects(st).map((x) => x.name), s2.messages(b.key, 'cb').length], [['studio', 'b'], 1]);

  s2.removeProject(st); // xoá project chính: phần chung và project khác còn nguyên
  const s3 = new Store(dir);
  assert.deepEqual(s3.listProjects(st).map((x) => x.name), ['b']);
  assert.deepEqual([s3.project(st).conversations, s3.project(b.key).agents.gd.displayName, s3.project(b.key).settings.autoApprove], [{}, 'Lan', 'edits']);
  s3.removeProject(b.key);
  assert.deepEqual(s3.listProjects(st).map((x) => x.main), [true]); // không bao giờ hết project
});

test('orchestrator: hai project không thấy chat của nhau, phòng ban chung có cuộc nhắn riêng; xoá rồi thì lượt dở không ghi lại', () => {
  const store = new Store(tmp()); const root = tmp(); const ka = store.linkProject(root, tmp()); const kb = store.linkProject(root, tmp());
  const mk = (x) => new ProjectOrchestrator({ projectPath: x.path, key: x.key, studioPath: root, memDir: memoryDir(root, x), store, usage: { plan: {} }, getScan: () => ({ agents: [{ id: 'a', group: 'QA' }, { id: 'b', group: 'QA' }] }), emit() {} });
  const a = mk(ka); const b = mk(kb);
  const ca = a.deptChat('QA'); const cb = b.deptChat('QA');
  assert.notEqual(ca.id, cb.id);
  assert.deepEqual([a.deptChat('QA').id, b.deptChat('QA').id, a.deptsView().QA.convId, b.deptsView().QA.convId], [ca.id, cb.id, ca.id, cb.id]);
  assert.deepEqual(Object.keys(b.state.conversations), [cb.id]);
  a.dispose(); store.removeProject(ka.key);
  a._sys(ca.id, 'lượt dở ghi muộn'); a.save(); store.flush();
  assert.equal(fs.existsSync(store.projectDir(ka.key)), false);
  assert.throws(() => a._session({ id: ca.id, mode: 'work' }, 'a', {}), /đã bị xoá/);
  store.flush();
});

test('phiên project được link: bộ nhớ nằm trong studio, riêng từng project; bỏ `memory:` của file agent; quyền theo trust', () => {
  const studio = tmp(); const f = path.join(studio, '.claude/agents/gd.md');
  w(path.join(studio, 'CLAUDE.md'), 'Luật studio'); w(f, '---\nname: gd\ndescription: D\nmemory: project\nmodel: opus\nhooks: {}\n---\nVai trò');
  w(path.join(studio, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'], deny: ['Read(.env)'] } }));
  const agents = [{ id: 'gd', file: f, description: 'D', memory: 'project', body: 'Vai trò', tools: ['Read'], disallowedTools: [], skills: [] }, { id: 'qa', file: '/không-đọc', memory: null }];
  assert.deepEqual(inlineAgents(agents), { gd: { model: 'opus', description: 'D', prompt: 'Vai trò', tools: ['Read'] } });
  const [d1, d2] = [{ id: '11111111', path: '/c/game' }, { id: '22222222', path: '/d/game' }].map((x) => memoryDir(studio, x));
  assert.notEqual(d1, d2);
  const s = studioSession({ studio, memDir: d1, agentId: '../../x', agents, canWrite: true });
  assert.ok(s.memDir.startsWith(d1 + path.sep)); // id agent lạ không thoát ra ngoài
  assert.ok(s.append.includes('Luật studio') && s.append.includes(s.memDir));
  assert.equal(fs.readFileSync(path.join(studio, '.claude/project-memory/.gitignore'), 'utf8'), '*\n');
  assert.deepEqual([studioPermissions(studio, false), studioPermissions(studio, true)], [{ deny: ['Read(.env)'] }, { allow: ['Bash(ls)'], deny: ['Read(.env)'] }]);

  const me = { auto: 'off', strict: false, projectPath: '/c/game', studio: { path: studio, memDir: s.memDir } };
  const ok = (tool, p, o = me) => autoAllowed(o, tool, { file_path: p });
  assert.deepEqual([ok('Write', path.join(s.memDir, 'MEMORY.md')), ok('Read', path.join(studio, 'CLAUDE.md')), ok('Write', path.join(studio, 'CLAUDE.md')), ok('Read', path.join(agentMemoryDir(d2, 'gd'), 'MEMORY.md')),
    ok('Write', path.join(s.memDir, '../../../../CLAUDE.md')), ok('Write', path.join(s.memDir, 'MEMORY.md'), { ...me, strict: true })], [true, true, false, false, false, false]);
});

test('trashBlock: không cho bỏ thư mục người dùng, studio, hay folder project khác đang dùng', () => {
  const o = { studios: ['/u/me/studio'], otherProjects: ['/u/me/code/b/sub'], home: '/u/me' };
  assert.deepEqual(['/', '/u', '/u/me', '/u/me/studio', '/u/me/code/b', '/u/me/code/b/sub'].map((p) => !!trashBlock(p, o)), [true, true, true, true, true, true]);
  assert.deepEqual(['/u/me/code/a', '/u/me/studio/games/x', '/u/me/code/b/sub2'].map((p) => trashBlock(p, o)), [null, null, null]);
  assert.equal(makeKey('/s', 'ab'), '/s::ab');
});

test('.claude riêng của project: studio thắng khi trùng tên, agent riêng được truyền vào phiên, hook chạy đúng folder; tắt thì không có gì', () => {
  const studio = tmp(); const proj = path.join(tmp(), "ga'me"); const md = (n, d) => `---\nname: ${n}\ndescription: ${d}\n---\nVai ${d}`;
  w(path.join(studio, '.claude/agents/gd.md'), md('gd', 'studio')); w(path.join(proj, '.claude/agents/gd.md'), md('gd', 'project')); w(path.join(proj, '.claude/agents/lv.md'), md('lv', 'project'));
  assert.equal(ownConfig(studio).hooks.length, 0); assert.equal(ownConfig(tmp()), null);
  w(path.join(proj, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(rm *)'], deny: ['Read(k)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'pwd; echo "$CLAUDE_PROJECT_DIR"' }] }] } }));
  const scan = mergeScan(scanProject(studio), proj); const pick = (id) => scan.agents.filter((a) => a.id === id).map((a) => [a.scope, a.description]);
  assert.deepEqual([pick('gd'), pick('lv')], [[['project', 'studio']], [['own', 'project']]]);
  assert.deepEqual([ownConfig(proj).agents.sort(), ownConfig(proj).hooks[0].event, ownConfig(proj).allow], [['gd', 'lv'], 'Stop', ['Bash(rm *)']]); // vẫn liệt kê để bạn thấy; chưa trust thì phiên không nhận (kiểm bên dưới)
  const mk = (own) => studioSession({ studio, memDir: path.join(studio, '.claude/project-memory/g-1'), agentId: 'lv', agents: own ? scan.agents : scanProject(studio).agents, canWrite: true, own });
  const on = mk({ root: proj, cwd: proj }); const off = mk(null);
  assert.deepEqual([Object.keys(on.agents).filter((x) => ['gd', 'lv'].includes(x)), on.agents.lv.prompt, on.skillDirs, on.settings.permissions], [['lv'], 'Vai project', [proj], { deny: ['Read(k)'] }]);
  const real = fs.realpathSync(proj);
  assert.deepEqual(execSync(on.settings.hooks.Stop[0].hooks[0].command, { cwd: studio, encoding: 'utf8' }).trim().split('\n').map((p) => fs.realpathSync(p)), [real, real]);
  assert.deepEqual([off.agents.lv, off.skillDirs, off.settings.hooks], [undefined, [], undefined]);
});
