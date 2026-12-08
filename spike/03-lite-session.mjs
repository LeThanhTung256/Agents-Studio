// GĐ 2 · Đo token khởi động phiên Thảo luận theo 3 cấu hình (1 lượt ngắn, sonnet/low, không lưu phiên):
//   A = phiên nhẹ hiện tại của app  ·  B = siêu nhẹ (không CLAUDE.md/hook/skill, agent truyền thẳng)  ·  C = B + hồ sơ rút gọn
// Chạy: node 03-lite-session.mjs ../Templete [agent]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import matter from 'gray-matter';
import { query } from '@anthropic-ai/claude-agent-sdk';

const project = path.resolve(process.argv[2] ?? '../Templete');
const agentId = process.argv[3] ?? 'producer';
const { data: fm, content: body } = matter(fs.readFileSync(path.join(project, '.claude/agents', agentId + '.md'), 'utf8'));
const TOOLS = ['Read', 'Grep', 'Glob'];
const MARK = '[OK-APPEND]';
const RULES = `Tối đa 5 câu. Vào thẳng ý. Kết thúc câu trả lời bằng ${MARK}.`;
const QUESTION = 'Giới thiệu bạn và vai trò của bạn trong dự án, đúng 1 câu, tiếng Việt.';

// Hồ sơ rút gọn do app đã sinh (nếu có), không thì lấy 1500 ký tự đầu của body
function profileText() {
  const dir = process.env.STUDIO_DATA_DIR ?? path.join(os.homedir(), 'Library/Application Support/agents-studio');
  const id = crypto.createHash('sha1').update(project).digest('hex').slice(0, 12);
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'studio-data/projects', id, 'state.json'), 'utf8')).profiles[agentId].text; } catch { return null; }
}
const profile = profileText();
const brief = (() => { try { return fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').split('\n').slice(0, 6).join(' ').slice(0, 600); } catch { return ''; } })();

const base = { cwd: project, model: 'sonnet', effort: 'low', persistSession: false, maxTurns: 2, stderr: () => {} };
const ultra = (prompt) => ({
  ...base, settingSources: [], tools: TOOLS, skills: [], strictMcpConfig: true, mcpServers: {},
  env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  agents: { [agentId]: { description: String(fm.description ?? agentId), prompt, tools: TOOLS } }, agent: agentId,
  systemPrompt: { type: 'preset', preset: 'claude_code', append: `Bối cảnh dự án: ${brief}\n${RULES}` },
});
const configs = {
  A: { ...base, settingSources: ['project', 'local'], tools: TOOLS, skills: [], strictMcpConfig: true, mcpServers: {}, env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }, agent: agentId },
  B: ultra(body),
  C: ultra(profile ?? body.slice(0, 1500)),
};

function channel() {
  const items = []; let wake; let done = false;
  return {
    push(text) { items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); wake?.(); },
    end() { done = true; wake?.(); },
    async *iterable() { while (true) { if (items.length) { yield items.shift(); continue; } if (done) return; await new Promise((r) => (wake = r)); wake = null; } },
  };
}

async function run(name, options) {
  const input = channel(); input.push(QUESTION);
  const q = query({ prompt: input.iterable(), options });
  const row = { cfg: name };
  let text = '';
  try {
    for await (const m of q) {
      if (m.type === 'system' && m.subtype === 'init') Object.assign(row, { tools: m.tools?.length, skills: m.skills?.length, agents: m.agents?.length, mcp: m.mcp_servers?.length });
      if (m.type === 'assistant') for (const b of m.message.content ?? []) if (b.type === 'text') text += b.text;
      if (m.type === 'result') {
        const u = m.usage ?? {};
        Object.assign(row, { in: u.input_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens, out: u.output_tokens, cost: +(m.total_cost_usd ?? 0).toFixed(4) });
        row.prompt = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        try { const c = await q.getContextUsage({ detail: 'summary' }); row.context = c.totalTokens; } catch { /* bỏ qua */ }
        input.end();
      }
    }
  } catch (e) { row.error = e.message; }
  row.appendWorks = name === 'A' ? '—' : text.includes(MARK);
  row.reply = text.replace(/\s+/g, ' ').slice(0, 140);
  return row;
}

console.log(`Agent: ${agentId} · body ${body.length} ký tự · hồ sơ rút gọn: ${profile ? profile.length + ' ký tự' : 'không có (dùng 1500 ký tự đầu)'}`);
const rows = [];
for (const [k, o] of Object.entries(configs)) { console.log('Đang chạy', k, '…'); rows.push(await run(k, o)); }
console.table(rows.map(({ reply, ...r }) => r));
for (const r of rows) console.log(`${r.cfg}: ${r.reply}${r.error ? ' · LỖI ' + r.error : ''}`);
const a = rows[0].prompt;
if (a) for (const r of rows.slice(1)) if (r.prompt) console.log(`${r.cfg} so với A: ${Math.round((1 - r.prompt / a) * 100)}% ít token prompt hơn`);
fs.writeFileSync('lite-session-report.json', JSON.stringify({ project, agentId, at: new Date().toISOString(), rows }, null, 2));
