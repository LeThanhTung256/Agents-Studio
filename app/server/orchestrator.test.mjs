// Chạy: npm test (node --test). Kiểm luật chọn người nói — nguồn gốc lỗi "tag 1 agent mà nhiều agent trả lời".
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFirst, parseHandoff, nextSpeakers, wantsDetail, parseMinutes, parseStatus, parseRefs, ProjectOrchestrator } from './orchestrator.mjs';
import { managerActions } from './manager.mjs';

const group = { type: 'group', agents: ['producer', 'game-designer', 'qa-lead'], host: 'producer', autoHandoff: false };
const direct = { type: 'direct', agents: ['game-designer'] };

test('tag 1 người thì chỉ người đó nói', () => {
  assert.deepEqual(pickFirst('@game-designer cơ chế này ổn không?', group), ['game-designer']);
  assert.deepEqual(pickFirst('@qa-lead và @game-designer xem giúp', group), ['qa-lead', 'game-designer']);
  assert.deepEqual(pickFirst('@nguoi-la hỏi chút', group), ['producer']); // tag người ngoài nhóm = không tag
});

test('tag đầu tin là gọi, @tên giữa câu chỉ là nhắc tên', () => {
  assert.deepEqual(pickFirst('@qa-lead viết test theo phạm vi @game-designer vừa chốt', group), ['qa-lead']);
  assert.deepEqual(pickFirst('@qa-lead, @producer và @game-designer cho ý kiến', group), ['qa-lead', 'producer', 'game-designer']);
  assert.deepEqual(pickFirst('Nhờ @qa-lead xem giúp', group), ['qa-lead']); // không tag đầu tin → mọi người được tag
});

test('không tag: nhóm → chủ trì, 1-1 → agent kia; @all → cả nhóm', () => {
  assert.deepEqual(pickFirst('ý kiến thế nào?', group), ['producer']);
  assert.deepEqual(pickFirst('ý kiến thế nào?', direct), ['game-designer']);
  assert.deepEqual(pickFirst('@all cho ý kiến', group), group.agents);
});

test('nhắc @tên trong câu trả lời không gọi ai', () => {
  const replies = [{ agentId: 'game-designer', text: 'Nên hỏi thêm @qa-lead và @producer về việc này.' }];
  assert.deepEqual(nextSpeakers(replies, { ...group, autoHandoff: true }).next, []);
  assert.deepEqual(parseHandoff(replies[0].text, group, 'game-designer').to, []);
});

test('HANDOFF: Hỏi đáp chỉ đề xuất, Họp/Task mới tự gọi', () => {
  const text = 'Cơ chế ổn.\n**HANDOFF:** @qa-lead — viết test case cho combo';
  const replies = [{ agentId: 'game-designer', text }];
  assert.deepEqual(nextSpeakers(replies, group).next, []);
  assert.deepEqual(nextSpeakers(replies, { ...group, autoHandoff: true }).next, ['qa-lead']);
  assert.deepEqual(parseHandoff(text, group, 'game-designer'), { to: ['qa-lead'], ask: 'viết test case cho combo' });
  assert.deepEqual(parseHandoff('NEXT: none', group, 'producer').to, []);
  assert.deepEqual(parseHandoff('HANDOFF: @game-designer — tự giao', group, 'game-designer').to, []); // không tự gọi mình
  assert.deepEqual(nextSpeakers(replies, { ...direct, autoHandoff: true }).next, []); // 1-1 không có vòng sau
});

test('Họp: chủ trì gọi người, hết người thì chủ trì chốt biên bản, giới hạn lượt', () => {
  const meeting = { ...group, kind: 'meeting', autoHandoff: true };
  const host = [{ agentId: 'producer', text: 'Cần ý kiến.\nHANDOFF: @game-designer, @qa-lead — phạm vi bản đầu?' }];
  assert.deepEqual(nextSpeakers(host, meeting), { next: ['game-designer', 'qa-lead'], wrap: false, cut: 0 });
  assert.deepEqual(nextSpeakers(host, meeting, 1), { next: ['game-designer'], wrap: false, cut: 1 });
  const answers = [{ agentId: 'game-designer', text: 'Làm 5 tính năng.' }, { agentId: 'qa-lead', text: '+1 @game-designer' }];
  assert.deepEqual(nextSpeakers(answers, meeting), { next: ['producer'], wrap: true, cut: 0 });
  assert.deepEqual(nextSpeakers([{ agentId: 'producer', text: 'BIÊN BẢN …' }], meeting).next, []); // chủ trì vừa chốt → dừng
  assert.deepEqual(nextSpeakers(answers, { ...meeting, kind: 'qa' }).next, []); // tự gọi nhưng không phải Họp: không chốt
});

