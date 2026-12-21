import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../api.js';
import { useDraft } from '../stored.js';
import { act, ask, askText, Avatar, fmtTok, ModelEffortPicker, nameOf, SOURCE_VI, STATUS_VI, TASK_VI, tell, withClaude } from './Common.jsx';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import MentionInput from './MentionInput.jsx';
import AddMemberPopover from './AddMemberPopover.jsx';
import { ApprovalCard } from './ActivityPanel.jsx';
import Icon, { Chevron } from './Icon.jsx';

// Văn bản trong markdown (không đụng code): @tên → <span class="mention"> (bỏ qua email a@b.com);
// xuống dòng đơn giữ là xuống dòng (agent viết báo cáo ĐÃ LÀM / FILE / … mỗi ý một dòng, markdown chuẩn sẽ dồn thành 1 đoạn)
function remarkChatText() {
  const lines = (v) => v.split('\n').flatMap((line, j) => [...(j ? [{ type: 'break' }] : []), ...(line ? [{ type: 'text', value: line }] : [])]);
  const walk = (node) => {
    if (!node.children) return;
    node.children = node.children.flatMap((c) => {
      if (c.type !== 'text') { walk(c); return [c]; }
      return c.value.split(/((?<![\w.])@[\w-]+)/g).flatMap((v, i) => (i % 2 ? [{ type: 'emphasis', data: { hName: 'span', hProperties: { className: 'mention' } }, children: [{ type: 'text', value: v }] }] : lines(v)));
    });
  };
  return walk;
}
const MD_PLUGINS = [remarkGfm, remarkChatText];
// Khối code (prompt ảnh, lệnh, đoạn mẫu…) có nút Sao chép ở góc, nằm ngoài vùng cuộn ngang
function CodeBlock({ node, ...props }) {
  const ref = useRef(null);
  const [ok, setOk] = useState(false);
  const copy = () => navigator.clipboard.writeText((ref.current?.textContent ?? '').replace(/\n$/, '')).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); });
  return <div className="code-wrap"><pre ref={ref} {...props} /><button className={'copy-code' + (ok ? ' ok' : '')} onClick={copy} title="Sao chép khối này">{ok ? '✓ Đã chép' : 'Sao chép'}</button></div>;
}
const MD_COMPONENTS = { a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />, pre: CodeBlock }; // Electron mở link bằng trình duyệt ngoài
export const Md = memo(({ text }) => <div className="md"><Markdown remarkPlugins={MD_PLUGINS} components={MD_COMPONENTS}>{text}</Markdown></div>); // memo: chữ đang chảy vào tin mới thì tin cũ không dựng lại

// Tin dài (> 12 dòng) thu gọn, trừ tin mới nhất (thường là câu bạn đang đọc, có khi vừa yêu cầu Chi tiết)
const isLong = (t = '') => t.split('\n').length > 12 || t.length > 1400;
function Collapsible({ text, defaultOpen, children }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!isLong(text)) return children;
  return <><div className={open ? '' : 'clamp'}>{children}</div><button className="link more" onClick={() => setOpen(!open)}>{open ? 'Thu gọn' : 'Xem thêm'}</button></>;
}

function renderText(t = '', onRef, onFile) {
  // văn bản ngắn (tin người dùng, biên bản): **đậm**, `code`, @tên, #[cuộc trò chuyện], @f:[file] (bấm để mở)
  const parts = t.split(/(\*\*[^*]+\*\*|`[^`]+`|@f:\[[^\]\n]+\]|@[\w-]+|#\[[^\]\n]+\])/g);
  return parts.map((x, i) => x.startsWith('**') ? <b key={i}>{x.slice(2, -2)}</b> : x.startsWith('`') ? <code key={i}>{x.slice(1, -1)}</code>
    : x.startsWith('@f:[') ? <span key={i} className={'ref file' + (onFile ? ' link' : '')} onClick={onFile && (() => onFile(x.slice(4, -1)))} title={x.slice(4, -1)}>📎 {x.slice(4, -1).split('/').pop()}</span>
    : x.startsWith('@') ? <span key={i} className="mention">{x}</span>
    : x.startsWith('#[') ? <span key={i} className={'ref' + (onRef ? ' link' : '')} onClick={onRef && (() => onRef(x.slice(2, -1)))} title={onRef ? 'Mở cuộc trò chuyện này' : undefined}>#{x.slice(2, -1)}</span> : x);
}

// Bộ nhớ được nạp từ cuộc trò chuyện khác (#[tên]): gập sẵn, mở ra xem agent nhận được gì
function MemoryNote({ m, onOpen }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="memory-note">
      <div className="memory-head" aria-expanded={open} {...act(() => setOpen(!open))}>
        <Icon name="memory" /><span>Đã nạp bộ nhớ từ</span>
        <span className="ref link" onClick={(e) => { e.stopPropagation(); onOpen(m.ref.id); }} title="Mở cuộc trò chuyện này">#{m.ref.title}</span>
        {m.count > 0 && <span className="muted small">· tóm {m.count} tin</span>}
        <div className="spacer" />
        <Chevron open={open} />
      </div>
      {open && <Md text={m.text} />}
    </div>
  );
}

