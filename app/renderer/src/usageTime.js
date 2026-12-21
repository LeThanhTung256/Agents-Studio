// Định dạng thời điểm làm mới hạn mức gói. Hàm thuần, dùng giờ máy (local); now truyền vào để test.
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const p2 = (n) => String(n).padStart(2, '0');
const hm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const dayKey = (d) => d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();

// Còn bao lâu: "còn 2 giờ 15 phút"; null nếu không có / đã qua
export function timeLeft(resetsAt, now = Date.now()) {
  const ms = resetsAt ? new Date(resetsAt).getTime() - now : NaN;
  if (!(ms > 0)) return null;
  const m = Math.ceil(ms / 6e4), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const parts = d ? [`${d} ngày`, h && `${h} giờ`] : h ? [`${h} giờ`, mm && `${mm} phút`] : [`${mm} phút`];
  return 'còn ' + parts.filter(Boolean).join(' ');
}

// Thời điểm ngắn cho thanh đầu: "23:40" (cùng ngày), "T5 09:00" (khác ngày), thêm "dd/MM" nếu cách >= 6 ngày. Thiếu hoặc đã qua -> null
export function resetShort(resetsAt, now = Date.now()) {
  const d = resetsAt ? new Date(resetsAt) : null;
  if (!d || !(d.getTime() > now)) return null;
  if (dayKey(d) === dayKey(new Date(now))) return hm(d);
  return `${WD[d.getDay()]} ${hm(d)}` + (d.getTime() - now >= 6 * 864e5 ? ` ${p2(d.getDate())}/${p2(d.getMonth() + 1)}` : '');
}

// Đầy đủ cho tooltip: "T5, 24/12 09:00"
export function resetFull(resetsAt) {
  const d = resetsAt ? new Date(resetsAt) : null;
  return d && !isNaN(d) ? `${WD[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${hm(d)}` : null;
}
