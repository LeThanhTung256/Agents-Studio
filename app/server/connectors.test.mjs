import test from 'node:test';
import assert from 'node:assert/strict';
import { loginConnector, safeAuthUrl } from './connectors.mjs';
import { connectorView } from './health.mjs';

test('safeAuthUrl: chỉ mở trang web, không mở file hay app khác', () => {
  assert.equal(safeAuthUrl('https://mcp.linear.app/authorize?a=1'), 'https://mcp.linear.app/authorize?a=1');
  assert.equal(safeAuthUrl('http://localhost:3000/a'), 'http://localhost:3000/a');
  for (const bad of ['file:///etc/passwd', 'http://evil.com/', 'javascript:alert(1)', 'zoommtg://x']) assert.throws(() => safeAuthUrl(bad));
});

const fake = (states, extra = {}) => { const log = []; let i = 0; return { log, open: () => ({ close: async () => { log.push('close'); }, q: {
  mcpServerStatus: async () => [{ name: 'x', status: states[Math.min(i++, states.length - 1)] }],
  mcpAuthenticate: async () => ({ authUrl: 'https://a.b/login', callbackExpected: true }), ...extra } }) }; };

test('loginConnector: đưa link, chờ tới khi kết nối rồi đóng phiên', async () => {
  const f = fake(['needs-auth', 'needs-auth', 'connected']);
  const job = loginConnector('/p', 'x', { open: f.open, pollMs: 1 });
  assert.equal(await job.url, 'https://a.b/login'); await job.done;
  assert.deepEqual(f.log, ['close']);
});

test('loginConnector: lỗi, huỷ, quá giờ đều kết thúc và đóng phiên', async () => {
  const f = fake(['needs-auth'], { mcpAuthenticate: async () => { throw new Error('không hỗ trợ OAuth'); } });
  await assert.rejects(loginConnector('/p', 'x', { open: f.open, pollMs: 1 }).done, /không hỗ trợ/); assert.deepEqual(f.log, ['close']);
  await assert.rejects(loginConnector('/p', 'x', { open: fake(['needs-auth']).open, pollMs: 1, timeoutMs: 5 }).done, /5 phút/);
  const job = loginConnector('/p', 'x', { open: fake(['needs-auth']).open, pollMs: 1 }); await job.url; job.cancel();
  await assert.rejects(job.done, /huỷ/);
});

test('connectorView: tên dễ đọc, nguồn, phân biệt chưa cấu hình với lỗi', () => {
  const v = (name, status, config, scope) => { const { label, source, status: s } = connectorView({ name, status, config, scope }); return [label, source, s]; };
  assert.deepEqual(v('plugin:design:google calendar', 'failed', { type: 'http', url: '' }), ['Google Calendar', 'plugin', 'unset']);
  assert.deepEqual(v('claude.ai Gmail', 'connected', { type: 'claudeai-proxy' }), ['Gmail', 'claudeai', 'connected']);
  assert.deepEqual(v('unity-mcp', 'failed', { type: 'stdio' }, 'user'), ['unity-mcp', 'user', 'failed']);
});
