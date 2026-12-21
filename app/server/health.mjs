// Kiểm tra "sức khoẻ" project: trust, plugin, MCP, tài khoản, model, % gói.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeProject } from './runtime.mjs';
import { isTrusted } from './trust.mjs';

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function staticHealth(projectPath) {
  const home = os.homedir();
  const settings = readJson(path.join(home, '.claude', 'settings.json')) ?? {};
  const installed = readJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'));
  const plugins = [];
  for (const [id, entries] of Object.entries(installed?.plugins ?? installed ?? {})) {
    for (const e of [].concat(entries)) plugins.push({ id, version: e?.version ?? null, enabled: settings.enabledPlugins?.[id] !== false && id in (settings.enabledPlugins ?? {}) });
  }
  const projSettings = readJson(path.join(projectPath, '.claude', 'settings.json')) ?? {};
  return {
    trusted: isTrusted(projectPath),
    plugins,
    projectAllowRules: projSettings.permissions?.allow?.length ?? 0,
    hasBashAllow: (projSettings.permissions?.allow ?? []).some((r) => String(r).startsWith('Bash')),
    hooks: Object.keys(projSettings.hooks ?? {}),
  };
}

// Connector cho giao diện. status: connected | needs-auth | pending | disabled | failed | unset (plugin khai báo nhưng thiếu địa chỉ)
export function connectorView(s) {
  const plugin = s.name.startsWith('plugin:') ? s.name.split(':')[1] : null;
  const raw = plugin ? s.name.split(':').slice(2).join(':') : s.name.replace(/^claude\.ai /, '');
  const http = ['http', 'sse'].includes(s.config?.type);
  return {
    name: s.name, error: s.error ?? null, plugin,
    label: plugin ? raw.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : raw,
    source: plugin ? 'plugin' : s.name.startsWith('claude.ai ') ? 'claudeai' : s.scope ?? 'user',
    status: s.status === 'failed' && http && !s.config.url ? 'unset' : s.status,
    canLogout: http, tools: s.tools?.length ?? null,
  };
}

export async function fullHealth(projectPath) {
  const base = staticHealth(projectPath);
  const probe = await probeProject(projectPath);
  const mcp = (probe.mcp ?? []).map(connectorView);
  const issues = [];
  if (base.trusted === false) issues.push({ level: 'error', id: 'trust', text: 'Folder studio chưa được trust: quy tắc quyền của studio bị bỏ qua. Bấm "Tin tưởng folder này".' });
  if (probe.accountError) issues.push({ level: 'error', text: 'Không lấy được tài khoản Claude: ' + probe.accountError, fix: 'Chạy `claude` trong Terminal và /login' });
  if (probe.account && !probe.account.subscriptionType) issues.push({ level: 'warn', text: 'Không phải phiên gói Claude (không có % hạn mức 5 giờ/tuần).' });
  // chưa đăng nhập / chưa cấu hình là việc của tab Kết nối, không phải lỗi của studio
  for (const s of mcp) if (s.status === 'failed') issues.push({ level: 'warn', text: `Connector "${s.label}" không chạy được${s.error ? ': ' + s.error : ''}` });
  if (base.hasBashAllow) issues.push({ level: 'info', text: 'Studio cho phép sẵn một số lệnh Bash: chúng chạy không qua Hộp duyệt (bật "Duyệt nghiêm ngặt" nếu muốn duyệt hết).' });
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
