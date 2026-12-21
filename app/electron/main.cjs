// Electron main: khởi động server lõi (process Node riêng) rồi quản lý cửa sổ.
// Server chỉ nói chuyện với UI qua WebSocket → sau này UI chạy được cả trên trình duyệt.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');

const DEV_URL = process.env.VITE_DEV_URL || 'http://127.0.0.1:5173';
const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';
const token = crypto.randomBytes(16).toString('hex');
let server = null;
let serverPort = null;
const windows = new Map(); // key -> BrowserWindow

function startServer() {
  return new Promise((resolve, reject) => {
    // Mặc định chạy server bằng chính Node bên trong Electron (không phụ thuộc PATH).
    const bin = process.env.NODE_BIN || process.execPath;
    const env = { ...process.env, STUDIO_TOKEN: token, STUDIO_DATA_DIR: app.getPath('userData') };
    if (!process.env.NODE_BIN) env.ELECTRON_RUN_AS_NODE = '1';
    server = spawn(bin, [path.join(__dirname, '..', 'server', 'index.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', (d) => {
      const s = d.toString();
      process.stdout.write('[server] ' + s);
      const m = s.match(/STUDIO_READY (\d+)/);
      if (m && !serverPort) { serverPort = Number(m[1]); resolve(serverPort); }
    });
    server.stderr.on('data', (d) => process.stderr.write('[server] ' + d));
    server.on('exit', (code) => { if (!serverPort) reject(new Error('Server thoát sớm, mã ' + code)); });
  });
}

function loadView(win, query) {
  const qs = new URLSearchParams(query).toString();
  if (isDev) win.loadURL(`${DEV_URL}/?${qs}`);
  else win.loadFile(path.join(__dirname, '..', 'renderer', 'dist', 'index.html'), { search: qs });
}

// Thanh tiêu đề hoà vào app: macOS ẩn thanh + đặt lại nút đèn giao thông, Windows vẽ nút của hệ thống lên thanh của app, Linux giữ mặc định.
const BAR_H = 48; // khớp --tb-h trong styles.css
const HEX = /^#[0-9a-f]{6}$/i;
const chromeFile = () => path.join(app.getPath('userData'), 'chrome.json');
let chrome = { bg: '#0c0c18', fg: '#efeefb' }; // màu theme lần trước, để mở cửa sổ không loé màu lệch
const overlay = () => ({ color: chrome.bg, symbolColor: chrome.fg, height: BAR_H });
const frameOpts = () => process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: (BAR_H - 14) / 2 } }
  : process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: overlay() } : {};

function createWindow(key, query, opts = {}) {
  const existing = windows.get(key);
  if (existing && !existing.isDestroyed()) { existing.focus(); return existing; }
  const win = new BrowserWindow({
    width: opts.width || 1400, height: opts.height || 900, minWidth: 720, minHeight: 480,
    title: opts.title || 'AgentsStudio', backgroundColor: chrome.bg, ...frameOpts(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, plugins: true }, // plugins: trình xem PDF của Chromium (tab File)
  });
  windows.set(key, win);
  win.on('closed', () => windows.delete(key));
  if (process.platform === 'darwin') { // toàn màn hình thì nút biến mất: renderer bỏ khoảng chừa
    win.on('enter-full-screen', () => win.webContents.send('studio:fullscreen', true));
    win.on('leave-full-screen', () => win.webContents.send('studio:fullscreen', false));
  }
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  loadView(win, query);
  return win;
}

const openLauncher = () => createWindow('launcher', { view: 'launcher' }, { width: 760, height: 560, title: 'AgentsStudio' });
const openProject = (projectPath) => createWindow('project:' + projectPath, { view: 'project', project: projectPath }, { title: path.basename(projectPath) + ' — AgentsStudio' });

