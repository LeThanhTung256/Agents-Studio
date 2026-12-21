// Electron main: khởi động server lõi (process Node riêng) rồi quản lý cửa sổ.
// Server chỉ nói chuyện với UI qua WebSocket → sau này UI chạy được cả trên trình duyệt.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');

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

function createWindow(key, query, opts = {}) {
  const existing = windows.get(key);
  if (existing && !existing.isDestroyed()) { existing.focus(); return existing; }
  const win = new BrowserWindow({
    width: opts.width || 1400, height: opts.height || 900, minWidth: 720, minHeight: 480,
    title: opts.title || 'AgentsStudio', backgroundColor: '#0f1115',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, plugins: true }, // plugins: trình xem PDF của Chromium (tab File)
  });
  windows.set(key, win);
  win.on('closed', () => windows.delete(key));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  loadView(win, query);
  return win;
}

const openLauncher = () => createWindow('launcher', { view: 'launcher' }, { width: 760, height: 560, title: 'AgentsStudio' });
const openProject = (projectPath) => createWindow('project:' + projectPath, { view: 'project', project: projectPath }, { title: path.basename(projectPath) + ' — AgentsStudio' });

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
ipcMain.handle('studio:openPanel', (_e, { project, panel, title }) => {
  createWindow(`panel:${project}:${panel}`, { view: 'panel', project, panel }, { width: 720, height: 820, title });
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
  const initial = process.env.STUDIO_PROJECT;
  if (initial) openProject(path.resolve(initial)); else openLauncher();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) openLauncher(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { try { server?.kill(); } catch {} });