const STARTERS = ['Bạn giúp được gì cho dự án này?', 'Xem qua dự án và nói việc nên làm trước', 'Có rủi ro nào tôi nên biết?'];
const MEETING_STARTERS = ['Chốt mục tiêu và phạm vi cho tuần này', 'Rà lại rủi ro lớn nhất và ai xử lý', 'Chia việc cho tính năng tiếp theo'];

export async function renameConv({ project }, conv) {
  const title = await askText('Đổi tên cuộc trò chuyện', conv.title);
  if (title && title !== conv.title) call('conv.update', { project, id: conv.id, patch: { title } }).catch((e) => tell('Không đổi được tên\n' + e.message));
}

export default function ChatView({ ctx, conv, detached }) {
  const { s, p, project, agentMap, setModal } = ctx;
  const [text, setText] = useDraft(conv.id);
  const [turn, setTurn] = useState({});
  const [showCfg, setShowCfg] = useState(false);
  const [eff, setEff] = useState({});
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [refs, setRefs] = useState({}); // #[tên] đã chọn từ gợi ý → id cuộc trò chuyện (tên có thể trùng)
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);
  const listRef = useRef(null);
  const composerRef = useRef(null);
  const ctxConvAgents = useRef(conv.agents);
  useEffect(() => { ctxConvAgents.current = conv.agents; }, [conv.agents]);
  const msgs = s.messages[conv.id] ?? [];
  const running = !!s.running[conv.id];
  const models = p.models;

  useEffect(() => { call('conv.effective', { project, id: conv.id, turn }).then(setEff).catch(() => {}); }, [conv, turn, p.settings, p.agents]);
  // Chỉ tự cuộn khi đang ở cuối danh sách (hoặc bạn vừa gửi tin), để đọc tin cũ không bị kéo xuống
  const stick = useRef(true);
  const lastTop = useRef(0);
  const lastLen = useRef(msgs.length);
  const [atBottom, setAtBottom] = useState(true);
  const toBottom = () => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; };
  const onScroll = () => {
    const el = listRef.current;
    // chỉ thôi bám đáy khi bạn thật sự cuộn lên: nội dung mới có thể dài ra trước khi sự kiện cuộn tới
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) stick.current = true; else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
    setAtBottom(stick.current);
  };
  useEffect(() => { stick.current = true; setAtBottom(true); toBottom(); }, [conv.id]);
  // khung đổi cỡ (ô nhập cao lên, chia khung, thẻ duyệt hiện ra) mà đang ở cuối thì vẫn ở cuối
  useEffect(() => { const o = new ResizeObserver(() => stick.current && toBottom()); o.observe(listRef.current); return () => o.disconnect(); }, []);
  useEffect(() => {
    const grew = msgs.length > lastLen.current; lastLen.current = msgs.length;
    if (stick.current || (grew && msgs.at(-1)?.role === 'user')) toBottom();
  }, [msgs.length, s.drafts, p.approvals?.length]);

  const drafts = conv.agents.map((a) => ({ a, text: s.drafts[`${conv.id}:${a}`], st: s.statuses[`${conv.id}:${a}`] })).filter((x) => x.st && ['thinking', 'working', 'waiting'].includes(x.st.status));

  const update = (patch) => call('conv.update', { project, id: conv.id, patch });
  // extra: ghi đè cho riêng lần gửi này (vd { detail: true } từ nút "Nói rõ hơn")
  const send = async (force = false, override, extra) => {
    const t = (override ?? text).trim(); if (!t) return;
    await call('chat.send', { project, convId: conv.id, text: t, turn: { ...turn, ...extra, ...(override ? {} : { refs }) }, force });
    if (!override) { setText(''); setTurn(({ detail, ...rest }) => rest); setRefs({}); } // "Chi tiết" chỉ áp cho tin vừa gửi
  };
  const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
  const task = conv.taskId ? p.tasks?.find((t) => t.id === conv.taskId) : null;
  const assign = (initial) => setModal({ type: 'newTask', initial });
  const openConv = (id) => id && ctx.setSel?.({ type: 'conv', id });

  // Tổng chi phí cuộc trò chuyện: số đã lưu theo phiên, đè bằng số live khi có
  const totals = useMemo(() => {
    const keys = new Set([...(p.sessions ?? []).map((x) => x.key), ...Object.keys(s.usage)].filter((k) => k.startsWith(conv.id + ':')));
    const sum = { cost: 0, in: 0, out: 0 };
    for (const k of keys) {
      const t = s.usage[k]?.totals ?? p.sessions?.find((x) => x.key === k)?.totals; if (!t) continue;
      sum.cost += t.cost ?? 0; sum.in += (t.input ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0); sum.out += t.output ?? 0;
    }
    return sum;
  }, [p.sessions, s.usage, conv.id]);

  const members = (
    <div className={'members' + (conv.agents.length > 5 ? ' many' : '')}>
      {conv.agents.map((a) => (
        <span key={a} className={'member' + (conv.host === a ? ' host' : '')} title={a + (conv.host === a ? ' · chủ trì' : '')}>
          <Avatar agent={agentMap[a]} id={a} size={20} /><span className="member-name">{nameOf(agentMap[a]) ?? a}</span>
          {conv.host === a && <Icon name="star" size={12} fill />}
          {conv.agents.length > 1 && <button className="x" onClick={() => update({ agents: conv.agents.filter((x) => x !== a) })} aria-label={`Bỏ ${a} khỏi cuộc trò chuyện`}><Icon name="x" size={11} /></button>}
        </span>
      ))}
      <span className="add-member">
        <button className="ghost" onClick={() => setAddOpen(!addOpen)} title="Tìm và thêm nhân sự" aria-label="Thêm người"><Icon name="plus" size={14} />{conv.agents.length < 4 && <span className="member-name">Thêm người</span>}</button>
        {addOpen && <AddMemberPopover agents={withClaude(p.agents)} members={conv.agents} warnAt={p.settings.budget.warnGroupSize} onAdd={(id) => { ctxConvAgents.current = [...ctxConvAgents.current, id]; update({ agents: ctxConvAgents.current }); }} onClose={() => setAddOpen(false)} />}
      </span>
      <span className="spacer" />
      {totals.cost > 0 && <span className="small muted cost" title={`Chi phí cả cuộc\nToken vào ${fmtTok(totals.in)} (gồm cache) · token ra ${fmtTok(totals.out)}`}>≈${totals.cost.toFixed(2)}</span>}
    </div>
  );
  return (
    <div className="chat">
      <div className="chat-head">
        <div className="head-row">
          {/* trong khung đã có tên ở tab (đổi tên ở menu), chỉ cửa sổ riêng mới cần dòng tên */}
          {!detached ? members : <input className="title-input grow" aria-label="Tên cuộc trò chuyện" defaultValue={conv.title} key={conv.id + conv.title} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.target.blur()} onBlur={(e) => e.target.value !== conv.title && update({ title: e.target.value })} />}
          <div className="head-modes">
          <div className="seg">
            <button className={conv.mode === 'discuss' ? 'on' : ''} onClick={() => update({ mode: 'discuss' })} title="Chỉ đọc, phiên nhẹ, rẻ">Thảo luận</button>
            <button className={conv.mode === 'work' ? 'on' : ''} onClick={() => update({ mode: 'work' })} title="Đủ công cụ, thay đổi qua Hộp duyệt">Làm việc</button>
          </div>
          {conv.type === 'group' && (
            <div className="seg" title="Hỏi đáp: agent chỉ đề xuất người cần hỏi, bạn bấm mới gọi. Họp: chủ trì tự gọi tối đa 3 người rồi chốt biên bản.">
              <button className={conv.kind !== 'meeting' ? 'on' : ''} onClick={() => update({ kind: 'qa' })}>Hỏi đáp</button>
              <button className={conv.kind === 'meeting' ? 'on' : ''} onClick={() => update({ kind: 'meeting', mode: 'discuss' })}>Họp</button>
            </div>
          )}
          </div>
          <span className="menu-anchor" ref={menuRef}>
            <button className={'ghost icon-btn' + (menuOpen ? ' on' : '')} onClick={() => setMenuOpen(!menuOpen)} title="Cài đặt cuộc trò chuyện" aria-label="Cài đặt cuộc trò chuyện"><Icon name="settings" /></button>
            {menuOpen && (
              <div className="conv-menu">
                {conv.type === 'group' && !conv.taskId && (
                  <label className="menu-row">Xếp vào nhóm
                    <select value={conv.groupId ?? ''} onChange={(e) => update({ groupId: e.target.value || null })}>
                      <option value="">Chưa xếp nhóm</option>
                      {(p.convGroups ?? []).map((g) => <option key={g.id} value={g.id}>{g.icon} {g.name}</option>)}
                    </select>
                  </label>
                )}
                {conv.type === 'group' && (
                  <label className="menu-row">Chủ trì
                    <select value={conv.host ?? ''} onChange={(e) => update({ host: e.target.value })}>
                      {conv.agents.map((a) => <option key={a} value={a}>{nameOf(agentMap[a]) ?? a}</option>)}
                    </select>
                  </label>
                )}
                {conv.type === 'group' && conv.kind !== 'meeting' && (
                  <div className="menu-row" title="Khi bạn gọi nhiều agent trong cùng một tin (vd @a @b hoặc @all)">Nhiều người được gọi
                    <div className="seg">
                      <button className={conv.parallel !== false ? 'on' : ''} onClick={() => update({ parallel: true })} title="Trả lời đồng thời, không chờ nhau">Song song</button>
                      <button className={conv.parallel === false ? 'on' : ''} onClick={() => update({ parallel: false })} title="Người sau đọc được câu trả lời của người trước">Lần lượt</button>
                    </div>
                  </div>
                )}
                <button className={showCfg ? 'on' : ''} onClick={() => { setShowCfg(!showCfg); setMenuOpen(false); }}><Icon name="settings" />Model, effort theo từng người…</button>
                {!detached && <button onClick={() => { setMenuOpen(false); renameConv(ctx, conv); }}><Icon name="edit" />Đổi tên…</button>}
                {!detached && <button onClick={() => { ctx.popOut('conv:' + conv.id); setMenuOpen(false); }}><Icon name="external" />Tách ra cửa sổ riêng</button>}
                {!detached && <button className="danger" onClick={async () => { setMenuOpen(false); if (await ask(`Xoá cuộc trò chuyện này?\n${conv.title}`, 'Xoá')) call('conv.delete', { project, id: conv.id }).then(() => ctx.setSel(null)).catch((e) => tell('Không xoá được\n' + e.message)); }}><Icon name="trash" />Xoá cuộc trò chuyện</button>}
              </div>
            )}
          </span>
        </div>
        {detached && members}
        {conv.mode === 'work' && conv.worktree && (
            <span className="wt-bar" title={`Agent sửa file trong bản sao riêng: ${conv.worktree.cwd}\nProject chính không đổi cho tới khi bạn gộp.`}>
              <span className="chip">Bản sao riêng{conv.worktree.changed ? ` · ${conv.worktree.changed} file đổi` : ''}</span>
              <button disabled={running} onClick={() => call('worktree.merge', { project, convId: conv.id }).catch((e) => tell('Không gộp được\n' + e.message))} title="Đưa thay đổi của agent vào project chính (file bị sửa ở cả hai nơi sẽ được đánh dấu chỗ đụng nhau)">Gộp vào project</button>
              <button className="ghost" disabled={running} onClick={async () => await ask('Bỏ bản sao riêng?\nMọi thay đổi chưa gộp sẽ mất.', 'Bỏ bản sao') && call('worktree.discard', { project, convId: conv.id }).catch((e) => tell('Không bỏ được bản sao\n' + e.message))} title="Xoá bản sao, bỏ thay đổi chưa gộp">Bỏ bản sao</button>
            </span>
          )}
      </div>

      {task && (
        <div className="task-bar">
          <span className={'status task-' + task.status}>{TASK_VI[task.status]}</span>
          <span className="grow"><b>Việc:</b> {task.title}{task.acceptance && <span className="muted"> · xong khi: {task.acceptance}</span>}</span>
          {task.status === 'todo' && <button className="small primary" disabled={running} onClick={() => call('task.run', { project, id: task.id })}>Chạy</button>}
          {task.status !== 'done' && <button className="small" onClick={() => call('task.update', { project, id: task.id, patch: { status: 'done' } })}><Icon name="check" size={14} />Đánh dấu xong</button>}
        </div>
      )}

      {showCfg && (
        <div className="cfg">
          <div className="cfg-row"><b>Cả cuộc trò chuyện</b>
            <ModelEffortPicker models={models} value={conv.overrides?.all ?? {}} onChange={(v) => update({ overrides: { all: v } })} />
          </div>
          {conv.agents.map((a) => (
            <div key={a} className="cfg-row">
              <span><Avatar agent={agentMap[a]} id={a} size={18} /> {a}</span>
              <ModelEffortPicker models={models} value={conv.overrides?.[a] ?? {}} onChange={(v) => update({ overrides: { [a]: v } })} />
              <span className="muted small">→ {eff[a]?.model ?? 'mặc định'} ({SOURCE_VI[eff[a]?.modelSource]}) · {eff[a]?.effort ?? 'mặc định'} ({SOURCE_VI[eff[a]?.effortSource]})</span>
            </div>
          ))}
          <div className="muted small">Thứ tự ưu tiên: lượt này › cuộc trò chuyện · agent › cuộc trò chuyện › agent (trong app) › studio/file agent. Đổi model giữa phiên làm mất prompt cache: lượt kế tiếp nạp lại ngữ cảnh.</div>
        </div>
      )}

      <div className="msgs" ref={listRef} onScroll={onScroll}>
        {conv.minutes && <Minutes m={conv.minutes} agentMap={agentMap} tasks={p.tasks ?? []} onOpen={(convId) => ctx.setSel({ type: 'conv', id: convId })}
          onAssign={(it, i) => assign({ owner: it.owner ?? '', title: it.title, acceptance: it.acceptance, context: conv.minutes.text, fromMinutes: { convId: conv.id, index: i } })} />}
        {msgs.length === 0 && !running && (
          <div className="chat-empty">
            <div className="stack big">{conv.agents.slice(0, 4).map((a) => <Avatar key={a} agent={agentMap[a]} id={a} size={52} />)}</div>
            <h2>{conv.type === 'group' ? (conv.kind === 'meeting' ? 'Phòng họp đã sẵn sàng' : 'Cả nhóm đã có mặt') : `${nameOf(agentMap[conv.agents[0]]) ?? conv.agents[0]} đang chờ bạn`}</h2>
            <p className="muted">{conv.type === 'group' ? 'Gõ @tên để gọi đích danh, không gọi ai thì người chủ trì trả lời.' : agentMap[conv.agents[0]]?.domain ?? 'Nhắn một câu để bắt đầu.'}</p>
            <div className="starters">{(conv.kind === 'meeting' ? MEETING_STARTERS : STARTERS).map((t) => <button key={t} onClick={() => { setText(t); document.activeElement?.blur(); composerRef.current?.querySelector('textarea')?.focus(); }}>{t}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => <Message key={m.id} m={m} agentMap={agentMap} latest={i === msgs.length - 1} onOpenConv={openConv}
          onFile={(path) => setModal({ type: 'file', path })}
          onRef={(title) => openConv(m.refs?.find((r) => r.title === title)?.id ?? p.conversations.find((c) => c.title.toLowerCase() === title.toLowerCase())?.id)}
          onForce={m.kind === 'budget' && lastUser ? () => send(true, lastUser.text) : null}
          onMore={m.role === 'agent' ? () => send(false, `@${m.agentId} nói rõ hơn ý trên`, { detail: true }) : null}
          onAsk={(a) => send(false, `@${a} ${m.handoff?.ask || `cho ý kiến về câu trả lời của @${m.agentId}`}`)}
          onAssign={(a) => assign({ owner: a, title: m.handoff?.ask ?? '', brief: m.handoff?.ask ?? '', context: `Đề xuất từ @${m.agentId}:\n${m.text}` })}
          onAssignSelf={() => assign({ owner: m.agentId, context: `Từ câu trả lời của @${m.agentId}:\n${m.text}` })} />)}
        {drafts.map(({ a, text: t, st }) => (
          <div key={'draft' + a} className="msg agent draft">
            <Avatar agent={agentMap[a]} id={a} />
            <div className="bubble">
              <div className="msg-head"><b>{nameOf(agentMap[a]) ?? a}</b> <span className={'status ' + st.status}>{STATUS_VI[st.status]}</span> {st.activity && <span className="muted small">· {st.activity}</span>}</div>
              {t && <Md text={t} />}
              {(p.approvals ?? []).filter((x) => x.convId === conv.id && x.agentId === a).map((x) => <ApprovalCard key={x.id} ctx={ctx} a={x} />)}
              {!t && st.status !== 'waiting' && <div className="typing"><i /><i /><i /></div>}
            </div>
          </div>
        ))}
        <div className="jump">
          {!atBottom && <button onClick={() => { stick.current = true; setAtBottom(true); toBottom(); }} title="Cuộn xuống tin mới nhất" aria-label="Cuộn xuống dưới cùng">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v9M4 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>}
        </div>
      </div>

      <div className="composer" ref={composerRef}>
        <MentionInput value={text} onChange={setText} onSubmit={() => send()}
          placeholder={running ? 'Nhắn tiếp, hoặc @tên để gọi thêm người…' : `Nhắn cho ${conv.type === 'group' ? 'nhóm' : (nameOf(agentMap[conv.agents[0]]) ?? '@' + conv.agents[0])}…  @ gọi tên, @f: chèn file, # nhắc cuộc khác`}
          conv={conv} agents={withClaude(p.agents)} agentMap={agentMap} statuses={s.statuses}
          conversations={p.conversations} fileRefs={p.fileRefs} onRef={(title, id) => { setRefs((r) => ({ ...r, [title]: id })); call('memory.get', { project, id }).catch(() => {}); }}
          onInvite={(id) => update({ agents: [...conv.agents, id] })} />
        <div className="composer-bar">
          <ModelEffortPicker compact models={models} value={turn} onChange={setTurn} inheritLabel="mặc định" />
          <div className="seg" title="Mặc định agent trả lời ngắn. Chọn Chi tiết (hoặc viết 'chi tiết', 'giải thích', 'nói rõ') để có câu trả lời đầy đủ cho tin này.">
            <button className={!turn.detail ? 'on' : ''} onClick={() => setTurn({ ...turn, detail: false })}>Ngắn</button>
            <button className={turn.detail ? 'on' : ''} onClick={() => setTurn({ ...turn, detail: true })}>Chi tiết</button>
          </div>
          <span className="small muted mode-info">{conv.mode === 'discuss' ? `Thảo luận · phiên ${{ false: 'đầy đủ', true: 'nhẹ', ultra: 'siêu nhẹ' }[String(p.settings.modes.discuss.lite ?? 'ultra')]}` : `Làm việc · ${{ full: 'phiên đầy đủ', noConnectors: 'không connector claude.ai', project: 'chỉ cấu hình project' }[p.settings.modes.work.session ?? 'noConnectors']}`}</span>
          {running && <button className="danger stop" onClick={() => call('chat.stop', { project, convId: conv.id })} title="Dừng mọi agent đang trả lời"><Icon name="stop" fill size={14} />Dừng</button>}
          <button className="primary send" disabled={!text.trim()} onClick={() => send()} aria-label="Gửi" title="Gửi (Enter)"><Icon name="send" size={18} /></button>
        </div>
      </div>
    </div>
  );
}

