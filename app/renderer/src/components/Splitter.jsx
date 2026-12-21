import { useEffect, useRef, useState } from 'react';

// Vạch kéo đổi cỡ. dir 'row': kéo ngang, 'col': kéo dọc; flip: phần được đổi cỡ nằm sau vạch.
// size/min/max: hàm trả px của phần được đổi cỡ. onSize(px, xong): gọi liên tục khi kéo, xong = true lúc thả tay hoặc bấm phím. onReset: bấm đúp.
export default function Splitter({ dir = 'row', flip, label, size, min, max, onSize, onReset, style }) {
  const [now, setNow] = useState(null);
  const drag = useRef(null);
  const measure = () => { const v = size(), hi = Math.max(min(), max()); setNow({ v: Math.round(v), lo: Math.round(min()), hi: Math.round(hi) }); };
  const stop = () => { if (!drag.current) return; const { v } = drag.current; drag.current = null; delete document.documentElement.dataset.drag; if (v != null) onSize(v, true); measure(); };
  useEffect(() => { measure(); return () => { if (drag.current) delete document.documentElement.dataset.drag; }; }, []);
  const clamp = (v) => Math.max(min(), Math.min(max(), v));
  const pos = (e) => (dir === 'row' ? e.clientX : e.clientY) * (flip ? -1 : 1);
  const onKeyDown = (e) => {
    const step = (e.shiftKey ? 64 : 16) * (flip ? -1 : 1);
    const v = { [dir === 'row' ? 'ArrowLeft' : 'ArrowUp']: size() - step, [dir === 'row' ? 'ArrowRight' : 'ArrowDown']: size() + step, Home: min(), End: max() }[e.key];
    if (e.key === 'Enter') { e.preventDefault(); onReset(); return; }
    if (v == null) return;
    e.preventDefault(); onSize(clamp(v), true); requestAnimationFrame(measure);
  };
  return (
    <div className={'splitter ' + (dir === 'row' ? 'sx' : 'sy')} style={style} role="separator" tabIndex={0} aria-label={label} title={label + '. Bấm đúp để về mặc định'}
      aria-orientation={dir === 'row' ? 'vertical' : 'horizontal'} aria-valuenow={now?.v} aria-valuemin={now?.lo} aria-valuemax={now?.hi}
      onFocus={measure} onKeyDown={onKeyDown} onDoubleClick={() => { onReset(); requestAnimationFrame(measure); }}
      onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus(); }} // không thì Chromium bắt đầu kéo-thả dòng draggable vừa giãn ra tới chỗ bấm
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { from: pos(e), base: size(), v: null }; document.documentElement.dataset.drag = dir; }}
      onPointerMove={(e) => { const d = drag.current; if (d) { d.v = clamp(d.base + pos(e) - d.from); onSize(d.v, false); } }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} />
  );
}
