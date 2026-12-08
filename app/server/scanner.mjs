// Quét project: agent (project + user), roster (tầng/bộ phận), skill. Theo dõi thay đổi bằng chokidar.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import matter from 'gray-matter';
import { watch } from 'chokidar';

const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);

function readAgentsDir(dir, scope) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const file = path.join(dir, f);
    const raw = fs.readFileSync(file, 'utf8');
    try {
      const { data, content } = matter(raw);
      return {
        id: data.name ?? f.replace(/\.md$/, ''), scope, file,
        hash: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12),
        description: String(data.description ?? ''),
        model: data.model ?? 'inherit',
        tools: list(data.tools), disallowedTools: list(data.disallowedTools), skills: list(data.skills),
        maxTurns: data.maxTurns ?? null, memory: data.memory ?? null, isolation: data.isolation ?? null,
        body: content.trim(),
      };
    } catch (e) { return { id: f.replace(/\.md$/, ''), scope, file, error: e.message }; }
  });
}

function readRoster(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  let group = null; let order = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const h = line.match(/^#{2,3}\s+(.+)/); if (h) { group = h[1].replace(/^Tier\s*\d+\s*-+\s*/i, '').trim(); order++; }
    const r = line.match(/^\|\s*`([\w-]+)`\s*\|\s*([^|]+)\|\s*([^|]*)\|?/);
    if (r && group) out[r[1]] = { group, groupOrder: order, domain: r[2].trim(), whenToUse: r[3].trim() };
  }
  return out;
}

export function scanProject(projectPath) {
  const claudeDir = path.join(projectPath, '.claude');
  const agents = [
    ...readAgentsDir(path.join(claudeDir, 'agents'), 'project'),
    ...readAgentsDir(path.join(os.homedir(), '.claude', 'agents'), 'user'),
  ];
  const roster = readRoster(path.join(claudeDir, 'docs', 'agent-roster.md'));
  for (const a of agents) Object.assign(a, roster[a.id] ?? { group: a.scope === 'user' ? 'Agent dùng chung' : 'Chưa phân nhóm', groupOrder: 99 });
  const skillsDir = path.join(claudeDir, 'skills');
  const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).filter((s) => !s.startsWith('.')) : [];
  const hasClaudeMd = fs.existsSync(path.join(projectPath, 'CLAUDE.md'));
  return { path: projectPath, name: path.basename(projectPath), agents, skills, hasClaudeMd, scannedAt: Date.now() };
}

export function watchProject(projectPath, onChange) {
  const targets = [path.join(projectPath, '.claude', 'agents'), path.join(projectPath, '.claude', 'skills'),
    path.join(projectPath, '.claude', 'docs', 'agent-roster.md'), path.join(projectPath, 'CLAUDE.md')];
  let t;
  const w = watch(targets, { ignoreInitial: true, depth: 2 });
  w.on('all', () => { clearTimeout(t); t = setTimeout(onChange, 300); });
  return () => w.close();
}
