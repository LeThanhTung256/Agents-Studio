// Kiểm tra "sức khoẻ" project: trust, plugin, MCP, tài khoản, model, % gói.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeProject } from './runtime.mjs';

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function staticHealth(projectPath) {
  const home = os.homedir();
  const cfg = readJson(path.join(home, '.claude.json'));
  const proj = cfg?.projects?.[projectPath];
  const settings = readJson(path.join(home, '.claude', 'settings.json')) ?? {};
  const installed = readJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'));
  const plugins = [];
  for (const [id, entries] of Object.entries(installed?.plugins ?? installed ?? {})) {
    for (const e of [].concat(entries)) plugins.push({ id, version: e?.version ?? null, enabled: settings.enabledPlugins?.[id] !== false && id in (settings.enabledPlugins ?? {}) });
  }
  const projSettings = readJson(path.join(projectPath, '.claude', 'settings.json')) ?? {};
  return {
    trusted: cfg ? !!proj?.hasTrustDialogAccepted : null,
    plugins,
    projectAllowRules: projSettings.permissions?.allow?.length ?? 0,
    hasBashAllow: (projSettings.permissions?.allow ?? []).some((r) => String(r).startsWith('Bash')),
    hooks: Object.keys(projSettings.hooks ?? {}),
  };
}

export async function fullHealth(projectPath) {
  const base = staticHealth(projectPath);
  const probe = await probeProject(projectPath);
  const mcp = (probe.mcp ?? []).map((s) => ({ name: s.name, status: s.status, error: s.error ?? null }));
  const issues = [];
  if (base.trusted === false) issues.push({ level: 'error', text: 'Project chưa được trust trong Claude Code: quy tắc quyền của project bị bỏ qua.', fix: `cd "${projectPath}" && claude  → chấp nhận "trust this folder" rồi /exit` });
  if (probe.accountError) issues.push({ level: 'error', text: 'Không lấy được tài khoản Claude: ' + probe.accountError, fix: 'Chạy `claude` trong Terminal và /login' });
  if (probe.account && !probe.account.subscriptionType) issues.push({ level: 'warn', text: 'Không phải phiên gói Claude (không có % hạn mức 5 giờ/tuần).' });
  for (const s of mcp) if (s.status !== 'connected') issues.push({ level: s.status === 'failed' ? 'error' : 'warn', text: `MCP "${s.name}": ${s.status}${s.error ? ' — ' + s.error : ''}` });
  if (base.hasBashAllow) issues.push({ level: 'info', text: 'Project cho phép sẵn một số lệnh Bash: chúng chạy không qua Hộp duyệt (bật "Duyệt nghiêm ngặt" nếu muốn duyệt hết).' });
  return {
    ...base, mcp, issues,
    account: probe.account ?? null,
    models: (probe.models ?? []).map((m) => ({ value: m.value, name: m.displayName, description: m.description ?? '', supportsEffort: !!m.supportsEffort, effortLevels: m.supportedEffortLevels ?? [] })),
    agentsSeenByClaude: (probe.agents ?? []).length,
    usage: probe.usage ?? null,
    errors: Object.fromEntries(Object.entries(probe).filter(([k]) => k.endsWith('Error'))),
    checkedAt: Date.now(),
  };
}
