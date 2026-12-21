// Studio (folder chứa .claude: agent, skill, CLAUDE.md) dùng chung cho nhiều project (folder code nằm ở bất kỳ đâu).
// Mỗi project có khoá riêng: project chính = đường dẫn studio (như trước đây), project được link = "<studio>::<id>".
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { staticHealth } from './health.mjs';
import { scanProject } from './scanner.mjs';

export const newProjectId = () => crypto.randomBytes(4).toString('hex');
export const makeKey = (studio, id) => `${studio}::${id}`;
export function splitKey(key) {
  const m = /^(.+)::([0-9a-f]{8})$/.exec(key);
  return m ? { studio: path.resolve(m[1]), id: m[2] } : { studio: path.resolve(key), id: null };
}

// ---------- bộ nhớ agent của từng project: nằm trong folder studio, không đụng folder project
const safe = (s) => String(s).replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 60);
export const memoryRoot = (studio) => path.join(studio, '.claude', 'project-memory');
export const memoryDir = (studio, { id, path: p }) => path.join(memoryRoot(studio), `${safe(path.basename(p))}-${id}`);
export function agentMemoryDir(projectMemDir, agentId) {
  const dir = path.join(projectMemDir, safe(agentId));
  fs.mkdirSync(dir, { recursive: true });
  const ignore = path.join(path.dirname(projectMemDir), '.gitignore'); // tự bỏ qua chính nó, không sửa .gitignore của bạn
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  return dir;
}

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

// Quy tắc quyền của studio. Claude Code xét "trust" theo folder project nên bỏ qua `allow` của studio;
// ta truyền lại, nhưng chỉ khi chính studio đã được trust. deny/ask thì luôn truyền.
export function studioPermissions(studio, trusted = staticHealth(studio).trusted === true) {
  const files = ['settings.json', 'settings.local.json'].map((f) => readJson(path.join(studio, '.claude', f)).permissions ?? {});
  const out = {};
  for (const k of trusted ? ['allow', 'deny', 'ask'] : ['deny', 'ask']) { const v = files.flatMap((p) => p[k] ?? []); if (v.length) out[k] = v; }
  return out;
}

// ---------- .claude riêng của project (công tắc theo từng project, mặc định tắt vì hook của nó chạy lệnh trên máy)
// Agent của project xếp sau studio, trước agent dùng chung ~/.claude; trùng tên thì studio thắng
export function mergeScan(studioScan, root) {
  const own = scanProject(root); const taken = new Set(studioScan.agents.filter((a) => a.scope !== 'user').map((a) => a.id));
  const mine = own.agents.filter((a) => a.scope === 'project' && !taken.has(a.id)).map((a) => ({ ...a, scope: 'own', ...(a.group === 'Chưa phân nhóm' && { group: 'Riêng project' }) }));
  const ids = new Set(mine.map((a) => a.id));
  return { ...studioScan, agents: [...studioScan.agents.filter((a) => !ids.has(a.id)), ...mine], skills: [...new Set([...studioScan.skills, ...own.skills])] };
}
const ownHooks = (root) => ['settings.json', 'settings.local.json'].flatMap((f) => Object.entries(readJson(path.join(root, '.claude', f)).hooks ?? {}));
// Những gì sẽ được dùng/chạy khi bật, để bạn xem trước; null = project không có .claude dùng được
export function ownConfig(root) {
  const { agents, skills } = scanProject(root);
  const out = { agents: agents.filter((a) => a.scope === 'project').map((a) => a.id), skills,
    hooks: ownHooks(root).flatMap(([event, list]) => list.flatMap((m) => (m.hooks ?? []).map((h) => ({ event, command: String(h.command ?? h.url ?? h.prompt ?? h.type) })))),
    allow: studioPermissions(root, true).allow ?? [], }; // allow chỉ có hiệu lực khi folder đã trust (xem studioPermissions)
  return Object.values(out).some((l) => l.length) ? out : null;
}
// Claude Code chạy hook ở folder studio (projectConfigRoot): đưa hook của project về đúng folder project
const sq = (s) => `'${s.replaceAll("'", "'\\''")}'`;
function projectHooks(root, cwd) {
  const out = {};
  for (const [event, list] of ownHooks(root)) (out[event] ??= []).push(...list.map((m) => ({ ...m, hooks: (m.hooks ?? []).map((h) => (h.type === 'command' && h.command && !h.args ? { ...h, command: `cd ${sq(cwd)} && export CLAUDE_PROJECT_DIR=${sq(cwd)}; ${h.command}` } : h)) })));
  return out;
}

