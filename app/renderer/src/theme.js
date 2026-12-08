// Bộ màu giao diện: chọn bộ có sẵn, chỉnh từng màu, chỉnh độ bo góc. Lưu theo máy (localStorage, tiện ích riêng
// của người xem: lỗi đọc/ghi thì dùng mặc định) và áp bằng biến CSS trên <html>; các màu khác suy ra trong styles.css.
export const THEME_KEYS = [['bg', 'Nền'], ['bg2', 'Khung, thẻ'], ['bg3', 'Ô nhập, nút'], ['line', 'Viền'], ['fg', 'Chữ'], ['mut', 'Chữ phụ'], ['acc', 'Màu nhấn'], ['ok', 'Thành công'], ['warn', 'Cảnh báo'], ['err', 'Lỗi']];

export const PRESETS = {
  night: { name: 'Đêm xanh', bg: '#0f1115', bg2: '#161922', bg3: '#1d2130', line: '#272c3b', fg: '#e6e8ee', mut: '#8b93a7', acc: '#6c8cff', ok: '#3ecf8e', warn: '#f2b84b', err: '#ff6b6b' },
  graphite: { name: 'Than chì', bg: '#111111', bg2: '#191919', bg3: '#222222', line: '#2e2e2e', fg: '#ececec', mut: '#9a9a9a', acc: '#e0a458', ok: '#7bc96f', warn: '#f2c14e', err: '#f26b6b' },
  forest: { name: 'Rừng', bg: '#0d1310', bg2: '#131c17', bg3: '#1a261f', line: '#25352c', fg: '#e3ece6', mut: '#89a094', acc: '#4fd18b', ok: '#7ddc9f', warn: '#e9c46a', err: '#f07167' },
  dusk: { name: 'Hoàng hôn', bg: '#130f18', bg2: '#1b1522', bg3: '#241c2e', line: '#33283f', fg: '#efe7f5', mut: '#a193b2', acc: '#e879a6', ok: '#6fd6a8', warn: '#f5b971', err: '#ff7a7a' },
  light: { name: 'Sáng', bg: '#f3f4f7', bg2: '#ffffff', bg3: '#eceef3', line: '#dce0e8', fg: '#1c2230', mut: '#6a7284', acc: '#4a6cf7', ok: '#1f9d63', warn: '#b7791f', err: '#d64545' },
  paper: { name: 'Giấy', bg: '#f2ede3', bg2: '#fbf8f2', bg3: '#ebe4d6', line: '#dbd1bf', fg: '#2d2923', mut: '#7a7062', acc: '#b5651d', ok: '#4f8a3c', warn: '#b7791f', err: '#c2453d' },
};

const KEY = 'studio.theme';
export const DEFAULT_THEME = { preset: 'night', colors: null, radius: 10 };
export function loadTheme() { try { return { ...DEFAULT_THEME, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return DEFAULT_THEME; } }
export const themeColors = (t) => ({ ...PRESETS.night, ...(PRESETS[t.preset] ?? {}), ...(t.colors ?? {}) });
const luminance = (hex) => { const n = parseInt(hex.slice(1, 7), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };

export function applyTheme(t) {
  const c = themeColors(t), el = document.documentElement;
  for (const [k] of THEME_KEYS) el.style.setProperty('--' + k, c[k]);
  el.style.setProperty('--r', (t.radius ?? 10) + 'px');
  const scheme = luminance(c.bg) > 0.5 ? 'light' : 'dark'; // thanh cuộn, ô chọn của hệ thống theo nền sáng/tối
  el.style.colorScheme = scheme; el.dataset.scheme = scheme;
}
export function saveTheme(t) { applyTheme(t); try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* chỉ áp cho phiên này */ } }
// cửa sổ khác (panel tách riêng, launcher) đổi theo ngay khi bạn chỉnh
export function watchTheme() { addEventListener('storage', (e) => { if (e.key === KEY) applyTheme(loadTheme()); }); }
