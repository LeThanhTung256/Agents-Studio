// Bot quản lý: một phiên Claude không vai trò agent, chỉ có công cụ "studio" để sắp xếp đội
// (phòng ban, nhóm cuộc trò chuyện, cuộc trò chuyện, phòng họp). Không đọc/sửa file project, không tự nhắn agent.
import fs from 'node:fs';
import path from 'node:path';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import matter from 'gray-matter';
import { z } from 'zod';

export const MANAGER_ID = 'manager-bot';
const AGENT_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch', 'TodoWrite', 'Skill', 'Task'];
export const MANAGER_PROMPT = `Bạn là Bot quản lý của AgentsStudio: giúp Tùng (người dùng) tổ chức đội AI agent.
Bạn chỉ làm việc qua các công cụ studio: xem đội, tạo agent mới, sửa avatar và phần giới thiệu của agent, tạo/sửa/xoá phòng ban, xếp agent vào phòng, tạo nhóm cuộc trò chuyện, tạo cuộc trò chuyện hoặc phòng họp, sửa cuộc trò chuyện.
- Chưa biết đội có ai thì gọi team_overview trước. Chỉ dùng id agent có trong team_overview, chọn người theo chuyên môn.
- Yêu cầu mơ hồ (vd "lập phòng họp về combat") thì tự chọn người hợp lý rồi làm luôn, báo lại đã chọn ai.
- Bạn không gửi tin cho agent và không làm việc chuyên môn thay họ: tạo xong thì bảo Tùng mở cuộc trò chuyện đó để nhắn.
- Tạo agent (bot) mới: chọn id tiếng Anh dạng gạch ngang theo vai trò (vd sound-designer); description 1-2 câu nói rõ khi nào nên giao việc cho agent này; prompt là hồ sơ vai trò 150-400 từ (vai trò, trách nhiệm, phạm vi không làm, cách phối hợp với agent khác, cách báo kết quả); chỉ cấp công cụ cần thiết (chỉ bàn/tư vấn: Read, Grep, Glob; cần viết tài liệu/code: thêm Write, Edit; Bash chỉ khi thật cần); xếp vào phòng ban phù hợp. Đã có agent cùng vai trò thì báo Tùng thay vì tạo trùng.
- Viết hoặc sửa giới thiệu của agent: gọi get_agent đọc hồ sơ trước, chỉ viết điều có trong hồ sơ, tiếng Việt, đúng 3 mục: **Giới thiệu** (1-2 câu), **Chức năng chính** (3-5 gạch đầu dòng), **Nên giao khi** (2-3 gạch đầu dòng). Đã có giới thiệu hoặc avatar thì chỉ thay khi Tùng yêu cầu.
- Không xoá gì khi Tùng chưa nói rõ.
- Trả lời tiếng Việt, ngắn: đã làm gì, tên cuộc/phòng vừa tạo.`;