test('parseMinutes đọc biên bản (cả markdown đậm, ý cùng dòng, việc có tiêu chí)', () => {
  const text = 'Chốt nhé.\n\n**BIÊN BẢN**\n**QUYẾT ĐỊNH:** Web, Canvas thuần\n- Lưới 6×4\n**VIỆC:**\n- @prototyper — làm concept jigsaw (xong khi: mở index.html chơi được)\n- @qa-lead: viết checklist test (xong khi: có 10 ca test).\n- Ai đó lo âm thanh\n**CÂU HỎI MỞ:**\n- …\nHANDOFF: none';
  const m = parseMinutes(text, ['prototyper', 'qa-lead', 'producer']);
  assert.deepEqual(m.decisions, ['Web, Canvas thuần', 'Lưới 6×4']);
  assert.deepEqual(m.tasks, [
    { owner: 'prototyper', title: 'làm concept jigsaw', acceptance: 'mở index.html chơi được' },
    { owner: 'qa-lead', title: 'viết checklist test', acceptance: 'có 10 ca test' },
    { owner: null, title: 'Ai đó lo âm thanh', acceptance: '' },
  ]);
  assert.deepEqual(m.open, []);
  assert.ok(m.text.startsWith('**BIÊN BẢN**') && !m.text.includes('HANDOFF'));
  assert.equal(parseMinutes('Không có biên bản ở đây'), null);
});

test('parseStatus đọc TRẠNG THÁI trong báo cáo', () => {
  assert.equal(parseStatus('- **TRẠNG THÁI:** xong'), 'done');
  assert.equal(parseStatus('TRẠNG THÁI: bị chặn. Lệnh bị từ chối'), 'blocked');
  assert.equal(parseStatus('trang thai: xong'), 'done');
  assert.equal(parseStatus('Đã làm xong phần lớn'), null);
});

// Orchestrator với store giả và phiên agent giả (không gọi Claude): kiểm hàng chờ Làm việc qua send() thật
function fakeOrch(agents, reply = () => 'ĐÃ LÀM: x\nTRẠNG THÁI: xong') {
  const msgs = {};
  const state = { tasks: {}, conversations: {}, sessions: {}, profiles: {}, convGroups: {}, memories: {}, agents: {}, depts: {}, settings: { budget: { pauseAtFiveHourPct: 80, maxAutoTurnsPerRound: 4 }, modes: { discuss: {}, work: {} }, reply: {} } };
  const store = { project: () => state, saveProject() {}, logEvent() {}, appendMessage: (_p, c, m) => (msgs[c] ??= []).push(m), messages: (_p, c) => msgs[c] ?? [] };
  const orch = new ProjectOrchestrator({ projectPath: '/x', store, usage: { plan: {} }, getScan: () => ({ agents: agents.map((a) => (typeof a === 'string' ? { id: a } : a)) }), emit() {} });
  const live = { work: 0, maxWork: 0 };
  orch.effective = () => ({});
  const prompts = [];
  orch._session = (conv, agentId) => ({
    key: `${conv.id}:${agentId}:${conv.mode}`, projectPath: orch._root(conv), async applyModelEffort() {},
    async send(prompt) {
      prompts.push(prompt);
      if (conv.mode === 'work') { live.work++; live.maxWork = Math.max(live.maxWork, live.work); }
      await new Promise((r) => setTimeout(r, 5));
      if (conv.mode === 'work') live.work--;
      return { text: reply(agentId), result: {} };
    },
  });
  return { orch, state, msgs, live, prompts };
}

test('Làm việc chạy lần lượt cả task lẫn chat tay; Thảo luận không phải chờ', async () => {
  const { orch, state, msgs, live } = fakeOrch(['a', 'b', 'c']);
  state.settings.modes.work.concurrency = 'serial';
  const t1 = orch.createTask({ title: 'việc 1', owner: 'a' });
  const t2 = orch.createTask({ title: 'việc 2', owner: 'b' });
  const manual = orch.createConversation({ agents: ['c'], mode: 'work' });
  const talk = orch.createConversation({ agents: ['c'], mode: 'discuss' });
  const runs = [orch.runTask(t1.id), orch.runTask(t2.id), orch.send({ convId: manual.id, text: 'sửa file X' })];
  assert.equal(state.tasks[t2.id].status, 'queued');
  assert.ok(msgs[manual.id].some((m) => m.role === 'system' && m.text.startsWith('Đang chờ lượt')));
  const talkDone = orch.send({ convId: talk.id, text: 'hỏi nhanh' }).then(() => live.work); // không bị xếp hàng
  assert.equal(await talkDone, 1); // xong khi việc 1 còn đang chạy
  await Promise.all(runs);
  assert.equal(live.maxWork, 1);
  assert.equal(state.tasks[t1.id].status, 'done');
  assert.equal(state.tasks[t2.id].status, 'done');
  assert.equal(orch.workBusy, 0);
});

