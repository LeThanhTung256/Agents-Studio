// P0 · Scanner: đọc agent của project + agent dùng chung + plugin đã cài
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import matter from 'gray-matter';

const project = path.resolve(process.argv[2] ?? '.');
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);

function readAgents(dir, scope) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const file = path.join(dir, f);
    try {
      const { data, content } = matter(fs.readFileSync(file, 'utf8'));
      return {
        scope, file, name: data.name ?? f.replace(/\.md$/, ''),
        description: data.description ?? '', model: data.model ?? 'inherit',
        tools: list(data.tools), disallowedTools: list(data.disallowedTools),
        skills: list(data.skills), maxTurns: data.maxTurns ?? null,
        memory: data.memory ?? null, isolation: data.isolation ?? null,
        bodyChars: content.length,
      };
    } catch (e) { return { scope, file, error: e.message }; }
  });
}

// Tầng/bộ phận lấy từ agent-roster.md (nếu có): "## Tier ..." + bảng | `agent` |
function readRoster(file) {
  const tiers = {};
  if (!fs.existsSync(file)) return tiers;
  let current = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const h = line.match(/^#{2,3}\s+(.+)/); if (h) current = h[1].trim();
    const r = line.match(/^\|\s*`([\w-]+)`\s*\|\s*([^|]+)\|/); if (r && current) tiers[r[1]] = { group: current, domain: r[2].trim() };
  }
  return tiers;
}

function readPlugins() {
  const base = path.join(os.homedir(), '.claude', 'plugins');
  const out = { base, installed: [], enabled: {} };
  try { out.enabled = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude', 'settings.json'), 'utf8')).enabledPlugins ?? {}; } catch {}
  try {
    const j = JSON.parse(fs.readFileSync(path.join(base, 'installed_plugins.json'), 'utf8'));
    for (const [id, entries] of Object.entries(j.plugins ?? j)) {
      for (const e of [].concat(entries)) out.installed.push({ id, path: e.installPath ?? e.path, version: e.version });
    }
  } catch (e) { out.note = 'Không đọc được installed_plugins.json: ' + e.message; }
  return out;
}

const agents = [
  ...readAgents(path.join(project, '.claude', 'agents'), 'project'),
  ...readAgents(path.join(os.homedir(), '.claude', 'agents'), 'user'),
];
const roster = readRoster(path.join(project, '.claude', 'docs', 'agent-roster.md'));
for (const a of agents) Object.assign(a, roster[a.name] ?? { group: 'Chưa phân nhóm' });
const skillsDir = path.join(project, '.claude', 'skills');
const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).filter((s) => !s.startsWith('.')) : [];

const byGroup = {};
for (const a of agents) (byGroup[a.group] ??= []).push(a.name);
console.log(`Project: ${project}`);
console.log(`Agents: ${agents.length} (lỗi: ${agents.filter((a) => a.error).length}) · Skills: ${skills.length}`);
for (const [g, names] of Object.entries(byGroup)) console.log(`\n[${g}] ${names.length}\n  ${names.join(', ')}`);
const models = agents.reduce((m, a) => ((m[a.model] = (m[a.model] ?? 0) + 1), m), {});
console.log('\nModel:', models);
console.log('\nPlugins:', JSON.stringify(readPlugins(), null, 2));
fs.writeFileSync('scan-result.json', JSON.stringify({ project, agents, skills, plugins: readPlugins() }, null, 2));
console.log('\n→ Đã ghi scan-result.json');
