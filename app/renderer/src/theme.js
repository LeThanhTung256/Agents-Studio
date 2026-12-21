// Bộ màu giao diện: chọn bộ có sẵn, chỉnh từng màu, chỉnh độ bo góc. Lưu theo máy (localStorage, tiện ích riêng
// của người xem: lỗi đọc/ghi thì dùng mặc định) và áp bằng biến CSS trên <html>; các màu khác suy ra trong styles.css.
export const THEME_KEYS = [['bg', 'Nền'], ['bg2', 'Khung, thẻ'], ['bg3', 'Ô nhập, nút'], ['line', 'Viền'], ['fg', 'Chữ'], ['mut', 'Chữ phụ'], ['acc', 'Màu nhấn'], ['ok', 'Thành công'], ['warn', 'Cảnh báo'], ['err', 'Lỗi']];

// acc2: màu cuối dải chuyển sắc của nút chính, tiêu đề, nền; phải hợp với cùng màu chữ như acc
export const PRESETS = {
  night: { name: 'Studio đêm', bg: '#0c0c18', bg2: '#151526', bg3: '#212138', line: '#30304d', fg: '#efeefb', mut: '#a3a1c0', acc: '#6f5eee', acc2: '#9f4ad8', ok: '#45d4a0', warn: '#f2b04c', err: '#ff6f7f' },
  ocean: { name: 'Đêm xanh', bg: '#08111d', bg2: '#0f1b2b', bg3: '#192a41', line: '#263c59', fg: '#e6f0fa', mut: '#91a7c4', acc: '#5aa9ff', acc2: '#4fe0d0', ok: '#3ecf8e', warn: '#f5c15c', err: '#ff7575' },
  graphite: { name: 'Than chì', bg: '#111110', bg2: '#1a1918', bg3: '#272523', line: '#38342f', fg: '#f2efea', mut: '#a59f96', acc: '#e8a550', acc2: '#f4d27e', ok: '#86cc79', warn: '#f2c14e', err: '#f47a70' },
  forest: { name: 'Rừng', bg: '#09140f', bg2: '#10201a', bg3: '#1a3027', line: '#28473a', fg: '#e6f3ea', mut: '#8fae9f', acc: '#4fd18b', acc2: '#b9e36b', ok: '#7ddc9f', warn: '#f0cb6c', err: '#f5806f' },
  dusk: { name: 'Hoàng hôn', bg: '#170d1d', bg2: '#22142a', bg3: '#33203c', line: '#4a3154', fg: '#faedf5', mut: '#b99fbe', acc: '#ff7a93', acc2: '#ffb469', ok: '#6fd6a8', warn: '#f8c46f', err: '#ff7a7a' },
  pride: { name: 'LGBT', flag: ['#e40303', '#ff8c00', '#ffed00', '#008026', '#4a7dff', '#a14fc4'], bg: '#130d1a', bg2: '#1c1426', bg3: '#281d36', line: '#3a2b4d', fg: '#f6effb', mut: '#ab9abd', acc: '#c93a94', ok: '#3fcf7f', warn: '#ffb43d', err: '#ff6470' },
  light: { name: 'Sáng', bg: '#e9edf8', bg2: '#ffffff', bg3: '#edf0f8', line: '#d6dcec', fg: '#1a2035', mut: '#5d6680', acc: '#4559ee', acc2: '#7c42de', ok: '#137a47', warn: '#8f5b0c', err: '#c62f42' },
  paper: { name: 'Giấy', bg: '#ebe1cf', bg2: '#fcf9f2', bg3: '#f1e9da', line: '#dacdb5', fg: '#2e2820', mut: '#6e624d', acc: '#a34d19', acc2: '#b23a48', ok: '#41702b', warn: '#8a580e', err: '#b3322c' },
};

const KEY = 'studio.theme';
export const DEFAULT_THEME = { preset: 'night', colors: null, radius: 12 };
export function loadTheme() { try { return { ...DEFAULT_THEME, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return DEFAULT_THEME; } }
export const themeColors = (t) => ({ ...PRESETS.night, ...(PRESETS[t.preset] ?? {}), ...(t.colors ?? {}) });
const luminance = (hex) => { const n = parseInt(hex.slice(1, 7), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };

// Chữ trên nền màu nhấn: trắng nếu đủ tương phản, không thì chữ tối (màu nhấn vàng, xanh lá nhạt…)
const relLum = (hex) => { const n = parseInt(hex.slice(1, 7), 16); const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };

export function applyTheme(t) {
  const c = themeColors(t), el = document.documentElement;
  for (const [k] of THEME_KEYS) el.style.setProperty('--' + k, c[k]);
  el.style.setProperty('--acc2', t.colors?.acc ? c.acc : PRESETS[t.preset]?.acc2 ?? c.acc); // màu nhấn thứ hai để chuyển sắc; tự chọn màu nhấn thì dùng một màu
  el.style.setProperty('--r', (t.radius ?? 12) + 'px');
  el.style.setProperty('--on-acc', relLum(c.acc) < 0.22 ? '#ffffff' : '#14131c');
  const scheme = luminance(c.bg) > 0.5 ? 'light' : 'dark'; // thanh cuộn, ô chọn của hệ thống theo nền sáng/tối
  el.dataset.theme = t.preset; // theme LGBT có thêm dải cầu vồng (styles.css)
  if (/^#[0-9a-f]{6}$/i.test(c.bg) && /^#[0-9a-f]{6}$/i.test(c.fg)) window.studio?.setChrome?.({ bg: c.bg, fg: c.fg }); // thanh tiêu đề + nền cửa sổ của Electron
  el.style.colorScheme = scheme; el.dataset.scheme = scheme;
}
export function saveTheme(t) { applyTheme(t); try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* chỉ áp cho phiên này */ } }
// cửa sổ khác (panel tách riêng, launcher) đổi theo ngay khi bạn chỉnh
export function watchTheme() {
  const s = window.studio, el = document.documentElement;
  if (s?.platform) el.dataset.platform = s.platform; // chừa chỗ nút hệ thống (styles.css)
  s?.onFullScreen?.((v) => { el.dataset.fs = v ? '1' : ''; });
  addEventListener('storage', (e) => { if (e.key === KEY) applyTheme(loadTheme()); }); }