test('task xong kèm HANDOFF tự giao tiếp cho người sau, kèm kết quả; quá 3 bước thì chỉ tạo, không chạy', async () => {
  const chain = ['a', 'b', 'c', 'd', 'e'];
  const { orch, state } = fakeOrch(chain, (id) => `ĐÃ LÀM: phần của ${id}\nTRẠNG THÁI: xong${id === 'e' ? '' : `\nHANDOFF: @${chain[chain.indexOf(id) + 1]} — làm tiếp sau ${id}`}`);
  const t = orch.createTask({ title: 'làm khung', owner: 'a' });
  await orch.runTask(t.id);
  await new Promise((r) => setTimeout(r, 80)); // task con chạy nền, lần lượt qua hàng chờ
  const byOwner = Object.fromEntries(Object.values(state.tasks).map((x) => [x.owner, x]));
  assert.equal(byOwner.b.parent, t.id);
  assert.equal(byOwner.b.title, 'làm tiếp sau a');
  assert.ok(byOwner.b.context.includes('phần của a'));
  assert.deepEqual(['b', 'c', 'd'].map((o) => [byOwner[o].depth, byOwner[o].status]), [[1, 'done'], [2, 'done'], [3, 'done']]);
  assert.deepEqual([byOwner.e.depth, byOwner.e.status], [4, 'todo']); // bước thứ 4: tạo nhưng chờ bạn chạy
});

test('task bị chặn hoặc không chạy được thì về Chưa chạy, không kẹt Chờ lượt', async () => {
  const { orch, state } = fakeOrch(['a']);
  const t = orch.createTask({ title: 'việc', owner: 'a' });
  orch.usage.plan = { fiveHour: { pct: 95 } }; // vượt ngưỡng 80%
  assert.deepEqual(await orch.runTask(t.id), { blocked: 'budget' });
  assert.equal(state.tasks[t.id].status, 'todo');
  orch.usage.plan = {};
  orch.running.set(t.convId, { stop: false }); // cuộc trò chuyện đang bận
  await assert.rejects(orch.runTask(t.id));
  assert.equal(state.tasks[t.id].status, 'todo');
});

test('nhóm cuộc trò chuyện: tạo, đổi tên/biểu tượng, xếp vào nhóm, xoá nhóm thì về Chưa xếp nhóm', () => {
  const { orch, state } = fakeOrch(['a', 'b']);
  const g = orch.createGroup({ name: '  Game jigsaw  ', icon: '🎮' });
  assert.deepEqual([g.name, g.icon], ['Game jigsaw', '🎮']);
  assert.throws(() => orch.createGroup({ name: '   ' }));
  const c = orch.createConversation({ agents: ['a', 'b'], groupId: g.id });
  assert.equal(c.groupId, g.id);
  assert.equal(orch.createConversation({ agents: ['a', 'b'], groupId: 'khong-co' }).groupId, null);
  assert.throws(() => orch.updateConversation(c.id, { groupId: 'khong-co' }));
  orch.updateGroup(g.id, { name: 'Jigsaw v2', icon: '👨‍💻🧩' });
  assert.deepEqual([state.convGroups[g.id].name, state.convGroups[g.id].icon], ['Jigsaw v2', '👨‍💻']);
  orch.deleteGroup(g.id);
  assert.equal(state.conversations[c.id].groupId, null);
  assert.equal(state.convGroups[g.id], undefined);
});

test('wantsDetail nhận cả chữ có dấu và không dấu', () => {
  assert.equal(wantsDetail('Giải thích chi tiết hơn được không'), true);
  assert.equal(wantsDetail('noi ro hon y 2'), true);
  assert.equal(wantsDetail('Cơ chế này ổn không?'), false);
});

