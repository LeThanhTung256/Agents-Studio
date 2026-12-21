import { useState } from 'react';
import { call } from '../api.js';
import { Modal, ModelEffortPicker } from './Common.jsx';
import Icon from './Icon.jsx';
import Connectors from './Connectors.jsx';
import TrustBox from './TrustBox.jsx';
import { loadTheme, PRESETS, saveTheme, THEME_KEYS, themeColors } from '../theme.js';

const TABS = [['models', 'Model & phiên', 'sparkle'], ['budget', 'Ngân sách & duyệt', 'shield'], ['connectors', 'Kết nối', 'plug'], ['health', 'Sức khoẻ studio', 'pulse'], ['roster', 'Nhóm agent', 'users'], ['appearance', 'Giao diện', 'palette']];

export default function Settings({ ctx, tab: initialTab = 'models', onClose }) {
  const { p, project, s } = ctx;
  const [tab, setTab] = useState(initialTab);
  const st = p.settings; const h = p.health ?? {};
  const set = (patch) => call('project.settings', { project, patch });
  const groups = [...new Set(p.agents.map((a) => a.group))];
  return (
    <Modal className="settings" title="Cài đặt" onClose={onClose}>
        <nav className="set-nav" aria-label="Mục cài đặt">
          <h3>Cài đặt</h3>
          {TABS.map(([k, l, icon]) => <button key={k} className={'ghost' + (tab === k ? ' on' : '')} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Icon name={icon} />{l}</button>)}
        </nav>
        <div className="set-body">
        <div className="modal-head"><h3>{TABS.find(([k]) => k === tab)[1]}</h3><button className="ghost icon-btn" aria-label="Đóng" onClick={onClose}><Icon name="x" /></button></div>
        {tab === 'appearance' && <Appearance />}
        {tab === 'connectors' && <Connectors ctx={ctx} />}
        {tab === 'models' && (
          <div className="form">
            <h4>Chế độ Thảo luận</h4>
            <div className="kv"><span>Model / effort mặc định</span><ModelEffortPicker models={p.models} value={st.modes.discuss} onChange={(v) => set({ modes: { discuss: v } })} inheritLabel="mặc định Claude Code" /></div>
            <label><input type="checkbox" checked={st.modes.discuss.applyToAllAgents !== false} onChange={(e) => set({ modes: { discuss: { applyToAllAgents: e.target.checked } } })} /> Áp dụng cả cho agent có model ghi sẵn trong file (vd producer = opus) để tiết kiệm</label>
            <div className="kv"><span>Loại phiên</span>
              <select value={String(st.modes.discuss.lite ?? 'ultra')} onChange={(e) => set({ modes: { discuss: { lite: e.target.value === 'ultra' ? 'ultra' : e.target.value === 'true' } } })}>
                <option value="false">Đầy đủ (~44k token)</option>
                <option value="true">Nhẹ (~16k token)</option>
                <option value="ultra">Siêu nhẹ (~6k token)</option>
              </select>
            </div>
            {st.modes.discuss.lite === 'ultra' && <label><input type="checkbox" checked={!!st.modes.discuss.condensed} onChange={(e) => set({ modes: { discuss: { condensed: e.target.checked } } })} /> Dùng hồ sơ rút gọn thay cho prompt đầy đủ của agent (rẻ hơn nữa, agent kém sâu hơn; cần "Viết giới thiệu" trước)</label>}
            <p className="muted small">Số token là chi phí mở mỗi phiên. <b>Siêu nhẹ</b>: chỉ prompt của agent và tóm tắt CLAUDE.md. <b>Nhẹ</b>: tắt connector, plugin, MCP. Loại nào cũng chỉ đọc file, không sửa. Phiên đang mở: bấm "Làm mới phiên" ở tab Tiến độ để đổi theo.</p>
            <h4>Độ dài trả lời</h4>
            <div className="kv"><span>Mặc định cho mọi agent</span>
              <select value={st.reply?.length ?? 'short'} onChange={(e) => set({ reply: { length: e.target.value } })}>
                <option value="short">Ngắn (≤ 5 câu, tiết kiệm nhất)</option>
                <option value="normal">Vừa đủ</option>
              </select>
            </div>
            <p className="muted small">Áp dụng ngay cho cả phiên đang mở. Cần câu dài cho một tin: chọn "Chi tiết" ở ô nhập, bấm "Nói rõ hơn", hoặc viết "chi tiết", "giải thích", "nói rõ".</p>
            <h4>Chế độ Làm việc</h4>
            <div className="kv"><span>Model / effort mặc định</span><ModelEffortPicker models={p.models} value={st.modes.work} onChange={(v) => set({ modes: { work: v } })} inheritLabel="theo agent / Claude Code" /></div>
            <div className="kv"><span>Loại phiên</span>
              <select value={st.modes.work.session ?? 'noConnectors'} onChange={(e) => set({ modes: { work: { session: e.target.value } } })}>
                <option value="noConnectors">Không connector claude.ai (~17k token)</option>
                <option value="full">Đầy đủ (~18k token)</option>
                <option value="project">Chỉ cấu hình project (~15k token)</option>
              </select>
            </div>
            <div className="kv"><span>Nhiều cuộc Làm việc cùng lúc</span>
              <select value={st.modes.work.concurrency ?? 'locks'} onChange={(e) => set({ modes: { work: { concurrency: e.target.value } } })}>
                <option value="locks">Song song, khoá theo file</option>
                <option value="worktree">Bản sao riêng (git worktree)</option>
                <option value="serial">Lần lượt, chờ cuộc trước xong</option>
              </select>
            </div>
            <p className="muted small"><b>Khoá theo file</b>: agent giữ file từ lúc bắt đầu ghi tới hết lượt (xem ở tab File); file ghi bằng lệnh Bash không được khoá. <b>Bản sao riêng</b>: cần git, xong thì bấm gộp ở đầu cuộc trò chuyện; cuộc đã có bản sao vẫn dùng nó tới khi bạn bấm "Bỏ bản sao".</p>
            <p className="muted small">Connector claude.ai là Gmail, Drive, Calendar… <b>Chỉ cấu hình project</b>: bỏ thêm plugin, skill, MCP cài trên máy; hook, rule, skill của studio vẫn giữ. Chi phí chủ yếu đến từ số lần agent đọc, ghi file.</p>
            <p className="muted small">Khi Làm việc, model trong file agent thắng mặc định ở đây. Muốn khác nữa: đổi ở hồ sơ agent, ở cuộc trò chuyện, hoặc ở từng tin gửi.</p>
            <p className="muted small">{p.models?.length ? `Danh sách model lấy từ Claude Code (${p.models.length} model).` : 'Chưa tải được danh sách model từ Claude Code, đang dùng danh sách dự phòng.'}</p>
          </div>
        )}
        {tab === 'budget' && (
          <div className="form">
            <label><input type="checkbox" checked={!!st.strictApproval} onChange={(e) => set({ strictApproval: e.target.checked })} /><span><b>Duyệt nghiêm ngặt</b><span className="small muted block">Mọi Write/Edit/Bash đều vào Hộp duyệt, bỏ qua quy tắc cho phép sẵn của studio ({h.projectAllowRules ?? 0} quy tắc)</span></span></label>
            <div className="kv"><span>Tạm dừng khi hạn mức 5 giờ đạt</span><span className="unit"><input type="number" min="10" max="100" value={st.budget.pauseAtFiveHourPct} onChange={(e) => set({ budget: { pauseAtFiveHourPct: +e.target.value } })} />%</span></div>
            <div className="kv"><span>Cảnh báo khi nhóm có từ</span><span className="unit"><input type="number" min="2" max="20" value={st.budget.warnGroupSize} onChange={(e) => set({ budget: { warnGroupSize: +e.target.value } })} />agent</span></div>
            <div className="kv"><span>Số lượt agent tự nói tiếp tối đa mỗi vòng</span><span className="unit"><input type="number" min="0" max="20" value={st.budget.maxAutoTurnsPerRound} onChange={(e) => set({ budget: { maxAutoTurnsPerRound: +e.target.value } })} />lượt</span></div>
          </div>
        )}
        {tab === 'health' && (
          <div className="form">
            <div className="row-btns"><b>Kiểm tra lúc {h.checkedAt ? new Date(h.checkedAt).toLocaleTimeString('vi-VN') : '—'}</b><div className="spacer" /><button disabled={s.healthChecking} onClick={() => call('project.health', { project })}>{s.healthChecking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}</button></div>
            <p className="muted small">Kiểm tra không gọi model nên không tốn token.</p>
            <TrustBox project={project} />
            {(h.issues ?? []).length === 0 && <div className="issue ok">Không có vấn đề.</div>}
            {(h.issues ?? []).filter((i) => i.id !== 'trust').map((i, k) => <div key={k} className={'issue ' + i.level}>{i.text}{i.fix && <div className="mono small">{i.fix}</div>}</div>)}
            <div className="kv"><span>Tài khoản</span><b>{h.account ? `${h.account.email ?? ''} · ${h.account.subscriptionType ?? 'không phải gói'}` : '—'}</b></div>
            <div className="kv"><span>Agent Claude thấy</span><b>{h.agentsSeenByClaude ?? '—'}</b></div>
            <h4>Plugin</h4>
            {(h.plugins ?? []).map((x) => <div key={x.id} className="kv"><span>{x.id}</span><b>{x.enabled ? 'bật' : 'tắt'} · {x.version}</b></div>)}
            <h4>Hook của studio</h4>
            <div className="chips">{(h.hooks ?? []).map((x) => <span key={x} className="chip">{x}</span>)}</div>
          </div>
        )}
        {tab === 'roster' && (
          <div className="form">
            <p className="muted small">Ẩn cả nhóm khỏi danh bạ (vd nhóm Godot/Unreal trong project Unity). Lưu ý: ẩn trên giao diện chưa giảm context của phiên.</p>
            {groups.map((g) => (
              <label key={g}><input type="checkbox" checked={!(st.hiddenGroups ?? []).includes(g)} onChange={(e) => set({ hiddenGroups: e.target.checked ? (st.hiddenGroups ?? []).filter((x) => x !== g) : [...(st.hiddenGroups ?? []), g] })} /> {g} <span className="muted">({p.agents.filter((a) => a.group === g).length})</span></label>
            ))}
          </div>
        )}
        </div>
    </Modal>
  );
}

