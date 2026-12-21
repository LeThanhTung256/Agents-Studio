// Bọc Claude Agent SDK: mỗi AgentSession là một phiên Claude Code thật (giữ CLAUDE.md, skill, hook, plugin).
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import path from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { claudePath } from './claude.mjs';

export function channel() {
  const items = []; let wake = null; let done = false;
  return {
    push(text) { items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); wake?.(); },
    end() { done = true; wake?.(); },
    async *iterable() {
      while (true) {
        if (items.length) { yield items.shift(); continue; }
        if (done) return;
        await new Promise((r) => (wake = r)); wake = null;
      }
    },
  };
}

export const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label + ': quá thời gian')), ms))]);
const short = (v, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + '…' : s; };
export const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash']);
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']); // cần người trả lời, không bao giờ tự duyệt
// Tự duyệt theo cài đặt project: 'edits' = sửa file trong project, 'all' = mọi thao tác. Duyệt nghiêm ngặt luôn thắng.
export function autoAllowed({ auto, strict, projectPath, studio }, tool, input) {
  const at = (p) => path.resolve(projectPath, p); const under = (p, dir) => (p + path.sep).startsWith(path.resolve(dir) + path.sep);
  if (studio) { // project được link: đọc folder studio (trừ bộ nhớ của người khác/project khác) và bộ nhớ của chính mình thì không cần hỏi
    const p = input?.file_path ?? input?.path;
    if (p && ['Read', 'Grep', 'Glob'].includes(tool) && (under(at(p), studio.memDir) || (tool === 'Read' && under(at(p), studio.path) && !under(at(p), path.join(studio.path, '.claude', 'project-memory'))))) return true;
    if (p && !strict && EDIT_TOOLS.has(tool) && under(at(p), studio.memDir)) return true;
  }
  if (strict || ASK_TOOLS.has(tool) || !auto || auto === 'off') return false;
  if (auto === 'all') return true;
  const fp = input?.file_path ?? input?.notebook_path;
  return auto === 'edits' && EDIT_TOOLS.has(tool) && !!fp && path.resolve(projectPath, fp).startsWith(path.resolve(projectPath) + path.sep);
}
const LITE_TOOLS = ['Read', 'Grep', 'Glob'];

export function describeTool(name, input = {}) {
  if (input.file_path) return `${name} ${input.file_path}`;
  if (input.command) return `${name}: ${short(input.command, 120)}`;
  if (input.pattern) return `${name} "${short(input.pattern, 60)}"`;
  if (input.subagent_type) return `Giao việc cho @${input.subagent_type}: ${short(input.description ?? input.prompt ?? '', 80)}`;
  if (input.skill) return `Skill ${input.skill}`;
  return `${name} ${short(input, 100)}`;
}

// Phiên Claude Code ngầm chỉ để hỏi/điều khiển (không gọi model, không lưu phiên)
export function openControl(projectPath) {
  const input = channel(); const ac = new AbortController();
  const q = query({ prompt: input.iterable(), options: { pathToClaudeCodeExecutable: claudePath(), cwd: projectPath, settingSources: ['user', 'project', 'local'], abortController: ac, persistSession: false, stderr: () => {} } });
  const drain = (async () => { try { for await (const _ of q) { /* bỏ qua */ } } catch { /* abort */ } })();
  return { q, close: () => { input.end(); ac.abort(); return Promise.race([drain, new Promise((r) => setTimeout(r, 1500))]); } };
}