test('#[tên] nhắc lại cuộc trò chuyện khác: tìm đúng cuộc, chèn bộ nhớ trước khi agent trả lời', async () => {
  assert.deepEqual(parseRefs('dùng GDD ở #[Game ghép hình] và #[Họp v2], lại #[Game ghép hình]; # thường #[ ]'), ['Game ghép hình', 'Họp v2']);
  const { orch, state, msgs, prompts } = fakeOrch(['gd', 'qa']);
  const old1 = orch.createConversation({ title: 'Game ghép hình', agents: ['qa'] });
  const old2 = orch.createConversation({ title: 'Game ghép hình', agents: ['gd'] }); // trùng tên, có @gd
  state.conversations[old1.id].updatedAt = Date.now() + 1000; // old1 mới hơn nhưng không có @gd
  const now = orch.createConversation({ agents: ['gd', 'qa'], type: 'group', host: 'qa' });
  orch.memory = async (id) => ({ text: `MEM-${id}`, count: 3 });
  await orch.send({ convId: now.id, text: '@gd dùng plan ở #[game ghép hình] và #[Không có]' });
  const m = msgs[now.id];
  assert.deepEqual(m[0].refs, [{ id: old2.id, title: 'game ghép hình' }]);
  assert.ok(m.some((x) => x.role === 'system' && x.text.includes('#[Không có]')));
  const mem = m.find((x) => x.kind === 'memory');
  assert.equal(mem.text, `MEM-${old2.id}`);
  assert.ok(m.indexOf(mem) < m.findIndex((x) => x.role === 'agent'));
  assert.ok(prompts[0].includes(`[bộ nhớ từ cuộc trò chuyện "game ghép hình"`) && prompts[0].includes(`MEM-${old2.id}`));
  // chọn từ gợi ý thì dùng đúng id được chọn
  await orch.send({ convId: now.id, text: '@gd xem #[Game ghép hình]', turn: { refs: { 'Game ghép hình': old1.id } } });
  assert.equal(msgs[now.id].filter((x) => x.kind === 'memory').at(-1).text, `MEM-${old1.id}`);
});

test('bộ nhớ cache tới tin cuối, xoá cuộc trò chuyện thì xoá bộ nhớ', async () => {
  const { orch, state, msgs } = fakeOrch(['a']);
  const c = orch.createConversation({ agents: ['a'] });
  msgs[c.id] = [{ id: 'm1', role: 'user', text: 'x' }];
  state.memories[c.id] = { upto: 'm1', text: 'CŨ', count: 1 };
  assert.equal((await orch.memory(c.id)).text, 'CŨ');
  assert.equal((await orch.memory(orch.createConversation({ agents: ['a'] }).id)).count, 0); // trống: không gọi model
  orch.deleteConversation(c.id);
  assert.equal(state.memories[c.id], undefined);
});

test('sau lượt Làm việc, file agent vừa tạo (kể cả qua Bash) vào danh sách File; Thảo luận thì không quét', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-orch-'));
  let n = 0;
  const { orch, state } = fakeOrch(['gd'], () => { fs.mkdirSync(path.join(root, 'docs'), { recursive: true }); fs.writeFileSync(path.join(root, 'docs', `f${++n}.pdf`), 'x'); return 'ĐÃ LÀM: x\nTRẠNG THÁI: xong'; });
  orch.projectPath = root; state.files = {};
  const work = orch.createConversation({ agents: ['gd'], mode: 'work' });
  await orch.send({ convId: work.id, text: 'xuất pdf' });
  assert.deepEqual(Object.values(state.files).map((f) => [f.path, f.agentId, f.convIds]), [['docs/f1.pdf', 'gd', [work.id]]]);
  const talk = orch.createConversation({ agents: ['gd'], mode: 'discuss' });
  await orch.send({ convId: talk.id, text: 'hỏi' });
  assert.equal(Object.keys(state.files).length, 1);
});

test('agent thấy lại câu của chính mình khi phiên chưa có: đổi chế độ, làm mới phiên; cùng phiên thì không gửi lặp', async () => {
  for (const id of ['dev', 'claude']) { // @claude 1-1 dựng prompt theo nhánh riêng
    let n = 0;
    const { orch, prompts } = fakeOrch(['dev'], () => `TRA-LOI-${++n}.`);
    const c = orch.createConversation({ agents: [id] });
    const say = async (text) => { await orch.send({ convId: c.id, text }); return prompts.at(-1); };
    await say('lên kế hoạch');
    assert.ok(!(await say('thêm ý')).includes('TRA-LOI-')); // cùng phiên: đã có sẵn
    orch.updateConversation(c.id, { mode: 'work' });
    const work = await say('ok làm đi');
    assert.ok(work.includes('TRA-LOI-1.') && work.includes('TRA-LOI-2.'));
    assert.ok(!(await say('làm tiếp')).includes('TRA-LOI-'));
    orch.updateConversation(c.id, { mode: 'discuss' }); // về phiên Thảo luận cũ: chỉ thiếu câu nói lúc Làm việc
    const back = await say('kết quả sao?');
    assert.ok(!back.includes('TRA-LOI-2.') && back.includes('TRA-LOI-3.') && back.includes('TRA-LOI-4.'));
    orch.resetSession(`${c.id}:${id}:discuss`);
    assert.ok((await say('nhắc lại')).includes('TRA-LOI-1.'));
  }
});

