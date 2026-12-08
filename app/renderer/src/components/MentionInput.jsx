// Ô nhập có bảng nhắc tên kiểu Messenger: gõ @ → hiện danh sách thành viên, lọc theo chữ gõ,
// ↑/↓ để chọn, Enter/Tab để chèn, Esc để đóng. Có "@all" (cả nhóm) và mời agent chưa trong nhóm.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ago, Avatar, nameOf, STATUS_VI } from './Common.jsx';
import { fileIcon } from './FileViewer.jsx';

const norm = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Tìm token @… hoặc #… (nhắc cuộc trò chuyện, tên có dấu cách) ngay trước con trỏ
function tokenAt(text, caret) {
  const before = text.slice(0, caret);
  const f = before.match(/(^|\s)@f:(\[?)([^\n\]]{0,80})$/); // @f: → kho file
  if (f) return { kind: 'file', start: caret - f[3].length - f[2].length - 3, query: f[3] };
  const m = before.match(/(^|\s)@([\w\-À-ỹ]*)$/);
  if (m) return { kind: '@', start: caret - m[2].length - 1, query: m[2] };
  const h = before.match(/(^|\s)#(\[?)([^\n#@[\]]{0,40})$/);
  return h ? { kind: '#', start: caret - h[3].length - h[2].length - 1, query: h[3] } : null;
}

function Highlight({ text, q }) {
  if (!q) return text;
  const i = norm(text).indexOf(norm(q));
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export default function MentionInput({ value, onChange, onSubmit, disabled, placeholder, conv, agents, agentMap, statuses, onInvite, conversations = [], onRef, fileRefs = [] }) {
  const ref = useRef(null);
  const [caret, setCaret] = useState(0);
  const [idx, setIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState(null);
  const tok = tokenAt(value, caret);

  // # → cuộc trò chuyện khác; cuộc có agent đang được @ trong tin (không @ ai thì thành viên cuộc này) lên đầu
  const convItems = useMemo(() => {
    if (tok?.kind !== '#') return [];
    const q = norm(tok.query.trim());
    const tagged = [...value.matchAll(/(?<![\w.])@([\w-]+)/g)].map((m) => m[1]).filter((id) => agentMap[id] || id === 'claude');
    const who = tagged.length ? tagged : conv.agents;
    return conversations.filter((c) => c.id !== conv.id && (!q || norm(c.title).includes(q)))
      .map((c) => ({ kind: 'conv', c, mine: c.agents.some((a) => who.includes(a)), who: c.agents.filter((a) => who.includes(a)) }))
      .sort((a, b) => b.mine - a.mine || (b.c.updatedAt ?? 0) - (a.c.updatedAt ?? 0)).slice(0, 8);
  }, [tok?.kind, tok?.query, value, conversations, conv, agentMap]);
  const fileItems = useMemo(() => {
    if (tok?.kind !== 'file') return [];
    const q = norm(tok.query.trim());
    return fileRefs.filter((r) => !q || norm(r.path).includes(q)).map((r) => ({ kind: 'file', r })).slice(0, 12);
  }, [tok?.kind, tok?.query, fileRefs]);
  // gõ tiếp sau # / @f: mà không khớp gì (vd viết "#1 ưu tiên") thì thôi gợi ý
  const open = !!tok && dismissedAt !== tok.start && (tok.kind === '@' || (tok.kind === '#' ? convItems : fileItems).length > 0 || !/\s/.test(tok.query));

  const memberItems = useMemo(() => {
    if (tok?.kind !== '@') return [];
    const q = norm(tok.query);
    // Điểm khớp: 0 = tên/id bắt đầu bằng chữ gõ, 1 = tên/id chứa chữ gõ, 2 = chỉ khớp lĩnh vực, -1 = không khớp
    const score = (a) => {
      if (!q) return 0;
      const names = [norm(a.id), norm(nameOf(a) ?? '')];
      if (names.some((n) => n.startsWith(q) || n.split(/[\s-]+/).some((w) => w.startsWith(q)))) return 0;
      if (names.some((n) => n.includes(q))) return 1;
      if (norm(a.domain ?? '').split(/\s+/).some((w) => w.startsWith(q))) return 2;
      return -1;
    };
    const rank = (list) => list.map((a) => [a, score(a)]).filter(([, sc]) => sc >= 0).sort((x, y) => x[1] - y[1]).map(([a]) => a);
    const out = [];
    if (conv.type === 'group' && (!q || ['all', 'everyone', 'moi', 'nguoi', 'ca', 'nhom'].some((w) => w.startsWith(q)))) out.push({ kind: 'all' });
    out.push(...rank(conv.agents.map((id) => agentMap[id] ?? { id })).map((a) => ({ kind: 'member', a })));
    if (q) out.push(...rank(agents.filter((a) => !conv.agents.includes(a.id) && !a.override?.hidden)).slice(0, 5).map((a) => ({ kind: 'invite', a })));
    if ('file'.startsWith(q) || q === 'f:') out.push({ kind: 'fileHint' }); // lối vào @f:
    return out;
  }, [tok?.kind, tok?.query, tok?.start, conv, agents, agentMap]);
  const items = tok?.kind === '#' ? convItems : tok?.kind === 'file' ? fileItems : memberItems;

  useEffect(() => { setIdx(0); }, [tok?.query, tok?.start]);
  useEffect(() => { ref.current?.querySelector?.('.mention-item.on')?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  const insert = (item) => {
    if (item.kind === 'file' || item.kind === 'fileHint') {
      const before = value.slice(0, tok.start); const after = value.slice(caret).replace(/^\s+/, '');
      const tag = item.kind === 'file' ? `@f:[${item.r.path}] ` : '@f:';
      onChange(before + tag + after);
      const pos = before.length + tag.length;
      requestAnimationFrame(() => { const el = ref.current?.querySelector('textarea'); if (el) { el.focus(); el.setSelectionRange(pos, pos); setCaret(pos); } });
      return;
    }
    if (item.kind === 'conv') {
      const before = value.slice(0, tok.start); const after = value.slice(caret).replace(/^\s+/, '');
      const tag = `#[${item.c.title}] `;
      onChange(before + tag + after); onRef?.(item.c.title, item.c.id);
      const pos = before.length + tag.length;
      requestAnimationFrame(() => { const el = ref.current?.querySelector('textarea'); if (el) { el.focus(); el.setSelectionRange(pos, pos); setCaret(pos); } });
      return;
    }
    const id = item.kind === 'all' ? 'all' : item.a.id;
    if (item.kind === 'invite') onInvite?.(id);
    const before = value.slice(0, tok.start); const after = value.slice(caret);
    const next = `${before}@${id} ${after.replace(/^\s+/, '')}`;
    onChange(next);
    const pos = before.length + id.length + 2;
    requestAnimationFrame(() => { const el = ref.current?.querySelector('textarea'); if (el) { el.focus(); el.setSelectionRange(pos, pos); setCaret(pos); } });
  };

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (open && items.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => (i + 1) % items.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => (i - 1 + items.length) % items.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(items[idx]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissedAt(tok.start); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!disabled) onSubmit(); }
  };
  const sync = (e) => setCaret(e.target.selectionStart ?? 0);

  let section = null;
  return (
    <div className="mention-wrap" ref={ref}>
      {open && (
        <div className="mention-pop" onMouseDown={(e) => e.preventDefault()}>
          {items.length === 0 && <div className="mention-empty">{tok.kind === '#' ? 'Chưa có cuộc trò chuyện nào khác' : tok.kind === 'file' ? (fileRefs.length ? `Không có file nào khớp “${tok.query}”` : 'Kho file trống. Bấm ☆ trên file ở tab File (panel phải) để lưu.') : `Không có ai tên “${tok.query}”`}</div>}
          {items.map((it, i) => {
            if (it.kind === 'file' || it.kind === 'fileHint') {
              const name = it.r?.path.split('/').pop(); const dir = it.r?.path.slice(0, -name.length - 1);
              const head = it.kind === 'file' ? 'Kho file' : 'File';
              const showHead = head !== section; section = head;
              return (
                <div key={it.r?.path ?? 'hint'}>
                  {showHead && <div className="mention-head">{head}</div>}
                  <div className={'mention-item' + (i === idx ? ' on' : '')} onMouseEnter={() => setIdx(i)} onClick={() => insert(it)}>
                    <div className="avatar all file-av" style={{ width: 30, height: 30 }}>{it.kind === 'file' ? fileIcon(it.r.path) : '📎'}</div>
                    <div className="mention-text">
                      {it.kind === 'file' ? <><b><Highlight text={name} q={tok.query.trim()} /></b><span><Highlight text={dir || '.'} q={tok.query.trim()} /></span></>
                        : <><b>@f: chèn file</b><span>từ kho file của project ({fileRefs.length})</span></>}
                    </div>
                  </div>
                </div>
              );
            }
            if (it.kind === 'conv') {
              const head = it.mine ? 'Có ' + it.who.map((a) => '@' + a).join(', ') + ' tham gia' : 'Cuộc trò chuyện khác';
              const showHead = head !== section; section = head;
              return (
                <div key={it.c.id}>
                  {showHead && <div className="mention-head">{head}</div>}
                  <div className={'mention-item' + (i === idx ? ' on' : '')} onMouseEnter={() => setIdx(i)} onClick={() => insert(it)}>
                    {it.c.type === 'direct' ? <Avatar agent={agentMap[it.c.agents[0]]} id={it.c.agents[0]} size={30} /> : <div className="avatar all" style={{ width: 30, height: 30 }}>#</div>}
                    <div className="mention-text">
                      <b><Highlight text={it.c.title} q={tok.query.trim()} /></b>
                      <span>{it.c.agents.map((a) => '@' + a).join(', ')} · {ago(it.c.updatedAt)}</span>
                    </div>
                  </div>
                </div>
              );
            }
            const head = it.kind === 'invite' ? 'Chưa trong cuộc trò chuyện · chọn để mời vào' : 'Thành viên';
            const showHead = head !== section; section = head;
            const on = i === idx;
            return (
              <div key={it.kind + (it.a?.id ?? 'all')}>
                {showHead && <div className="mention-head">{head}</div>}
                <div className={'mention-item' + (on ? ' on' : '')} onMouseEnter={() => setIdx(i)} onClick={() => insert(it)}>
                  {it.kind === 'all' ? (
                    <>
                      <div className="avatar all" style={{ width: 30, height: 30 }}>@</div>
                      <div className="mention-text"><b>Mọi người</b><span>@all · gọi tất cả {conv.agents.length} agent trả lời lần lượt</span></div>
                    </>
                  ) : (
                    <>
                      <span className="mention-av">
                        <Avatar agent={it.a} id={it.a.id} size={30} />
                        {['thinking', 'working', 'waiting'].includes(statuses[`${conv.id}:${it.a.id}`]?.status) && <i className="busy" title={STATUS_VI[statuses[`${conv.id}:${it.a.id}`].status]} />}
                      </span>
                      <div className="mention-text">
                        <b><Highlight text={nameOf(it.a) ?? it.a.id} q={tok.query} /></b>
                        <span>@<Highlight text={it.a.id} q={tok.query} />{it.a.domain ? ' · ' + it.a.domain : ''}{conv.host === it.a.id ? ' · chủ trì' : ''}</span>
                      </div>
                      {it.kind === 'invite' && <span className="chip tiny">＋ mời</span>}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          <div className="mention-foot">{tok.kind === '#' ? 'Agent sẽ nhận bộ nhớ tóm tắt của cuộc được chọn · ' : tok.kind === 'file' ? 'Agent nhận đường dẫn và tự đọc file · ' : ''}↑↓ chọn · Enter/Tab chèn · Esc đóng</div>
        </div>
      )}
      <textarea value={value} placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); sync(e); setDismissedAt(null); }}
        onKeyDown={onKeyDown} onKeyUp={sync} onClick={sync} onSelect={sync} />
    </div>
  );
}
