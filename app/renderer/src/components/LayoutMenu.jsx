import { useEffect, useRef, useState } from 'react';
import { emptyLayout, findNamed, namedLayouts, putNamed } from '../layout.js';
import { ask, askText } from './Common.jsx';
import Icon from './Icon.jsx';

// Bố cục có tên của project. snap(): bố cục đang dùng; apply(bản, lời báo); notify(lời báo, hoàn tác)
export default function LayoutMenu({ stored, setStored, snap, apply, notify, undo }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const list = namedLayouts(stored);
  useEffect(() => {
    if (!open) return;
    ref.current.querySelector('.menu button').focus();
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); ref.current.querySelector('button').focus(); }
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d || !open) return;
    e.preventDefault(); const all = [...ref.current.querySelectorAll('.menu button')]; all[(all.indexOf(document.activeElement) + d + all.length) % all.length].focus();
  };
  const run = (fn) => () => { setOpen(false); fn(); };
  const overwrite = (name) => ask(`Đã có bố cục "${name}"\nGhi đè bằng bản mới?`, 'Ghi đè');
  const save = async () => {
    const name = await askText('Lưu bố cục hiện tại', '');
    if (!name || (findNamed(list, name) && !await overwrite(name))) return;
    setStored(putNamed(list, name, snap())); notify(`Đã lưu bố cục "${name}".`);
  };
  const rename = async (x) => {
    const name = await askText('Đổi tên bố cục', x.name); if (!name || name === x.name) return;
    const dup = findNamed(list.filter((y) => y !== x), name); if (dup && !await overwrite(name)) return;
    setStored(list.filter((y) => y !== dup).map((y) => (y === x ? { ...x, name } : y)));
  };
  const back = () => setStored(list);
  return (
    <span className="menu-anchor layouts" ref={ref} onKeyDown={onKeyDown} onBlur={(e) => { if (e.relatedTarget && !ref.current.contains(e.relatedTarget)) setOpen(false); }}>
      <button className={'ghost icon-btn' + (open ? ' on' : '')} title="Bố cục: lưu, đổi cách chia khung" aria-label="Bố cục" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="layout" size={18} /></button>
      {open && <div className="menu" role="group" aria-label="Bố cục">
        <button onClick={run(save)}><Icon name="plus" />Lưu bố cục hiện tại…</button>
        <div className="group-title">Đã lưu</div>
        {!list.length && <div className="muted small pad">Chưa có bố cục nào của project này.</div>}
        <div className="layout-list">{list.map((x) => (
          <div key={x.name} className="layout-row">
            <button className="ellipsis" title={`Áp dụng "${x.name}"`} onClick={run(() => apply(x, `Đang dùng bố cục "${x.name}".`))}><span className="ellipsis">{x.name}</span></button>
            <button className="ghost icon-btn" title="Cập nhật theo hiện tại" aria-label={`Cập nhật "${x.name}" theo hiện tại`} onClick={run(() => { setStored(putNamed(list, x.name, snap())); notify(`Đã cập nhật bố cục "${x.name}".`, back); })}><Icon name="refresh" size={14} /></button>
            <button className="ghost icon-btn" title="Đổi tên" aria-label={`Đổi tên "${x.name}"`} onClick={run(() => rename(x))}><Icon name="edit" size={14} /></button>
            <button className="ghost icon-btn" title="Xoá" aria-label={`Xoá bố cục "${x.name}"`} onClick={run(() => { setStored(list.filter((y) => y !== x)); notify(`Đã xoá bố cục "${x.name}".`, back); })}><Icon name="trash" size={14} /></button>
          </div>))}</div>
        <hr />
        {undo && <button onClick={run(undo)}><Icon name="undo" />Hoàn tác thay đổi vừa rồi</button>}
        <button onClick={run(() => apply(emptyLayout(), 'Đã về một khung. Các cuộc trò chuyện vẫn còn ở cột trái.'))}><Icon name="panel" />Về một khung</button>
      </div>}
    </span>
  );
}