test('biên bản do chính agent chốt: gửi lại ở phiên mới, không gửi lại trong phiên đã chốt', async () => {
  const { orch, prompts } = fakeOrch(['dev', 'qa'], () => 'BIÊN BẢN\nQUYẾT ĐỊNH:\n- dùng SQLite');
  const c = orch.createConversation({ agents: ['dev', 'qa'], host: 'dev' });
  await orch.send({ convId: c.id, text: 'chốt đi' });
  await orch.send({ convId: c.id, text: 'cảm ơn' });
  assert.ok(!prompts.at(-1).includes('dùng SQLite'));
  orch.updateConversation(c.id, { mode: 'work' });
  await orch.send({ convId: c.id, text: 'làm đi' });
  assert.ok(prompts.at(-1).includes('[biên bản do @dev chốt]') && prompts.at(-1).includes('dùng SQLite'));
});

test('chi phí: mở lại app rồi chat tiếp thì không cộng lại các lượt cũ; làm mới phiên thì đếm từ 0', async () => {
  const { orch, state } = fakeOrch(['dev']); delete orch._session; // dùng AgentSession thật, chỉ thay luồng tin của SDK
  const c = orch.createConversation({ agents: ['dev'], mode: 'work' }); const key = `${c.id}:dev:work`;
  const run = async (...results) => { // mỗi lần gọi = một lần mở app
    orch.sessions.clear(); const s = orch._session(c, 'dev', {}, null);
    s.q = { async *[Symbol.asyncIterator]() { for (const t of results) yield { type: 'result', subtype: 'success', session_id: 's1', total_cost_usd: t }; }, getContextUsage: async () => null };
    const costs = []; s.on('result', (r) => costs.push(+r.cost.toFixed(4))); await s._consume(); return costs;
  };
  assert.deepEqual(await run(0.14, 0.16), [0.14, 0.02]);
  assert.deepEqual(await run(0.55, 0, 0.6), [0.39, 0, 0.05]); // tổng tiếp tục từ 0.16; lượt lỗi báo 0 không làm mất mốc
  assert.equal(state.sessions[key].totals.cost.toFixed(4), '0.6000');
  delete state.sessions[key].costTotal; // dữ liệu lưu từ bản cũ: lấy totals làm mốc
  assert.deepEqual(await run(0.7), [0.1]);
  orch.sessions.clear(); orch.resetSession(key);
  assert.equal(orch._session(c, 'dev', {}, null).resumeId, null); // phiên mới: start() đặt mốc về 0
  assert.equal(state.sessions[key].totals.cost.toFixed(4), '0.7000');
});

test('kho file: thêm (tương đối/tuyệt đối, không trùng), chặn file ngoài project, xoá; @f:[...] thành đường dẫn đầy đủ trong prompt', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-refs-')));
  fs.mkdirSync(path.join(root, 'design')); fs.writeFileSync(path.join(root, 'design', 'gdd.md'), '# x');
  const { orch, state, prompts } = fakeOrch(['gd']);
  orch.projectPath = root; state.fileRefs = [];
  orch.addFileRefs(['design/gdd.md', path.join(root, 'design', 'gdd.md')]);
  assert.deepEqual(state.fileRefs.map((r) => r.path), ['design/gdd.md']);
  assert.throws(() => orch.addFileRefs(['design/gdd.md', '../../etc/hosts']), /ngoài project|Không thấy/);
  assert.throws(() => orch.addFileRefs(['nope.md']), /Không thấy/);
  assert.equal(state.fileRefs.length, 1);
  const c = orch.createConversation({ agents: ['gd'] });
  await orch.send({ convId: c.id, text: 'đọc @f:[design/gdd.md] rồi góp ý' });
  assert.ok(prompts[0].includes(`file design/gdd.md (${path.join(root, 'design', 'gdd.md')})`));
  orch.removeFileRef('design/gdd.md');
  assert.deepEqual(state.fileRefs, []);
});

