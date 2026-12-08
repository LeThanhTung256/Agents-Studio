// Đo token khởi động phiên LÀM VIỆC (1 lượt ngắn, sonnet/low, không lưu phiên):
//   W0 = phiên đầy đủ hiện tại (settings user + project + local)
//   W1 = chỉ settings project + local (giữ hook/skill/rule/.mcp.json của project), bỏ settings, plugin và MCP cấp người dùng
//   W2 = như W0 nhưng tắt connector claude.ai (Gmail, Drive, Calendar…): giữ skill, plugin, unity-mcp cấp người dùng
// Chạy: node 04-work-session.mjs ../Templete [agent]
import fs from 'node:fs';
import path from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';

const project = path.resolve(process.argv[2] ?? '../Templete');
const agentId = process.argv[3] ?? 'prototyper';
const QUESTION = 'Chỉ trả lời đúng 1 chữ: OK';
const base = { cwd: project, model: 'sonnet', effort: 'low', persistSession: false, maxTurns: 2, agent: agentId, stderr: () => {} };
const configs = {
  W0: { ...base, settingSources: ['user', 'project', 'local'] },
  W1: { ...base, settingSources: ['project', 'local'], env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' } },
  W2: { ...base, settingSources: ['user', 'project', 'local'], env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' } },
};
const only = process.argv[4]?.split(',');

async function run(name, options) {
  const row = { cfg: name };
  let text = '';
  try {
    for await (const m of query({ prompt: QUESTION, options })) {
      if (m.type === 'system' && m.subtype === 'init') Object.assign(row, { tools: m.tools?.length, skills: m.skills?.length, agents: m.agents?.length, plugins: m.plugins?.length, mcp: (m.mcp_servers ?? []).map((s) => `${s.name}:${s.status}`).join(' ') || '—' });
      if (m.type === 'assistant') for (const b of m.message.content ?? []) if (b.type === 'text') text += b.text;
      if (m.type === 'result') {
        const u = m.usage ?? {};
        row.prompt = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        Object.assign(row, { out: u.output_tokens, cost: +(m.total_cost_usd ?? 0).toFixed(4) });
      }
    }
  } catch (e) { row.error = e.message; }
  row.reply = text.trim().slice(0, 40);
  return row;
}

const rows = [];
for (const [k, o] of Object.entries(configs)) { if (only && !only.includes(k)) continue; console.log('Đang chạy', k, '…'); rows.push(await run(k, o)); }
for (const r of rows) console.log(JSON.stringify(r));
fs.writeFileSync(only ? `work-session-report-${only.join('-')}.json` : 'work-session-report.json', JSON.stringify({ project, agentId, at: new Date().toISOString(), rows }, null, 2));
