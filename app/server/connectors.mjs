// Đăng nhập / đăng xuất connector (MCP dùng OAuth) qua một phiên Claude Code ngầm, không gọi model.
// `claude mcp login` đòi terminal thật nên không dùng được từ app. mcpAuthenticate/mcpClearAuth có trong SDK nhưng chưa
// có trong sdk.d.ts: đã khoá phiên bản SDK, nâng bản thì thử lại nút Kết nối.
import { openControl, withTimeout } from './runtime.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Link do máy chủ MCP đưa ra và sẽ được mở bằng trình duyệt của người dùng: chỉ nhận trang web
export function safeAuthUrl(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new Error('Connector trả về địa chỉ đăng nhập không an toàn');
  return u.href;
}

// Connector claude.ai nạp chậm hơn vài giây: chờ tới khi có tên và hết "pending"
async function waitServer(q, name, stopped) {
  for (let i = 0; i < 20 && !stopped(); i++) {
    const s = (await withTimeout(q.mcpServerStatus(), 10000, 'Trạng thái connector')).find((x) => x.name === name);
    if (s && s.status !== 'pending') return s;
    await sleep(1000);
  }
  if (stopped()) throw new Error('Đã huỷ');
  throw new Error('Claude Code chưa nạp được connector này. Bấm "Kiểm tra lại" rồi thử lại.');
}

// Trả về { url, done, cancel }: url = trang đăng nhập (null nếu đã kết nối sẵn), done = kết nối xong
export function loginConnector(projectPath, name, { timeoutMs = 5 * 60e3, pollMs = 1500, open = openControl } = {}) {
  const c = open(projectPath); let stopped = false;
  const auth = (async () => {
    const s = await waitServer(c.q, name, () => stopped);
    if (s.status === 'connected') return null;
    const r = await withTimeout(c.q.mcpAuthenticate(name), 30000, 'Mở trang đăng nhập');
    return r?.authUrl ? { ...r, authUrl: safeAuthUrl(r.authUrl) } : null;
  })();
  const done = (async () => {
    try {
      const a = await auth; const end = Date.now() + timeoutMs;
      for (let i = 1; ; i++) {
        if (stopped) throw new Error('Đã huỷ');
        const s = (await withTimeout(c.q.mcpServerStatus(), 10000, 'Trạng thái connector')).find((x) => x.name === name);
        if (s?.status === 'connected') return;
        if (Date.now() > end) throw new Error('Quá 5 phút chưa đăng nhập xong. Bấm Kết nối để thử lại.');
        // đăng nhập xong ở claude.ai không gọi về máy này: tự nối lại để biết đã xong chưa
        if (!a?.callbackExpected && i % 4 === 0) await c.q.reconnectMcpServer(name).catch(() => {});
        await sleep(pollMs);
      }
    } finally { await c.close(); }
  })();
  const url = auth.then((a) => a?.authUrl ?? null);
  for (const p of [url, done]) p.catch(() => {}); // lỗi được xử lý ở nơi chờ, không để thành unhandledRejection
  return { url, done, cancel() { stopped = true; c.close(); } };
}

export async function logoutConnector(projectPath, name) {
  const c = openControl(projectPath);
  try { await waitServer(c.q, name, () => false); await withTimeout(c.q.mcpClearAuth(name), 15000, 'Ngắt kết nối'); } finally { await c.close(); }
}