test('Làm việc song song có khoá file: chạy cùng lúc, file đang có người sửa thì người khác bị chặn tới hết lượt', async () => {
  const { orch, msgs, live, prompts } = fakeOrch(['a', 'b']);
  const c1 = orch.createConversation({ agents: ['a'], mode: 'work' });
  const c2 = orch.createConversation({ agents: ['b'], mode: 'work' });
  await Promise.all([orch.send({ convId: c1.id, text: 'việc 1' }), orch.send({ convId: c2.id, text: 'việc 2' })]);
  assert.equal(live.maxWork, 2); // mặc định 'locks' = song song
  assert.ok(!(msgs[c1.id] ?? []).concat(msgs[c2.id] ?? []).some((m) => m.text?.startsWith('Đang chờ lượt')));

  // _claim: a giữ gdd.md trong lượt; b bị chặn; a hết lượt thì b nhận được
  orch.sessions.set('k1', { turn: {} }); orch.sessions.set('k2', { turn: {} });
  assert.equal(orch._claim('k1', c1, 'a', '/x/design/gdd.md'), null);
  assert.equal(orch._claim('k1', c1, 'a', '/x/design/gdd.md'), null); // chính mình ghi tiếp
  assert.equal(orch._claim('k2', c2, 'b', '/x/design/gdd.md')?.agentId, 'a');
  assert.equal(orch._claim('k2', c2, 'b', '/y/ngoai-project.md'), null);
  assert.deepEqual(orch.locksView().map((l) => [l.path, l.agentId]), [['design/gdd.md', 'a']]);
  // agent khác được báo trong prompt
  await orch.send({ convId: c2.id, text: 'việc 3' });
  assert.match(prompts.at(-1), /\[điều phối\] File đang được người khác sửa, đừng ghi vào: design\/gdd.md \(@a\)/);
  orch._release('k1');
  assert.equal(orch._claim('k2', c2, 'b', '/x/design/gdd.md'), null);
  orch.sessions.get('k2').turn = null; // người giữ đã hết lượt (vd lỗi trước khi kịp nhả) cũng không chặn mãi
  assert.equal(orch._claim('k1', c1, 'a', '/x/design/gdd.md'), null);
});