// Các thao tác thuần (test được không cần SDK). Lỗi ném ra thành kết quả lỗi cho model đọc.
export function managerActions(orch) {
  const st = () => orch.state;
  const agentIds = () => orch._agentIds();
  const checkAgents = (ids = []) => {
    const bad = ids.filter((id) => !agentIds().includes(id));
    if (bad.length) throw new Error(`Không có agent: ${bad.join(', ')}. Gọi team_overview để xem id đúng.`);
    return ids;
  };
  const groupId = (g) => {
    if (!g) return null;
    const found = Object.values(st().convGroups).find((x) => x.id === g || x.name.toLowerCase() === String(g).toLowerCase());
    return (found ?? orch.createGroup({ name: g })).id; // chưa có nhóm tên đó thì tạo
  };
  const conv = (c) => {
    const all = Object.values(st().conversations);
    const found = all.find((x) => x.id === c) ?? all.find((x) => x.title.toLowerCase() === String(c).toLowerCase());
    if (!found) throw new Error(`Không thấy cuộc trò chuyện "${c}"`);
    return found;
  };
  const agent = (id) => { checkAgents([id]); return orch.getScan().agents.find((a) => a.id === id); };
  const avatarOf = (id) => { const v = st().agents[id]?.avatar; return v?.startsWith('data:') ? '(ảnh tải lên)' : v ?? null; }; // không đưa cả ảnh base64 cho model
  const introOf = (a) => (st().profiles[a.id]?.hash === a.hash ? st().profiles[a.id]?.text : null) ?? null; // file agent đã đổi thì giới thiệu cũ coi như thiếu, như giao diện
  const view = (c) => ({ id: c.id, title: c.title, members: c.agents, kind: c.kind === 'meeting' ? 'họp' : 'hỏi đáp', mode: c.mode, host: c.host, group: st().convGroups[c.groupId]?.name ?? null });
  return {
    team_overview: () => ({
      agents: (orch.getScan()?.agents ?? []).filter((a) => !a.error && !st().agents[a.id]?.hidden)
        .map((a) => ({ id: a.id, dept: orch.deptOf(a), role: (a.domain || a.description || '').slice(0, 120), avatar: avatarOf(a.id), hasIntro: !!introOf(a) })),
      departments: orch.deptNames().map((name) => ({ name, members: orch.deptMembers(name).length })),
      conversationGroups: Object.values(st().convGroups).map((g) => g.name),
      conversations: Object.values(st().conversations).filter((c) => !c.taskId && !c.agents.includes(MANAGER_ID)).slice(0, 60).map(view),
    }),
    // Ghi file .claude/agents/<id>.md (không ghi đè), quét lại ngay để các bước sau dùng được id mới
    create_agent: ({ id, name, description, prompt, tools = ['Read', 'Grep', 'Glob'], model, department, avatar }) => {
      if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id ?? '')) throw new Error('id chỉ gồm chữ thường không dấu, số, gạch ngang (2-40 ký tự), vd sound-designer');
      if (['claude', MANAGER_ID].includes(id) || agentIds().includes(id)) throw new Error(`Đã có agent ${id}`);
      const bad = tools.filter((t) => !AGENT_TOOLS.includes(t));
      if (bad.length) throw new Error(`Công cụ không hợp lệ: ${bad.join(', ')}. Chọn trong: ${AGENT_TOOLS.join(', ')}`);
      if (!description?.trim() || !prompt?.trim()) throw new Error('Cần description và prompt');
      const file = path.join(orch.studioPath, '.claude', 'agents', id + '.md');
      if (fs.existsSync(file)) throw new Error(`Đã có file ${path.relative(orch.studioPath, file)}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const data = { name: id, description: description.trim().replace(/\s+/g, ' '), tools: tools.join(', ') };
      if (model && model !== 'inherit') data.model = model;
      fs.writeFileSync(file, matter.stringify(prompt.trim() + '\n', data), { flag: 'wx' });
      orch.rescan?.();
      if (name || avatar) {
        const o = { ...(st().agents[id] ?? {}), ...(name ? { displayName: name.trim().slice(0, 40) } : {}), ...(avatar ? { avatar: orch._groupFields({ icon: avatar }).icon } : {}) };
        st().agents[id] = o; orch.save(); orch.emit('agent.updated', { agentId: id, override: o });
      }
      if (department) orch.assignDept([id], department);
      return { id, file: path.relative(orch.studioPath, file), department: department ?? null };
    },
    get_agent: ({ id }) => { const a = agent(id); return { id, name: st().agents[id]?.displayName ?? id, description: a.description, tools: a.tools, avatar: avatarOf(id), intro: introOf(a), prompt: (a.body ?? '').slice(0, 12000) }; },
    // Chỉ đổi phần hiển thị trong app, không đụng file .claude/agents/<id>.md
    update_agent: ({ id, avatar, intro }) => {
      const a = agent(id);
      if (avatar == null && intro == null) throw new Error('Cần avatar hoặc intro');
      if (avatar != null && !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(avatar)) throw new Error('avatar phải là 1 emoji');
      if (intro != null && !intro.trim()) throw new Error('intro không được trống');
      if (avatar != null) st().agents[id] = { ...st().agents[id], avatar: orch._groupFields({ icon: avatar }).icon };
      if (intro != null) st().profiles[id] = { hash: a.hash, text: intro.trim().slice(0, 4000), at: Date.now() };
      orch.save();
      if (avatar != null) orch.emit('agent.updated', { agentId: id, override: st().agents[id] });
      if (intro != null) orch.emit('agent.profile', { agentId: id, profile: st().profiles[id] });
      return { id, avatar: avatarOf(id), intro: introOf(a) };
    },
    create_department: ({ name, icon }) => orch.createDept({ name, icon }),
    assign_department: ({ agents, department }) => orch.assignDept(checkAgents(agents), department),
    update_department: ({ name, new_name, icon }) => orch.updateDept(name, { name: new_name, icon }),
    delete_department: ({ name }) => { orch.deleteDept(name); return 'đã xoá'; },
    create_conversation_group: ({ name, icon }) => orch.createGroup({ name, icon }),
    create_conversation: ({ title, agents, kind = 'qa', mode = 'discuss', host, group }) => {
      checkAgents(agents);
      if (!agents.length) throw new Error('Cần ít nhất 1 agent');
      if (host && !agents.includes(host)) throw new Error('Chủ trì phải là thành viên');
      return view(orch.createConversation({ title, agents, kind, mode, host, groupId: groupId(group) }));
    },
    update_conversation: ({ conversation, title, add = [], remove = [], host, group, kind }) => {
      const c = conv(conversation); checkAgents([...add, ...(host ? [host] : [])]);
      const patch = {};
      if (title) patch.title = title;
      if (add.length || remove.length) patch.agents = [...new Set([...c.agents, ...add])].filter((a) => !remove.includes(a));
      if (patch.agents && !patch.agents.length) throw new Error('Cuộc trò chuyện phải còn ít nhất 1 người');
      if (host) patch.host = host;
      if (group !== undefined) patch.groupId = group ? groupId(group) : null;
      if (kind) patch.kind = kind;
      return view(orch.updateConversation(c.id, patch));
    },
  };
}

// Cấp mới mỗi lần phiên khởi động (một MCP server chỉ gắn được với một phiên)
export function managerServer(orch) {
  const act = managerActions(orch);
  const run = (name) => async (args) => {
    try { const r = await act[name](args); return { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] }; }
    catch (e) { return { content: [{ type: 'text', text: 'Lỗi: ' + e.message }], isError: true }; }
  };
  const icon = z.string().optional().describe('1 emoji');
  const ids = z.array(z.string()).describe('id agent, lấy từ team_overview');
  return createSdkMcpServer({
    name: 'studio', alwaysLoad: true,
    tools: [
      tool('team_overview', 'Xem đội: agent (id, phòng ban, chuyên môn, avatar, đã có giới thiệu chưa), phòng ban, nhóm cuộc trò chuyện, cuộc trò chuyện hiện có', {}, run('team_overview')),
      tool('create_agent', 'Tạo agent (bot) mới: ghi file .claude/agents/<id>.md trong project, rồi tuỳ chọn xếp phòng ban, đặt tên hiển thị và avatar', {
        id: z.string().describe('chữ thường, gạch ngang, vd sound-designer'), description: z.string().describe('1-2 câu: khi nào nên giao việc cho agent này'),
        prompt: z.string().describe('system prompt: hồ sơ vai trò của agent'), tools: z.array(z.enum(AGENT_TOOLS)).optional().describe('mặc định Read, Grep, Glob'),
        model: z.enum(['sonnet', 'opus', 'haiku', 'inherit']).optional(), department: z.string().optional(), name: z.string().optional().describe('tên hiển thị'), avatar: icon,
      }, run('create_agent')),
      tool('get_agent', 'Đọc hồ sơ một agent: mô tả, prompt, công cụ, avatar và giới thiệu hiện tại', { id: z.string().describe('id agent, lấy từ team_overview') }, run('get_agent')),
      tool('update_agent', 'Sửa avatar (emoji) và/hoặc phần giới thiệu trên hồ sơ của một agent. Chỉ đổi phần hiển thị trong app, không sửa file agent. Trường không truyền thì giữ nguyên.', {
        id: z.string().describe('id agent, lấy từ team_overview'), avatar: icon, intro: z.string().optional().describe('giới thiệu dạng markdown, thay toàn bộ phần cũ'),
      }, run('update_agent')),
      tool('create_department', 'Tạo phòng ban rỗng', { name: z.string(), icon }, run('create_department')),
      tool('assign_department', 'Xếp agent vào phòng ban (chưa có phòng thì tạo). Mỗi agent chỉ thuộc 1 phòng.', { agents: ids, department: z.string() }, run('assign_department')),
      tool('update_department', 'Đổi tên hoặc biểu tượng phòng ban', { name: z.string(), new_name: z.string().optional(), icon }, run('update_department')),
      tool('delete_department', 'Xoá phòng ban; thành viên về phòng mặc định', { name: z.string() }, run('delete_department')),
      tool('create_conversation_group', 'Tạo nhóm để xếp các cuộc trò chuyện (thư mục ở tab Trò chuyện)', { name: z.string(), icon }, run('create_conversation_group')),
      tool('create_conversation', 'Tạo cuộc trò chuyện (kind=qa: hỏi đáp) hoặc phòng họp (kind=meeting: chủ trì gọi người rồi chốt biên bản, cần ≥2 người). 1 agent = nhắn riêng.', {
        title: z.string(), agents: ids, kind: z.enum(['qa', 'meeting']).optional(), mode: z.enum(['discuss', 'work']).optional().describe('discuss: chỉ bàn, không sửa file (mặc định); work: được sửa file'),
        host: z.string().optional().describe('id người chủ trì'), group: z.string().optional().describe('tên nhóm cuộc trò chuyện; chưa có thì tạo'),
      }, run('create_conversation')),
      tool('update_conversation', 'Sửa cuộc trò chuyện: đổi tên, thêm/bớt người, đổi chủ trì, chuyển nhóm (group="" để bỏ nhóm), đổi kind', {
        conversation: z.string().describe('id hoặc tên cuộc trò chuyện'), title: z.string().optional(), add: ids.optional(), remove: ids.optional(),
        host: z.string().optional(), group: z.string().optional(), kind: z.enum(['qa', 'meeting']).optional(),
      }, run('update_conversation')),
    ],
  });
}