// Biên bản họp ghim đầu cuộc trò chuyện; mỗi việc có nút Giao (mở form giao việc) hoặc trạng thái task đã giao
function Minutes({ m, agentMap, tasks, onAssign, onOpen }) {
  const [open, setOpen] = useState(false); // gập sẵn để không che khung chat; dòng tóm tắt nhắc việc chưa giao
  const unassigned = m.tasks.filter((it) => !it.taskId).length;
  return (
    <div className="minutes">
      <div className="minutes-head" aria-expanded={open} {...act(() => setOpen(!open))}>
        <Icon name="pin" /><b>Biên bản</b><span className="muted small ellipsis">do @{m.by} chốt · {m.decisions.length} quyết định · {m.tasks.length} việc</span>
        {unassigned > 0 && <span className="chip acc">{unassigned} việc chưa giao</span>}
        <div className="spacer" /><Chevron open={open} />
      </div>
      {open && <>
        {m.decisions.length > 0 && <><div className="mh">Quyết định</div><ul>{m.decisions.map((d, i) => <li key={i}>{renderText(d)}</li>)}</ul></>}
        {m.tasks.length > 0 && <div className="mh">Việc</div>}
        {m.tasks.map((it, i) => {
          const t = it.taskId && tasks.find((x) => x.id === it.taskId);
          return (
            <div key={i} className="minute-task">
              {it.owner ? <Avatar agent={agentMap[it.owner]} id={it.owner} size={18} /> : <span className="muted small">chưa rõ ai</span>}
              <span className="grow">{renderText(it.title)}{it.acceptance && <span className="muted small"> · xong khi: {it.acceptance}</span>}</span>
              {t ? <button className="small" onClick={() => onOpen(t.convId)}>{TASK_VI[t.status]} →</button> : <button className="small primary" onClick={() => onAssign(it, i)}>Giao</button>}
            </div>
          );
        })}
        {m.open.length > 0 && <><div className="mh">Câu hỏi mở</div><ul>{m.open.map((d, i) => <li key={i}>{renderText(d)}</li>)}</ul></>}
      </>}
    </div>
  );
}