test('bản sao riêng: tạo khi Làm việc lần đầu, agent ghi trong bản sao, gộp mới vào project, bỏ thì xoá', async () => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'orch-wt-')));
  const repo = path.join(tmp, 'repo');
  const g = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]);
  fs.mkdirSync(repo); fs.writeFileSync(path.join(repo, 'README.md'), 'x\n'); g('init', '-q'); g('add', '-A'); g('commit', '-qm', 'i');
  let conv;
  const { orch, state, msgs } = fakeOrch(['gd'], () => { const d = path.join(conv.worktree.cwd, 'design'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'gdd.md'), '# GDD\n'); return 'ĐÃ LÀM: gdd\nTRẠNG THÁI: xong'; });
  orch.projectPath = repo; orch.store.dir = tmp; state.files = {};
  state.settings.modes.work.concurrency = 'worktree';
  conv = orch.createConversation({ agents: ['gd'], mode: 'work' });
  await orch.send({ convId: conv.id, text: 'viết gdd' });
  assert.ok(conv.worktree && fs.existsSync(conv.worktree.dir));
  assert.equal(fs.existsSync(path.join(repo, 'design/gdd.md')), false); // project chính chưa đổi
  assert.equal(conv.worktree.changed, 1);
  assert.equal(state.files['design/gdd.md']?.wt, conv.id);
  const r = orch.mergeWorktree(conv.id);
  assert.deepEqual(r.applied, ['design/gdd.md']);
  assert.equal(fs.readFileSync(path.join(repo, 'design/gdd.md'), 'utf8'), '# GDD\n');
  assert.equal(state.files['design/gdd.md'].wt, null);
  assert.match(msgs[conv.id].at(-1).text, /Đã gộp 1 file/);
  const dir = conv.worktree.dir;
  orch.discardWorktree(conv.id);
  assert.equal(conv.worktree, undefined); assert.equal(fs.existsSync(dir), false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('cùng một cuộc: agent đang chạy vẫn gọi được agent khác chạy song song; gọi lại đúng agent đang bận thì xếp hàng', async () => {
  const { orch, msgs } = fakeOrch(['a', 'b']);
  const live = new Set(); let overlap = false; const order = [];
  orch._session = (conv, agentId) => ({
    key: `${conv.id}:${agentId}:${conv.mode}`, projectPath: '/x', async applyModelEffort() {},
    async send() {
      if (live.size) overlap = true;
      if (live.has(agentId)) throw new Error('Agent đang bận');
      live.add(agentId); order.push(`${agentId}+`);
      await new Promise((r) => setTimeout(r, 15));
      live.delete(agentId); order.push(`${agentId}-`);
      return { text: `xong ${agentId}`, result: {} };
    },
  });
  const c = orch.createConversation({ agents: ['a', 'b'], mode: 'discuss' });
  const r1 = orch.send({ convId: c.id, text: '@a việc dài' });
  await new Promise((r) => setTimeout(r, 2));
  const r2 = orch.send({ convId: c.id, text: '@b việc khác' }); // không còn lỗi "đang chạy"
  const r3 = orch.send({ convId: c.id, text: '@a thêm việc nữa' });
  await Promise.all([r1, r2, r3]);
  assert.ok(overlap, 'a và b chạy cùng lúc');
  assert.deepEqual(order.filter((x) => x.startsWith('a')), ['a+', 'a-', 'a+', 'a-']); // a không bao giờ chạy 2 lượt chồng nhau
  assert.ok(msgs[c.id].some((m) => m.role === 'system' && m.text.startsWith('@a đang trả lời tin trước')));
  assert.equal(msgs[c.id].filter((m) => m.role === 'agent').length, 3);
  assert.equal(orch.running.has(c.id), false);
  assert.equal(orch._turnP.size, 0);
});

test('phòng ban: mặc định theo roster, xếp lại, đổi tên; cuộc nhắn tin của phòng luôn khớp thành viên; xoá phòng thì về roster', () => {
  const { orch, state } = fakeOrch([{ id: 'a', group: 'Design' }, { id: 'b', group: 'Design' }, { id: 'c', group: 'QA' }]);
  assert.deepEqual(orch.deptMembers('Design'), ['a', 'b']);
  const c = orch.deptChat('Design');
  assert.deepEqual([c.type, c.agents], ['group', ['a', 'b']]);
  orch.assignDept(['c'], 'Design');
  assert.deepEqual(state.conversations[c.id].agents, ['a', 'b', 'c']);
  assert.equal(orch.deptChat('Design').id, c.id);
  assert.throws(() => orch.assignDept(['x'], 'Design'));
  orch.assignDept(['a'], 'Combat'); // phòng mới tự tạo
  assert.deepEqual(state.conversations[c.id].agents, ['b', 'c']);
  assert.ok(orch.deptNames().includes('Combat'));
  orch.updateDept('Design', { name: 'Thiết kế', icon: '🎨' });
  assert.deepEqual(orch.deptMembers('Thiết kế'), ['b', 'c']);
  assert.equal(state.conversations[c.id].title, '🎨 Phòng Thiết kế');
  assert.throws(() => orch.updateDept('Thiết kế', { name: 'Combat' }));
  assert.throws(() => orch.createDept({ name: 'Combat' }));
  orch.deleteDept('Thiết kế');
  assert.deepEqual([orch.deptMembers('Design'), orch.deptMembers('QA')], [['b'], ['c']]);
  orch.assignDept(['a'], 'Design');
  assert.equal(state.agents.a.dept, undefined); // về đúng phòng roster thì bỏ override
  assert.throws(() => orch.deptChat('Không ai'));
});

test('bot quản lý: chặn id agent bịa, tạo phòng họp trong nhóm (chưa có thì tạo), sửa thành viên, xem đội', () => {
  const { orch, state } = fakeOrch(['producer', 'a', 'b']);
  const act = managerActions(orch);
  assert.throws(() => act.create_conversation({ title: 'x', agents: ['ma'] }), /Không có agent: ma/);
  const m = act.create_conversation({ title: 'Họp combat', agents: ['producer', 'a'], kind: 'meeting', group: 'Combat' });
  assert.deepEqual([m.kind, m.group, m.host], ['họp', 'Combat', 'producer']);
  assert.equal(Object.keys(state.convGroups).length, 1);
  act.create_conversation({ title: 'Hỏi nhanh', agents: ['a'], group: 'combat' }); // trùng tên nhóm (khác hoa thường) thì dùng lại
  assert.equal(Object.keys(state.convGroups).length, 1);
  const u = act.update_conversation({ conversation: 'họp combat', add: ['b'], remove: ['a'], group: '' });
  assert.deepEqual([u.members, u.group], [['producer', 'b'], null]);
  assert.throws(() => act.update_conversation({ conversation: 'không có' }));
  act.assign_department({ agents: ['a', 'b'], department: 'Gameplay' });
  const o = act.team_overview();
  assert.equal(o.departments.find((d) => d.name === 'Gameplay').members, 2);
  assert.equal(o.conversations.length, 2);
});

test('bot quản lý tạo agent: ghi file agent (không ghi đè), chặn id/công cụ sai, đặt tên, xếp phòng', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const matter = (await import('gray-matter')).default;
  const list = ['producer'];
  const { orch, state } = fakeOrch(list);
  orch.projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'mgr-'));
  orch.rescan = () => list.push(...fs.readdirSync(path.join(orch.projectPath, '.claude/agents')).map((f) => f.replace('.md', '')).filter((id) => !list.includes(id)));
  const act = managerActions(orch);
  assert.throws(() => act.create_agent({ id: 'Sound Designer', description: 'x', prompt: 'y' }), /id chỉ gồm/);
  assert.throws(() => act.create_agent({ id: 'producer', description: 'x', prompt: 'y' }), /Đã có agent/);
  assert.throws(() => act.create_agent({ id: 'sfx', description: 'x', prompt: 'y', tools: ['Hack'] }), /Công cụ không hợp lệ/);
  const r = act.create_agent({ id: 'sound-designer', description: 'Thiết kế âm thanh:\n SFX, nhạc', prompt: 'Bạn là sound designer.', tools: ['Read', 'Write'], model: 'sonnet', department: 'Âm thanh', name: 'Âm thanh', avatar: '🔊' });
  assert.equal(r.file, path.join('.claude', 'agents', 'sound-designer.md'));
  const f = matter(fs.readFileSync(path.join(orch.projectPath, r.file), 'utf8'));
  assert.deepEqual(f.data, { name: 'sound-designer', description: 'Thiết kế âm thanh: SFX, nhạc', tools: 'Read, Write', model: 'sonnet' });
  assert.equal(f.content.trim(), 'Bạn là sound designer.');
  assert.deepEqual(state.agents['sound-designer'], { displayName: 'Âm thanh', avatar: '🔊', dept: 'Âm thanh' });
  assert.deepEqual(orch.deptMembers('Âm thanh'), ['sound-designer']);
  assert.throws(() => act.create_agent({ id: 'sound-designer', description: 'x', prompt: 'y' }), /Đã có/);
  fs.rmSync(orch.projectPath, { recursive: true, force: true });
});