// Connector claude.ai (Gmail, Drive…) nạp sau khi phiên mở ~3 giây: hỏi ngay thì thiếu, nên chờ danh sách ổn định
async function settledMcp(q) {
  for (const t0 = Date.now(); ;) {
    const list = await q.mcpServerStatus(); const t = Date.now() - t0;
    if (t >= 8000 || (t >= 4000 && !list.some((s) => s.status === 'pending'))) return list;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Kiểm tra project mà KHÔNG gọi model (không tốn token): tài khoản, model, MCP, agent, % gói.
export async function probeProject(projectPath, { timeoutMs = 25000 } = {}) {
  const { q, close } = openControl(projectPath);
  const out = {};
  const tasks = {
    init: () => q.initializationResult(),
    account: () => q.accountInfo(),
    models: () => q.supportedModels(),
    agents: () => q.supportedAgents(),
    usage: () => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
    mcp: () => settledMcp(q),
  };
  for (const [k, fn] of Object.entries(tasks)) {
    try { out[k] = await withTimeout(fn(), timeoutMs, k); } catch (e) { out[k + 'Error'] = e.message; }
  }
  await close();
  return out;
}

// Gọi Claude một lần, không công cụ, không cấu hình project (dùng để tóm tắt profile agent).
export async function oneShot(prompt, { model = 'haiku', cwd } = {}) {
  let text = ''; let result = null;
  for await (const m of query({ prompt, options: { pathToClaudeCodeExecutable: claudePath(), cwd, model, tools: [], settingSources: [], persistSession: false, maxTurns: 1, stderr: () => {} } })) {
    if (m.type === 'assistant') for (const b of m.message.content ?? []) if (b.type === 'text') text += b.text;
    if (m.type === 'result') result = m;
  }
  return { text: text.trim(), cost: result?.total_cost_usd ?? null };
}

export class AgentSession extends EventEmitter {
  constructor(o) {
    super();
    Object.assign(this, {
      key: o.key, projectPath: o.projectPath, agentId: o.agentId, agentScope: o.agentScope,
      agentExists: o.agentExists, mode: o.mode, lite: o.lite ?? false, strict: !!o.strict, auto: o.auto ?? 'off', claim: o.claim ?? null, agentDef: o.agentDef ?? null, append: o.append ?? null, workSession: o.workSession ?? null, sdkOptions: o.sdkOptions ?? null, studio: o.studio ?? null,
      resumeId: o.resumeId ?? null, prevCost: o.prevCost ?? 0, model: o.model ?? null, effort: o.effort ?? null,
    });
    this.status = 'idle'; this.sessionId = this.resumeId; this.info = null;
    this.approvals = new Map(); this.alwaysAllow = new Set(); this.approvedToolUses = new Set();
    this.turn = null; this.lastActive = Date.now(); this.started = false;
  }

  _setStatus(status, activity) { this.status = status; this.emit('status', { status, activity: activity ?? null }); }

  start() {
    if (this.started) return;
    const claude = claudePath(); // ném lỗi trước khi đánh dấu đã chạy: cài Claude Code xong là thử lại được
    this.started = true;
    if (!this.resumeId) this.prevCost = 0; // phiên mới đếm từ 0; phiên mở lại đếm tiếp từ tổng cũ (xem total_cost_usd trong SDK)
    this.input = channel(); this.ac = new AbortController();
    // lite: false = đầy đủ · true = nhẹ · 'ultra' = siêu nhẹ (không nạp settings nào; agent truyền thẳng qua `agents`)
    // workSession (Làm việc): 'full' · 'noConnectors' (mặc định: tắt connector claude.ai) · 'project' (bỏ settings/plugin/MCP cấp người dùng); đo ở spike/04
    const ultra = this.lite === 'ultra';
    const projectOnly = this.workSession === 'project';
    const sources = ultra ? [] : this.lite || projectOnly ? ['project', 'local'] : ['user', 'project', 'local'];
    if ((this.lite === true || projectOnly) && this.agentScope === 'user') sources.unshift('user');
    const options = {
      pathToClaudeCodeExecutable: claude, cwd: this.projectPath, settingSources: sources, abortController: this.ac,
      includePartialMessages: true, agentProgressSummaries: true,
      canUseTool: (tool, input, opts) => this._approve(tool, input, opts),
      hooks: {
        PreToolUse: [{ hooks: [async (inp) => this._preTool(inp)] }],
        PostToolUse: [{ hooks: [async (inp) => this._postTool(inp, true)] }],
        PostToolUseFailure: [{ hooks: [async (inp) => this._postTool(inp, false)] }],
        SubagentStart: [{ hooks: [async (inp) => { this.emit('delegation', { phase: 'start', agent: inp.agent_type, id: inp.agent_id }); return {}; }] }],
        SubagentStop: [{ hooks: [async (inp) => { this.emit('delegation', { phase: 'stop', agent: inp.agent_type, id: inp.agent_id }); return {}; }] }],
      },
      stderr: (d) => this.emit('stderr', String(d)),
    };
    if (this.agentExists) options.agent = this.agentId;
    if (ultra) {
      if (this.agentDef) options.agents = { [this.agentId]: { ...this.agentDef, tools: LITE_TOOLS } };
      else delete options.agent; // không có file agent để truyền thẳng: chạy như Claude thuần
      if (this.append) options.systemPrompt = { type: 'preset', preset: 'claude_code', append: this.append };
    }
    if (this.studio) { // cwd là project được link; agent, skill, hook, .mcp.json lấy từ folder studio
      // projectConfigRoot vốn dành cho git worktree, dùng với folder rời thì chạy được nhưng SDK không hứa: đã khoá phiên bản SDK, nâng bản thì chạy spike/05
      options.projectConfigRoot = this.studio.path;
      options.settings = this.studio.settings;
      if (this.studio.skillDirs?.length) options.additionalDirectories = this.studio.skillDirs;
      options.systemPrompt = { type: 'preset', preset: 'claude_code', append: this.studio.append };
      if (Object.keys(this.studio.agents).length) options.agents = this.studio.agents;
    }
    if (this.model) options.model = this.model;
    if (this.effort) options.effort = this.effort;
    if (this.resumeId) options.resume = this.resumeId;
    // agent làm việc trong project không cần Gmail/Drive/Calendar… của người dùng
    if (this.workSession && this.workSession !== 'full') options.env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
    if (this.lite) {
      Object.assign(options, { tools: LITE_TOOLS, strictMcpConfig: true, mcpServers: {}, skills: [] });
      options.env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
    }
    if (this.sdkOptions) Object.assign(options, this.sdkOptions()); // phiên đặc biệt (bot quản lý) tự định công cụ/prompt
    this.q = query({ prompt: this.input.iterable(), options });
    this._consume();
  }

  async _consume() {
    try {
      for await (const m of this.q) {
        this.emit('sdk', m);
        if (m.type === 'system' && m.subtype === 'init') {
          this.sessionId = m.session_id;
          this.info = { model: m.model, tools: m.tools, plugins: m.plugins, mcp: m.mcp_servers, skills: m.skills?.length, agents: m.agents?.length, version: m.claude_code_version };
          this.emit('init', this.info);
        } else if (m.type === 'stream_event' && !m.parent_tool_use_id) {
          const e = m.event;
          if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') this.emit('delta', e.delta.text);
        } else if (m.type === 'assistant') {
          for (const b of m.message?.content ?? []) {
            if (m.parent_tool_use_id) { if (b.type === 'tool_use') this.emit('subActivity', { text: describeTool(b.name, b.input), parent: m.parent_tool_use_id }); continue; }
            if (b.type === 'text' && this.turn) {
              this.turn.text += (this.turn.text ? '\n\n' : '') + b.text;
              for (const s of b.text.matchAll(/\[STEP\s+(\d+)\s*\/\s*(\d+)\]\s*(.+)/g)) this.emit('progress', { step: +s[1], total: +s[2], label: s[3].trim() });
            }
            if (b.type === 'tool_use') this._setStatus('working', describeTool(b.name, b.input));
          }
        } else if (m.type === 'rate_limit_event') {
          this.emit('rateLimit', m.rate_limit_info);
        } else if (m.type === 'result') {
          this.lastActive = Date.now();
          const total = m.total_cost_usd ?? 0; const delta = Math.max(0, total - this.prevCost); this.prevCost = total || this.prevCost; // lượt lỗi có thể báo 0
          const res = { subtype: m.subtype, cost: delta, costTotal: total, usage: m.usage, modelUsage: m.modelUsage, turns: m.num_turns, sessionId: m.session_id, isError: m.is_error };
          this.sessionId = m.session_id ?? this.sessionId;
          let context = null;
          try { context = await withTimeout(this.q.getContextUsage({ detail: 'summary' }), 8000, 'context'); } catch { /* bỏ qua */ }
          res.context = context ? { total: context.totalTokens, max: context.maxTokens, pct: context.percentage } : null;
          this.emit('result', res);
          const t = this.turn; this.turn = null;
          this._setStatus('idle');
          t?.resolve({ text: t.text || (m.subtype !== 'success' ? `(Lượt kết thúc: ${m.subtype})` : ''), result: res });
        }
      }
      this._setStatus('closed');
    } catch (e) {
      this._setStatus('error', e.message);
      this.emit('error', e);
      this.turn?.reject(e); this.turn = null;
    }
    this.started = false;
  }

  async _preTool(inp) {
    const id = inp.tool_use_id;
    this.emit('activity', { phase: 'start', id, tool: inp.tool_name, text: describeTool(inp.tool_name, inp.tool_input), sub: !!inp.agent_id, subAgent: inp.agent_type ?? null });
    // điều phối Làm việc song song: file đang được agent khác sửa dở thì chặn, agent tự làm phần khác
    const fp = EDIT_TOOLS.has(inp.tool_name) && (inp.tool_input?.file_path ?? inp.tool_input?.notebook_path);
    const holder = fp && this.claim?.(path.resolve(this.projectPath, fp));
    if (holder) {
      this.emit('activity', { phase: 'failed', id, tool: inp.tool_name, via: 'lock', sub: !!inp.agent_id });
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `File ${holder.path} đang được @${holder.agentId} sửa dở (cuộc "${holder.title}"). Đừng ghi file này lúc này: làm phần việc khác trước rồi thử lại sau, hoặc ghi vào CẦN BẠN.` } };
    }
    if (this.strict && WRITE_TOOLS.has(inp.tool_name) && !this.alwaysAllow.has(inp.tool_name)) {
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'AgentsStudio: chế độ duyệt nghiêm ngặt' } };
    }
    return {};
  }

  async _postTool(inp, ok) {
    const id = inp.tool_use_id;
    this.emit('activity', { phase: ok ? 'done' : 'failed', id, tool: inp.tool_name, via: this.approvedToolUses.has(id) ? 'user' : 'rule', sub: !!inp.agent_id });
    return {};
  }

  _approve(tool, input, opts) {
    if (this.alwaysAllow.has(tool)) { this.approvedToolUses.add(opts?.toolUseID); return Promise.resolve({ behavior: 'allow', updatedInput: input }); }
    if (autoAllowed(this, tool, input)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
    const approval = {
      id: crypto.randomUUID(), sessionKey: this.key, agentId: this.agentId, tool,
      summary: describeTool(tool, input), input: short(input, 4000), toolUseID: opts?.toolUseID ?? null, createdAt: Date.now(),
    };
    const prev = this.status;
    this._setStatus('waiting', approval.summary);
    return new Promise((resolve) => {
      const finish = (decision) => {
        if (!this.approvals.has(approval.id)) return;
        this.approvals.delete(approval.id);
        this.emit('approvalResolved', { id: approval.id, decision });
        this._setStatus(prev === 'waiting' ? 'working' : prev || 'working');
        if (decision === 'allow' || decision === 'always') {
          if (decision === 'always') this.alwaysAllow.add(tool);
          if (approval.toolUseID) this.approvedToolUses.add(approval.toolUseID);
          resolve({ behavior: 'allow', updatedInput: input });
        } else resolve({ behavior: 'deny', message: `Người dùng từ chối riêng thao tác ${tool} này trong AgentsStudio. Đừng thử lại đúng thao tác này.${['Read', 'Glob', 'Grep'].includes(tool) ? '' : ' Bạn vẫn được đọc file bằng Read/Glob/Grep.'} Cần cách khác thì hỏi người dùng.` });
      };
      this.approvals.set(approval.id, { ...approval, finish });
      opts?.signal?.addEventListener?.('abort', () => finish('deny'));
      this.emit('approval', approval);
    });
  }

  decide(id, decision) { this.approvals.get(id)?.finish(decision); }

  async applyModelEffort(model, effort) {
    if (!this.started) { this.model = model; this.effort = effort; return; }
    if (model && model !== this.model) { await this.q.setModel(model); this.model = model; }
    if (effort && effort !== this.effort) { await this.q.applyFlagSettings({ effortLevel: effort }); this.effort = effort; }
  }

  send(text) {
    this.start();
    if (this.turn) return Promise.reject(new Error('Agent đang bận'));
    return new Promise((resolve, reject) => {
      this.turn = { text: '', resolve, reject };
      this._setStatus('thinking');
      this.input.push(text);
    });
  }

  async stop() { try { await this.q?.interrupt(); } catch { /* bỏ qua */ } }
  close() { try { this.input?.end(); this.ac?.abort(); } catch { /* bỏ qua */ } for (const a of this.approvals.values()) a.finish('deny'); }
}
