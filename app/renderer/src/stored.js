// Thứ nhớ theo máy (localStorage chỉ là tiện ích: lỗi thì vẫn chạy trong phiên này)
import { useEffect, useState, useSyncExternalStore } from 'react';

export const local = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* bỏ qua */ } },
};

// Giá trị JSON dùng chung cho mọi project đang mở trong cửa sổ
const cache = new Map(), subs = new Set();
const subscribe = (cb) => { subs.add(cb); return () => subs.delete(cb); };
const read = (k) => { if (!cache.has(k)) { let v = null; try { v = JSON.parse(local.get(k)); } catch { /* hỏng: coi như chưa có */ } cache.set(k, v); } return cache.get(k); };
export function useStored(key) {
  const v = useSyncExternalStore(subscribe, () => read(key));
  return [v, (x) => { cache.set(key, x); local.set(key, x == null ? null : JSON.stringify(x)); subs.forEach((f) => f()); }];
}

// Nháp đang gõ của từng cuộc: còn nguyên khi đóng tab, tách cửa sổ hoặc mở lại app
export const draftKey = (convId) => 'studio.draft:' + convId;
export function useDraft(convId) {
  const [text, setText] = useState(() => local.get(draftKey(convId)) ?? '');
  useEffect(() => local.set(draftKey(convId), text), [text]);
  return [text, setText];
}