// Giao diện: lưu theo máy, áp cho mọi project và cửa sổ
function Appearance() {
  const [t, setT] = useState(loadTheme);
  const update = (patch) => { const n = { ...t, ...patch }; setT(n); saveTheme(n); };
  const colors = themeColors(t);
  return (
    <div className="form">
      <h4>Bộ màu</h4>
      <div className="theme-grid">
        {Object.entries(PRESETS).map(([k, p]) => (
          <button key={k} className={'theme-card' + (t.preset === k ? ' on' : '')} onClick={() => update({ preset: k, colors: null })}>
            <span className="swatches" style={{ background: p.flag ? p.bg : `linear-gradient(120deg, ${p.bg} 35%, color-mix(in srgb, ${p.acc} 45%, ${p.bg}), color-mix(in srgb, ${p.acc2} 45%, ${p.bg}))` }}>{(p.flag ?? ['fg', 'acc', 'acc2', 'ok', 'warn', 'err'].map((x) => p[x])).map((c) => <i key={c} style={{ background: c }} />)}</span>
            <span>{p.name}{t.preset === k && t.colors ? ' · đã chỉnh' : ''}</span>
          </button>
        ))}
      </div>
      <h4>Tuỳ chỉnh màu</h4>
      <div className="color-grid">
        {THEME_KEYS.map(([k, label]) => (
          <label key={k} className="color-row">
            <input type="color" value={colors[k]} onChange={(e) => update({ colors: { ...(t.colors ?? {}), [k]: e.target.value } })} />
            <span className="grow">{label}</span><code>{colors[k]}</code>
          </label>
        ))}
      </div>
      {t.colors && <div><button onClick={() => update({ colors: null })}>Bỏ màu đã chỉnh, về bộ "{PRESETS[t.preset]?.name}"</button></div>}
      <h4>Bo góc</h4>
      <div className="kv"><span>Độ bo: {t.radius}px {t.radius <= 2 ? '(vuông)' : t.radius >= 14 ? '(rất tròn)' : ''}</span><input type="range" min="0" max="18" value={t.radius} onChange={(e) => update({ radius: +e.target.value })} /></div>
      <p className="muted small">Lưu trên máy này, áp ngay cho mọi studio và mọi cửa sổ. Màu phụ (ô đang chọn, nền cảnh báo, bong bóng tin của bạn…) tự suy ra từ các màu trên.</p>
    </div>
  );
}