function Message({ m, agentMap, busy, latest, onForce, onMore, onAsk, onAssign, onAssignSelf, onRef, onOpenConv, onFile }) {
  const [copied, setCopied] = useState(false);
  if (m.kind === 'memory') return <MemoryNote m={m} onOpen={onOpenConv} />;
  if (m.role === 'system') return <div className={'sysmsg ' + (m.kind ?? '')}>{m.text} {onForce && <button className="small" onClick={onForce}>Vẫn gửi</button>}</div>;
  if (m.role === 'user') {
    const tags = [m.turn?.model, m.turn?.effort, m.turn?.detail && 'chi tiết'].filter(Boolean);
    return <div className="msg user"><div className="bubble"><div className="msg-text">{renderText(m.text, onRef, onFile)}</div>{tags.length > 0 && <div className="meta">lượt này: {tags.join(' · ')}</div>}</div></div>;
  }
  const a = agentMap[m.agentId];
  const u = m.usage;
  const tip = [
    `model: ${SOURCE_VI[m.modelSource] ?? '—'} · effort: ${SOURCE_VI[m.effortSource] ?? '—'}`,
    u && `vào: ${u.in} mới + ${u.cacheRead} đọc cache + ${u.cacheWrite} ghi cache · ra: ${u.out}`,
    m.context?.pct != null && `context ${m.context.pct}%`,
  ].filter(Boolean).join('\n');
  return (
    <div className={'msg agent' + (latest ? ' latest' : '')}>
      <Avatar agent={a} id={m.agentId} />
      <div className="bubble">
        <div className="msg-head"><b>{nameOf(a) ?? m.agentId}</b>{a?.domain && <span className="role"> · {a.domain}</span>}</div>
        <Collapsible text={m.text} defaultOpen={latest}><Md text={m.text} /></Collapsible>
        {m.handoff?.to?.length > 0 && (
          <div className="handoff">
            <span className="small muted">Đề xuất hỏi:</span>
            {m.handoff.to.map((x) => <span key={x} className="row-btns">
              <button className="small" disabled={busy} onClick={() => onAsk(x)} title={m.handoff.ask || ''}>Hỏi @{x}</button>
              <button className="small" onClick={() => onAssign(x)} title="Giao thành việc (chế độ Làm việc, cuộc trò chuyện riêng)">Giao việc</button>
            </span>)}
          </div>
        )}
        <div className="meta" title={tip}>
          {(m.model ?? m.requestedModel ?? 'model mặc định').replace(/^claude-/, '')} · {m.effort ?? 'effort mặc định'}
          {u && <> · {fmtTok(u.in + u.cacheRead + u.cacheWrite)}→{fmtTok(u.out)} tok</>}
          {m.cost != null && <> · ${m.cost.toFixed(3)}</>}
          <span className="actions">
            {onMore && <button className="link" disabled={busy} onClick={onMore} title="Hỏi lại agent này, trả lời chi tiết">Nói rõ hơn</button>}
            <button className="link" onClick={onAssignSelf} title="Giao cho agent này một việc từ câu trả lời trên (chế độ Làm việc)">Giao việc</button>
            <button className="link" onClick={() => navigator.clipboard.writeText(m.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}>{copied ? 'Đã chép' : 'Sao chép'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
