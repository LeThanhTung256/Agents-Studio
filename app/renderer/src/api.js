// Kết nối WebSocket tới server lõi. Trong Electron lấy port/token qua preload; ngoài trình duyệt lấy từ URL (?port=&token=).
let ws = null; let ready = null; let seq = 0;
const pending = new Map();
const listeners = new Map(); // event -> Set(cb)

async function getConfig() {
  if (window.studio?.config) return window.studio.config();
  const q = new URLSearchParams(location.search);
  return { port: q.get('port') || 4317, token: q.get('token') || 'dev' };
}

export function connect() {
  if (ready) return ready;
  ready = (async () => {
    const { port, token } = await getConfig();
    ws = new WebSocket(`ws://127.0.0.1:${port}/?token=${token}`);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p?.reject(new Error(m.error)) : p?.resolve(m.result); return; }
      for (const cb of listeners.get(m.event) ?? []) cb(m.data, m.project);
      for (const cb of listeners.get('*') ?? []) cb(m.event, m.data, m.project);
    };
    ws.onclose = () => { for (const cb of listeners.get('__closed') ?? []) cb(); };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Không kết nối được server AgentsStudio')); });
  })();
  return ready;
}

export async function call(method, params = {}) {
  await connect();
  return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}

export function on(event, cb) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(cb);
  return () => listeners.get(event).delete(cb);
}

export const studio = window.studio ?? {
  isElectron: false,
  pickFolder: async () => prompt('Đường dẫn folder studio:'),
  openProject: async (p) => { location.search = `?view=project&project=${encodeURIComponent(p)}`; },
  openPanel: async ({ project, panel }) => window.open(`?view=panel&project=${encodeURIComponent(project)}&panel=${encodeURIComponent(panel)}`, '_blank', 'width=720,height=820'),
  openLauncher: async () => { location.search = '?view=launcher'; },
  newFolder: async () => prompt('Đường dẫn folder project mới:'),
  openPath: null, showItem: null, // chỉ có trong Electron
  pickFiles: async () => { const p = prompt('Đường dẫn file trong project (tương đối):'); return p ? [p] : null; },
};