test('bot quản lý sửa agent: đổi avatar, giới thiệu; giữ phần khác, chặn đầu vào sai, báo giao diện', () => {
  const { orch, state } = fakeOrch(['a', 'b']);
  const scan = { agents: [{ id: 'a', hash: 'h1', description: 'Mô tả', tools: ['Read'], body: 'Prompt' }, { id: 'b', hash: 'h2', description: '', tools: [], body: '' }] };
  orch.getScan = () => scan; const sent = []; orch.emit = (ev, d) => sent.push([ev, d.agentId]);
  state.agents.a = { displayName: 'An', avatar: 'data:image/png;base64,xxx' };
  const act = managerActions(orch);
  assert.equal(act.get_agent({ id: 'a' }).avatar, '(ảnh tải lên)');
  for (const bad of [{ id: 'ma', avatar: '🎨' }, { id: 'a' }, { id: 'a', avatar: 'abc' }, { id: 'a', avatar: '' }, { id: 'a', avatar: '🎨', intro: ' ' }]) assert.throws(() => act.update_agent(bad));
  assert.equal(state.agents.a.avatar, 'data:image/png;base64,xxx'); assert.deepEqual(sent, []); // lỗi thì không đổi gì
  act.update_agent({ id: 'a', avatar: '👨‍💻🎨' });
  assert.deepEqual([state.agents.a, state.profiles.a], [{ displayName: 'An', avatar: '👨‍💻' }, undefined]);
  act.update_agent({ id: 'a', intro: ' **Giới thiệu** x ' });
  assert.deepEqual([state.profiles.a.hash, state.profiles.a.text, state.agents.a.avatar], ['h1', '**Giới thiệu** x', '👨‍💻']);
  assert.deepEqual(sent, [['agent.updated', 'a'], ['agent.profile', 'a']]);
  assert.deepEqual(act.team_overview().agents.map((x) => [x.id, x.avatar, x.hasIntro]), [['a', '👨‍💻', true], ['b', null, false]]);
  scan.agents[0].hash = 'h3'; assert.equal(act.get_agent({ id: 'a' }).intro, null); // file agent đổi: cần viết lại
});