ipcMain.handle('studio:chrome', (e, c) => {
  if (!HEX.test(c?.bg) || !HEX.test(c?.fg)) return false;
  chrome = { bg: c.bg, fg: c.fg };
  for (const w of BrowserWindow.getAllWindows()) { w.setBackgroundColor(chrome.bg); if (process.platform === 'win32') w.setTitleBarOverlay(overlay()); }
  try { fs.writeFileSync(chromeFile(), JSON.stringify(chrome)); } catch { /* chỉ mất màu nhớ cho lần mở sau */ }
  return true;
});
ipcMain.handle('studio:config', () => ({ port: serverPort, token }));
ipcMain.handle('studio:pickFolder', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
// Chọn vị trí + tên cho project mới; server mới là nơi tạo folder
ipcMain.handle('studio:newFolder', async (e) => {
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Tạo project mới', buttonLabel: 'Tạo project', nameFieldLabel: 'Tên folder:', defaultPath: 'project-moi', properties: ['createDirectory'] });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('studio:openProject', (_e, p) => { openProject(p); return true; });
// Cửa sổ tách riêng một tab. panel: 'conv:<id>' | 'agent:<id>' | 'file:<cuộc>:<đường dẫn>'; nội dung (kể cả file) chỉ đọc qua server, main không mở đường dẫn nào ở đây
const panelKey = ({ project, panel }) => `panel:${project}:${panel}`;
const keyOfWin = (win) => [...windows].find(([, w]) => w === win)?.[0];
const openers = new Map(); // cửa sổ riêng -> khoá cửa sổ studio đã mở nó
ipcMain.handle('studio:openPanel', (e, { project, panel, title }) => {
  const key = panelKey({ project, panel });
  openers.set(key, keyOfWin(BrowserWindow.fromWebContents(e.sender)));
  createWindow(key, { view: 'panel', project, panel }, { width: 720, height: 820, title });
  return true;
});
// Tab này đang ở cửa sổ riêng thì đưa cửa sổ đó lên trước
ipcMain.handle('studio:focusPanel', (_e, x) => { const w = windows.get(panelKey(x)); if (!w || w.isDestroyed()) return false; w.focus(); return true; });
// Cửa sổ riêng nhờ cửa sổ studio mở một tab (hoặc đưa chính nó về)
ipcMain.handle('studio:toMain', (e, { project, panel }) => {
  const w = windows.get(openers.get(keyOfWin(BrowserWindow.fromWebContents(e.sender))));
  if (!w || w.isDestroyed()) return false;
  w.webContents.send('studio:dock', { project, panel }); if (w.isMinimized()) w.restore(); w.focus();
  return true;
});
ipcMain.handle('studio:trashItem', async (_e, file) => { await shell.trashItem(file); return true; });
ipcMain.handle('studio:openLauncher', () => { openLauncher(); return true; });
// Mở file agent tạo bằng app mặc định; file chạy được (script, app) chỉ hiện trong Finder để bấm nhầm không chạy code
const RUNNABLE = /\.(command|tool|sh|bash|zsh|app|exe|bat|cmd|ps1|scpt|applescript|jar|pkg|dmg|workflow)$/i;
ipcMain.handle('studio:openPath', async (_e, file) => { if (RUNNABLE.test(file)) { shell.showItemInFolder(file); return 'shown'; } return shell.openPath(file); });
ipcMain.handle('studio:pickFiles', async (e, defaultPath) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath, properties: ['openFile', 'multiSelections'] });
  return r.canceled ? null : r.filePaths;
});
ipcMain.handle('studio:showItem', (_e, file) => { shell.showItemInFolder(file); return true; });

app.whenReady().then(async () => {
  try { await startServer(); } catch (e) { dialog.showErrorBox('AgentsStudio', String(e)); app.quit(); return; }
  try { const c = JSON.parse(fs.readFileSync(chromeFile(), 'utf8')); if (HEX.test(c.bg) && HEX.test(c.fg)) chrome = c; } catch { /* lần đầu */ }
  const initial = process.env.STUDIO_PROJECT;
  if (initial) openProject(path.resolve(initial)); else openLauncher();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) openLauncher(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { try { server?.kill(); } catch {} });
