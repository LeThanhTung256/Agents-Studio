import { useState } from 'react';
import { call } from '../api.js';
import { ModelEffortPicker } from './Common.jsx';
import { loadTheme, PRESETS, saveTheme, THEME_KEYS, themeColors } from '../theme.js';

export default function Settings({ ctx, tab: initialTab = 'models', onClose }) {
  const { p, project, s } = ctx;
  const [tab, setTab] = useState(initialTab);
  const st = p.settings; const h = p.health ?? {};
  const set = (patch) => call('project.settings', { project, patch });
  const groups = [...new Set(p.agents.map((a) => a.group))];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="tabs">
          {[['models', 'Model & effort'], ['budget', 'Ngân sách & duyệt'], ['health', 'Sức khoẻ project'], ['roster', 'Nhóm agent'], ['appearance', 'Giao diện']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        {tab === 'appearance' && <Appearance />}
        {tab === 'models' && (
          <div className="form">
            <h4>Chế độ Thảo luận</h4>
            <div className="kv"><span>Model / effort mặc định</span><ModelEffortPicker models={p.models} value={st.modes.discuss} onChange={(v) => set({ modes: { discuss: v } })} inheritLabel="mặc định Claude Code" /></div>
            <label><input type="checkbox" checked={st.modes.discuss.applyToAllAgents !== false} onChange={(e) => set({ modes: { discuss: { applyToAllAgents: e.target.checked } } })} /> Áp dụng cả cho agent có model ghi sẵn trong file (vd producer = opus) để tiết kiệm</label>
            <div className="kv"><span>Loại phiên</span>
              <select value={String(st.modes.discuss.lite ?? 'ultra')} onChange={(e) => set({ modes: { discuss: { lite: e.target.value === 'ultra' ? 'ultra' : e.target.value === 'true' } } })}>
                <option value="false">Đầy đủ (~44k token khởi động)</option>
                <option value="true">Nhẹ: tắt connector/plugin/MCP (~16k)</option>
                <option value="ultra">Siêu nhẹ: chỉ prompt agent + tóm tắt CLAUDE.md (~6k)</option>
              </select>
            </div>
            {st.modes.discuss.lite === 'ultra' && <label><input type="checkbox" checked={!!st.modes.discuss.condensed} onChange={(e) => set({ modes: { discuss: { condensed: e.target.checked } } })} /> Dùng hồ sơ rút gọn thay cho prompt đầy đủ của agent (rẻ hơn nữa, agent kém sâu hơn; cần "Viết giới thiệu" trước)</label>}
            <p className="muted small">Mọi loại phiên Thảo luận chỉ có công cụ đọc (Read, Grep, Glob). Số token đo với producer (spike/03). Đổi loại phiên chỉ áp dụng cho phiên mới — bấm ↻ ở panel Tiến độ để làm mới phiên đang có.</p>
            <h4>Độ dài trả lời</h4>
            <div className="kv"><span>Mặc định cho mọi agent</span>
              <select value={st.reply?.length ?? 'short'} onChange={(e) => set({ reply: { length: e.target.value } })}>
                <option value="short">Ngắn (≤ 5 câu, tiết kiệm nhất)</option>
                <option value="normal">Vừa đủ</option>
              </select>
            </div>
            <p className="muted small">Chỉ dẫn được gửi kèm mỗi lượt nên áp dụng ngay cả phiên đang mở. Chọn "Chi tiết" ở ô nhập, bấm "Nói rõ hơn", hoặc viết "chi tiết / giải thích / nói rõ" để có câu trả lời đầy đủ cho một tin.</p>
            <h4>Chế độ Làm việc</h4>
            <div className="kv"><span>Model / effort mặc định</span><ModelEffortPicker models={p.models} value={st.modes.work} onChange={(v) => set({ modes: { work: v } })} inheritLabel="theo agent / Claude Code" /></div>
            <div className="kv"><span>Loại phiên</span>
              <select value={st.modes.work.session ?? 'noConnectors'} onChange={(e) => set({ modes: { work: { session: e.target.value } } })}>
                <option value="noConnectors">Tắt connector claude.ai: Gmail, Drive, Calendar… (~17k token khởi động)</option>
                <option value="full">Đầy đủ: mọi connector, plugin, skill (~18k)</option>
                <option value="project">Chỉ cấu hình project: bỏ plugin, skill, MCP cấp người dùng như unity-mcp (~15k)</option>
              </select>
            </div>
            <div className="kv"><span>Nhiều cuộc Làm việc cùng lúc</span>
              <select value={st.modes.work.concurrency ?? 'locks'} onChange={(e) => set({ modes: { work: { concurrency: e.target.value } } })}>
                <option value="locks">Song song, khoá theo file: agent không được ghi file người khác đang sửa</option>
                <option value="worktree">Bản sao riêng (git worktree) mỗi cuộc: gộp về project bằng nút trên đầu cuộc trò chuyện</option>
                <option value="serial">Lần lượt: cuộc sau chờ cuộc trước xong</option>
              </select>
            </div>
            <p className="muted small">Khoá theo file: agent nhận sửa một file khi bắt đầu ghi (Write/Edit) và giữ tới hết lượt; file đang khoá hiện ở tab File bên phải. File tạo bằng lệnh Bash không được khoá. Bản sao riêng cần project dùng git; cuộc đã có bản sao vẫn dùng nó tới khi bạn bấm "Bỏ bản sao".</p>
            <p className="muted small">Hook, rule, skill của project luôn được giữ. Số token đo với prototyper (spike/04); phần lớn chi phí Làm việc đến từ số lần agent đọc/ghi file trong lượt.</p>
            <p className="muted small">Ở chế độ Làm việc, model ghi trong file agent được ưu tiên hơn mặc định của project. Có thể ghi đè tiếp theo agent (hồ sơ agent), theo cuộc trò chuyện, và theo từng lượt gửi.</p>
            <p className="muted small">Danh sách model và mức effort lấy trực tiếp từ Claude Code{p.models?.length ? ` (${p.models.length} model)` : ' — chưa tải được, đang dùng danh sách dự phòng'}.</p>
          </div>
        )}
        {tab === 'budget' && (
          <div className="form">
            <label><input type="checkbox" checked={!!st.strictApproval} onChange={(e) => set({ strictApproval: e.target.checked })} /> <b>Duyệt nghiêm ngặt</b>: mọi Write/Edit/Bash đều vào Hộp duyệt, bỏ qua quy tắc cho phép sẵn của project ({h.projectAllowRules ?? 0} quy tắc)</label>
            <div className="kv"><span>Tạm dừng khi hạn mức 5 giờ đạt</span><input type="number" min="10" max="100" value={st.budget.pauseAtFiveHourPct} onChange={(e) => set({ budget: { pauseAtFiveHourPct: +e.target.value } })} />%</div>
            <div className="kv"><span>Cảnh báo khi nhóm có từ</span><input type="number" min="2" max="20" value={st.budget.warnGroupSize} onChange={(e) => set({ budget: { warnGroupSize: +e.target.value } })} /> agent</div>
            <div className="kv"><span>Số lượt agent tự nói tiếp tối đa mỗi vòng</span><input type="number" min="0" max="20" value={st.budget.maxAutoTurnsPerRound} onChange={(e) => set({ budget: { maxAutoTurnsPerRound: +e.target.value } })} /></div>
          </div>
        )}
        {tab === 'health' && (
          <div className="form">
            <div className="row-btns"><b>Kiểm tra lúc {h.checkedAt ? new Date(h.checkedAt).toLocaleTimeString('vi-VN') : '—'}</b><div className="spacer" /><button disabled={s.healthChecking} onClick={() => call('project.health', { project })}>{s.healthChecking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}</button></div>
            <p className="muted small">Kiểm tra không gọi model nên không tốn token.</p>
            {(h.issues ?? []).length === 0 && <div className="issue ok">Không có vấn đề.</div>}
            {(h.issues ?? []).map((i, k) => <div key={k} className={'issue ' + i.level}>{i.text}{i.fix && <div className="mono small">{i.fix}</div>}</div>)}
            <div className="kv"><span>Tài khoản</span><b>{h.account ? `${h.account.email ?? ''} · ${h.account.subscriptionType ?? 'không phải gói'}` : '—'}</b></div>
            <div className="kv"><span>Trust</span><b>{h.trusted == null ? '—' : h.trusted ? 'Đã trust' : 'Chưa trust'}</b></div>
            <div className="kv"><span>Agent Claude thấy</span><b>{h.agentsSeenByClaude ?? '—'}</b></div>
            <h4>Plugin</h4>
            {(h.plugins ?? []).map((x) => <div key={x.id} className="kv"><span>{x.id}</span><b>{x.enabled ? 'bật' : 'tắt'} · {x.version}</b></div>)}
            <h4>MCP / connector</h4>
            {(h.mcp ?? []).map((x) => <div key={x.name} className="kv"><span>{x.name}</span><b className={x.status === 'connected' ? 'green' : x.status === 'failed' ? 'red' : 'warn'}>{x.status}</b></div>)}
            <h4>Hook của project</h4>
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
        <div className="row-btns"><div className="spacer" /><button onClick={onClose}>Đóng</button></div>
      </div>
    </div>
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
            <span className="swatches" style={{ background: p.bg }}>{['bg2', 'fg', 'acc', 'ok', 'warn', 'err'].map((x) => <i key={x} style={{ background: p[x] }} />)}</span>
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
      <p className="muted small">Lưu trên máy này, áp ngay cho mọi project và mọi cửa sổ. Màu phụ (ô đang chọn, nền cảnh báo, bong bóng tin của bạn…) tự suy ra từ các màu trên.</p>
    </div>
  );
}
