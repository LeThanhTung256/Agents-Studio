// Xem file agent tạo: markdown hiển thị đẹp (có nút xem mã), văn bản/code, ảnh, PDF (trình xem của Chromium).
// Loại khác (docx, zip…) hoặc muốn sửa: mở bằng app mặc định / hiện trong Finder (chỉ có trong Electron).
import { useEffect, useState } from 'react';
import { call, studio } from '../api.js';
import { Md } from './ChatView.jsx';

const ICONS = [[/\.(md|markdown|txt|rtf|docx?)$/i, '📄'], [/\.pdf$/i, '📕'], [/\.(png|jpe?g|gif|webp|svg)$/i, '🖼️'], [/\.html?$/i, '🌐'],
  [/\.(json|csv|tsv|ya?ml|toml|xml|xlsx?)$/i, '📊'], [/\.(js|mjs|cjs|jsx|ts|tsx|py|cs|gd|lua|c|cpp|h|java|kt|swift|go|rs|sh|css)$/i, '🧩']];
export const fileIcon = (p) => ICONS.find(([re]) => re.test(p))?.[1] ?? '📎';
// ☆/★ lưu hoặc bỏ file khỏi kho file của project (chèn vào ô chat bằng @f:)
export function PinButton({ ctx, path, label }) {
  const saved = (ctx.p.fileRefs ?? []).some((r) => r.path === path);
  const toggle = (e) => {
    e.stopPropagation();
    call(saved ? 'fileref.remove' : 'fileref.add', saved ? { project: ctx.project, path } : { project: ctx.project, paths: [path] }).catch((err) => alert(err.message));
  };
  return (
    <button className={'ghost pin' + (saved ? ' on' : '')} onClick={toggle} title={saved ? 'Bỏ khỏi kho file' : 'Lưu vào kho file (gõ @f: trong ô chat để chèn)'} aria-label={saved ? 'Bỏ khỏi kho file' : 'Lưu vào kho file'}>
      {saved ? '★' : '☆'}{label && <span>{saved ? ' Đã lưu' : ' Lưu vào kho'}</span>}
    </button>
  );
}
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function FileViewer({ ctx, path, wt, onClose }) {
  const [f, setF] = useState(null);
  const [err, setErr] = useState(null);
  const [raw, setRaw] = useState(false);
  const [pdfUrl, setPdfUrl] = useState(null);
  useEffect(() => { setF(null); setErr(null); call('file.read', { project: ctx.project, path, wt }).then(setF).catch((e) => setErr(e.message)); }, [path, wt]);
  useEffect(() => {
    if (f?.kind !== 'pdf') return;
    let url = null;
    fetch('data:application/pdf;base64,' + f.base64).then((r) => r.blob()).then((b) => setPdfUrl((url = URL.createObjectURL(b))));
    return () => { if (url) URL.revokeObjectURL(url); setPdfUrl(null); };
  }, [f]);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const name = path.split('/').pop(); const dir = path.slice(0, -name.length);
  const openExt = () => studio.openPath?.(f.abs).then((r) => r && r !== 'shown' && alert(r)); // openPath trả chuỗi lỗi nếu không mở được
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal viewer" onClick={(e) => e.stopPropagation()}>
        <div className="viewer-head">
          <span className="file-ic">{fileIcon(path)}</span>
          <div className="grow"><b>{name}</b><div className="muted small">{dir || './'}{f ? ` · ${fmtSize(f.size)}` : ''}{wt ? ' · trong bản sao riêng, chưa gộp' : ''}</div></div>
          {f?.kind === 'md' && <div className="seg"><button className={raw ? '' : 'on'} onClick={() => setRaw(false)}>Xem</button><button className={raw ? 'on' : ''} onClick={() => setRaw(true)}>Mã</button></div>}
          {f && <PinButton ctx={ctx} path={path} label />}
          {f && studio.openPath && <button onClick={openExt} title="Mở bằng ứng dụng mặc định của máy (vd Preview, trình duyệt, trình soạn thảo)">Mở bằng app khác</button>}
          {f && studio.showItem && <button onClick={() => studio.showItem(f.abs)}>Hiện trong Finder</button>}
          <button className="ghost" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <div className="viewer-body">
          {err && <div className="red pad">Không mở được: {err}</div>}
          {!f && !err && <div className="muted pad">Đang mở…</div>}
          {f?.kind === 'md' && !raw && <Md text={f.text} />}
          {(f?.kind === 'text' || (f?.kind === 'md' && raw)) && <pre className="file-text">{f.text}</pre>}
          {f?.truncated && <div className="muted small pad">Chỉ hiện 512 KB đầu. Mở bằng app khác để xem đủ.</div>}
          {f?.kind === 'image' && <img className="file-img" src={f.dataUrl} alt={name} />}
          {f?.kind === 'pdf' && pdfUrl && <iframe className="file-pdf" src={pdfUrl} title={name} />}
          {f?.kind === 'other' && (
            <div className="pad muted">Không xem trước được loại file này trong app.{' '}
              {studio.openPath && <button className="primary" onClick={openExt}>Mở bằng app mặc định</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
