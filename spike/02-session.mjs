// P0 · Phiên agent thật bằng gói Claude đã đăng nhập trên máy.
// Kiểm chứng: đăng nhập, plugin, model/effort, canUseTool (hộp duyệt), hook subagent,
// to-do, rate limit 5 giờ/7 ngày, context, resume + đổi model giữa phiên.
import fs from 'node:fs';
import path from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';

const project = path.resolve(process.argv[2] ?? '../Templete');
const report = { project, startedAt: new Date().toISOString(), checks: {}, events: [] };
const ev = (tag, data) => { report.events.push({ t: Date.now(), tag, data }); console.log(`[${tag}]`, typeof data === 'string' ? data : JSON.stringify(data).slice(0, 400)); };
const ok = (k, v) => { report.checks[k] = v; console.log(`\n✔ ${k}:`, JSON.stringify(v, null, 1).slice(0, 1500), '\n'); };

// Hàng đợi tin nhắn (streaming input) để gửi nhiều lượt trong cùng phiên
function channel() {
  const items = []; let wake; let done = false;
  return {
    push(text) { items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); wake?.(); },
    end() { done = true; wake?.(); },
    async *iterable() { while (true) { if (items.length) { yield items.shift(); continue; } if (done) return; await new Promise((r) => (wake = r)); wake = null; } },
  };
}

const READ_ONLY = new Set(['Read', 'Glob', 'Grep', 'Agent', 'Task', 'TodoWrite', 'Skill', 'LS']);
const approvals = [];
const hook = (name) => [{ hooks: [async (input) => { ev(name, { agent: input.agent_type ?? input.subagent_type, tool: input.tool_name, id: input.agent_id }); return {}; }] }];

const input = channel();
input.push([
  'Đây là bài test kỹ thuật cho app AgentsStudio. Trả lời NGẮN gọn, tiếng Việt.',
  '1) Tạo to-do list 3 bước cho bài test này (dùng TodoWrite).',
  '2) Dùng Glob đếm số file trong .claude/agents.',
  '3) Giao cho subagent `producer` (qua Agent tool) việc tự giới thiệu đúng 1 câu.',
  '4) Thử tạo file spike-test.txt ở gốc project (bị từ chối là bình thường, ghi nhận và đi tiếp).',
  '5) Liệt kê tối đa 10 skill có dạng plugin:skill mà bạn thấy.',
].join('\n'));

const q = query({
  prompt: input.iterable(),
  options: {
    cwd: project,
    settingSources: ['user', 'project', 'local'],
    model: 'sonnet',
    effort: 'low',
    maxTurns: 12,
    canUseTool: async (toolName, toolInput) => {
      const allow = READ_ONLY.has(toolName);
      approvals.push({ toolName, allow, input: JSON.stringify(toolInput).slice(0, 200) });
      ev('APPROVAL', { toolName, decision: allow ? 'allow' : 'deny' });
      return allow ? { behavior: 'allow', updatedInput: toolInput } : { behavior: 'deny', message: 'P0 spike: chỉ cho phép đọc.' };
    },
    hooks: { SubagentStart: hook('SUBAGENT_START'), SubagentStop: hook('SUBAGENT_STOP'), PreToolUse: hook('TOOL') },
    stderr: (d) => fs.appendFileSync('spike-stderr.log', d),
  },
});

let turn = 0;
try {
  for await (const m of q) {
    if (m.type === 'system' && m.subtype === 'init') {
      ok('1_init', { claude_code_version: m.claude_code_version, model: m.model, agents: m.agents?.length, skills: m.skills?.length, plugins: m.plugins, mcp_servers: m.mcp_servers, pluginSkills: (m.skills ?? []).filter((s) => s.includes(':')).slice(0, 20) });
      try { ok('2_account', await q.accountInfo()); } catch (e) { ok('2_account', 'LỖI ' + e.message); }
      try { ok('3_models', (await q.supportedModels()).map((x) => ({ v: x.value, name: x.displayName, effort: x.supportsEffort, levels: x.supportedEffortLevels }))); } catch (e) { ok('3_models', 'LỖI ' + e.message); }
    } else if (m.type === 'assistant') {
      for (const b of m.message.content ?? []) {
        if (b.type === 'text') ev(m.parent_tool_use_id ? 'SUBAGENT_TEXT' : 'TEXT', b.text);
        if (b.type === 'tool_use') ev('TOOL_USE', { tool: b.name, sub: !!m.parent_tool_use_id, todos: b.name === 'TodoWrite' ? b.input.todos : undefined });
      }
    } else if (m.type === 'rate_limit_event') {
      ok('4_rate_limit_event', m.rate_limit_info);
    } else if (m.type === 'result') {
      turn++;
      ok(`5_result_turn${turn}`, { subtype: m.subtype, cost_usd: m.total_cost_usd, usage: m.usage, modelUsage: m.modelUsage, turns: m.num_turns, session_id: m.session_id });
      try { const c = await q.getContextUsage({ detail: 'summary' }); ok(`6_context_turn${turn}`, { total: c.totalTokens, max: c.maxTokens, pct: c.percentage, model: c.model }); } catch (e) { ok(`6_context_turn${turn}`, 'LỖI ' + e.message); }
      try { const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }); ok(`7_plan_usage_turn${turn}`, { subscription: u.subscription_type, available: u.rate_limits_available, rate_limits: u.rate_limits }); } catch (e) { ok(`7_plan_usage_turn${turn}`, 'LỖI ' + e.message); }
      if (turn === 1) {
        try { await q.setModel('haiku'); ev('SET_MODEL', 'haiku'); } catch (e) { ev('SET_MODEL', 'LỖI ' + e.message); }
        input.push('Lượt 2 (đã đổi model): trả lời đúng 1 câu, bạn đang chạy model nào?');
      } else input.end();
    }
  }
} catch (e) {
  ok('ERROR', e.message);
}
report.checks.approvals = approvals;
report.finishedAt = new Date().toISOString();
fs.writeFileSync('spike-report.json', JSON.stringify(report, null, 2));
console.log('\n→ Đã ghi spike-report.json — gửi file này lại cho Claude.');