// Agent khai báo `memory:` sẽ ghi bộ nhớ vào folder project (hoặc ~/.claude, chung mọi project): định nghĩa lại không có dòng đó.
export function inlineAgents(agents) {
  const out = {};
  for (const a of agents) if (!a.error && (a.memory || a.scope === 'own')) { // agent riêng của project: Claude Code không tự thấy, luôn phải truyền
    const data = matter(read(a.file)).data; // shortcut: `hooks` khai báo trong file agent bị bỏ (SDK không nhận), cần thì đặt ở settings.json của studio
    const keep = ['model', 'mcpServers', 'maxTurns', 'background', 'effort', 'permissionMode', 'initialPrompt', 'omitClaudeMd'].filter((k) => data[k] != null);
    out[a.id] = { ...Object.fromEntries(keep.map((k) => [k, data[k]])), description: a.description || a.id, prompt: a.body,
      ...(a.tools.length && { tools: a.tools }), ...(a.disallowedTools.length && { disallowedTools: a.disallowedTools }), ...(a.skills.length && { skills: a.skills }) };
  }
  return out;
}

const joinRules = (a, b) => Object.fromEntries(['allow', 'deny', 'ask'].map((k) => [k, [...(a[k] ?? []), ...(b[k] ?? [])]]).filter(([, v]) => v.length));

// Phần thêm vào phiên agent khi làm việc ở project được link (AgentSession.studio)
// own: { root, cwd } khi project bật dùng thêm .claude riêng (cwd khác root nếu chạy trong bản sao git worktree)
export function studioSession({ studio, memDir, agentId, agents, canWrite, own = null }) {
  const dir = agentMemoryDir(memDir, agentId);
  const claudeMd = read(path.join(studio, 'CLAUDE.md')).trim();
  const memory = canWrite
    ? `Bộ nhớ riêng của bạn cho project này nằm ở ${dir}/ (MEMORY.md được nạp sẵn mỗi phiên). Khi có điều đáng nhớ lâu dài (quyết định, quy ước, bẫy đã gặp), ghi file .md ngắn vào đó và thêm một dòng nêu ý chính vào MEMORY.md. Không ghi bộ nhớ vào folder project.`
    : `Bộ nhớ riêng của bạn cho project này nằm ở ${dir}/ (chỉ đọc trong chế độ này).`;
  return {
    path: studio, memDir: dir, agents: inlineAgents(agents),
    append: [claudeMd && `Hướng dẫn chung của studio (${path.join(studio, 'CLAUDE.md')}):\n${claudeMd}`, memory].filter(Boolean).join('\n\n'),
    settings: { autoMemoryDirectory: dir, permissions: own ? joinRules(studioPermissions(studio), studioPermissions(own.root)) : studioPermissions(studio), ...(own && { hooks: projectHooks(own.root, own.cwd) }) },
    skillDirs: own ? [own.cwd] : [], // nạp thêm .claude/skills và .claude/commands của project
  };
}
// Claude Code tạo sẵn .claude/agent-memory/<agent>/ rỗng trong project khi file agent có `memory:`: dọn đi (rmdir chỉ xoá folder rỗng)
export function sweepEmptyMemory(projectPath) {
  const dir = path.join(projectPath, '.claude', 'agent-memory'); let names; try { names = fs.readdirSync(dir); } catch { return; }
  for (const d of [...names.map((n) => path.join(dir, n)), dir, path.dirname(dir)]) { try { fs.rmdirSync(d); } catch { /* có nội dung: giữ */ } }
}
export const readMemory = (dir) => read(path.join(dir, 'MEMORY.md')).trim().slice(0, 6000);

// Chuyển folder project vào Thùng rác có an toàn không: trả lý do nếu KHÔNG được
export function trashBlock(projectPath, { studios, otherProjects, home }) {
  const inside = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  if (inside(home, projectPath)) return 'Đây là thư mục người dùng hoặc thư mục cha của nó.';
  const st = studios.find((s) => inside(s, projectPath)); if (st) return `Folder này là (hoặc chứa) studio ${st}.`;
  const o = otherProjects.find((p) => inside(p, projectPath)); if (o) return `Folder này đang được một project khác dùng: ${o}`;
  return null;
}
