# AgentsStudio — Kế hoạch dự án

> Mục tiêu: xem các agent của một project như **nhân viên**. App dùng để trao đổi, thảo luận và bàn giao công việc.
> Project mẫu để quét: `Templete/` (Claude Code Game Studios: 49 agent, 79 skill, 18 hook). App **không ghi** vào project mẫu, trừ khi người dùng chủ động (ví dụ xuất biên bản, sửa agent).

## 1. Các quyết định đã chốt

| Chủ đề | Quyết định |
|---|---|
| Cửa sổ | Mỗi project một cửa sổ chính. Panel nào (chat, agent, task) cũng tách ra thành cửa sổ riêng được |
| Xác thực | Chỉ dùng gói Claude, tức tài khoản Claude Code đã đăng nhập trên máy, qua Agent SDK |
| Giao việc giữa agent | Cho phép agent tự giao việc (subagent) theo `coordination-rules.md`. App hiển thị ai giao gì cho ai, người dùng dừng được bất cứ lúc nào |
| MVP | Quét, profile, chat 1-1 **và chat nhóm** |
| Công nghệ | **Giai đoạn đầu: web app chạy local** (server Node + Fastify/WebSocket, giao diện React + Vite), `@anthropic-ai/claude-agent-sdk`, SQLite (better-sqlite3), chokidar, gray-matter. **Bọc Electron sau** khi giao diện ổn định. Backend chỉ nói chuyện với UI qua HTTP/WebSocket (không dùng IPC riêng của Electron) để lúc bọc không phải sửa |

## 2. Nguyên tắc để không làm giảm sức mạnh của agent

1. Mỗi agent chạy như **phiên Claude Code đầy đủ**: `cwd` là project, `settingSources: ['user','project','local']`. Như vậy agent giữ CLAUDE.md, skill, hook, rule, memory.
2. Không chế agent, chỉ **quan sát**. Hành động, việc giao cho agent con, to-do của agent đều được hiển thị, không bị chặn (trừ khi cần duyệt).
3. Chat nhóm **không** để mọi agent trả lời mọi tin. Người nói được chọn qua `@tag` hoặc qua **người chủ trì**.
4. Có 2 chế độ:
   - **Thảo luận**: chỉ đọc (Read/Glob/Grep), rẻ, nhanh.
   - **Làm việc**: đủ công cụ, mọi thay đổi đi qua Hộp duyệt.
5. Dữ liệu riêng của app (avatar, ghi đè, lịch sử) lưu ở `~/Library/Application Support/AgentsStudio/`, **không** sửa file agent. Lý do: template có hook kiểm tra file agent.

## 3. Chức năng

### F1. Quét project, profile, nhiều cửa sổ
- **Quét** các nguồn:
  - `<project>/.claude/agents/*.md` và `~/.claude/agents/*.md`
  - `CLAUDE.md`, `.claude/skills/`, `.claude/docs/agent-roster.md`
- **Plugin đã cài** (ví dụ ponytail, graphify):
  - Đọc danh sách plugin đã cài và đang bật của Claude Code (`~/.claude/plugins/`, `enabledPlugins` trong settings).
  - Truyền đường dẫn của chúng vào tuỳ chọn `plugins` của SDK cho mỗi phiên agent.
  - Hiển thị plugin, skill (`/plugin:skill`) và MCP server của plugin trong panel project và trong profile agent. Bật/tắt được theo project hoặc theo agent.
- **Theo dõi folder** (chokidar) để tự cập nhật khi file đổi.
- **Profile** gồm:
  - Tên, mô tả, tầng/bộ phận (đọc từ roster nếu có), model, maxTurns, tools/disallowedTools, skills, memory, isolation.
  - Một đoạn **giới thiệu do Claude tóm tắt** từ phần thân, cache theo hash của file.
- **Avatar**: tải ảnh lên, hoặc tự sinh từ tên và màu bộ phận.
- **Danh bạ**: lọc, ẩn agent không liên quan (ví dụ nhóm Godot/UE trong project Unity), xem dạng **sơ đồ tổ chức** theo tầng.
- **Nhiều cửa sổ**: Recent Projects, mỗi project một cửa sổ, các panel tách rời được.

### F2. Trò chuyện và giao việc
- Tạo cuộc trò chuyện **1-1** hoặc **nhóm**, thêm hoặc bớt agent.
- **Chọn người nói**:
  - `@tag` để gọi đích danh.
  - Chế độ **Chủ trì**: một agent (mặc định producer) đọc tin nhắn rồi chọn ai trả lời tiếp, trả về JSON.
  - Giới hạn số lượt tự động mỗi vòng.
- **Ngữ cảnh**:
  - Mỗi cặp (cuộc trò chuyện, agent) có **một session riêng** (resume theo sessionId).
  - Mỗi lượt chỉ gửi **phần tin mới** kể từ lần nói trước của agent đó, có ghi rõ người nói. Cách này tiết kiệm token.
- **Giao việc** (MVP): tin nhắn có cờ "Giao việc" chạy ở chế độ Làm việc.
- **Task đầy đủ** làm ở P2.

### F3. Tiến độ
- Trạng thái: Rảnh / Đang nghĩ / Đang làm / Chờ duyệt / Bị chặn / Xong / Lỗi.
- **Dòng hoạt động** lấy từ stream của SDK: tool đang dùng, file đang đọc hoặc sửa, lệnh đang chạy.
- **Checklist to-do** của agent (TodoWrite) hiển thị thành thanh tiến độ.
- **Cây giao việc**: dùng hook SubagentStart/Stop và `parent_tool_use_id` để biết ai giao cho ai.
- **Hộp duyệt chung** (qua `canUseTool`): Cho phép / Từ chối / Luôn cho phép, có hiện diff.
- Nút **Dừng** cho từng agent và cho cả cuộc trò chuyện.

### F4. Trạng thái gói
- **Theo phiên**: token vào/ra/cache, % context window, chi phí ước tính (từ result message của SDK).
- **Theo gói**: % đã dùng của cửa sổ **5 giờ** và **7 ngày**, cùng thời điểm reset. Chỉ hiện được %, Anthropic không công bố số token tuyệt đối.
- Nguồn dữ liệu cần kiểm chứng ở P0, theo thứ tự ưu tiên:
  1. Sự kiện rate limit trong stream của SDK.
  2. Dữ liệu `rate_limits` mà Claude Code cung cấp.
  3. Endpoint usage không chính thức. Có thể hỏng bất kỳ lúc nào, chỉ dùng làm phương án dự phòng.
- Cảnh báo khi vượt 80% và 95%.

### F5. Model và effort (bắt buộc điều chỉnh được ở mọi cấp)
- **Danh sách động**: model và các mức effort mỗi model hỗ trợ đều lấy từ `supportedModels()` của SDK, không ghi cứng. Model không hỗ trợ effort thì ẩn ô effort.
- **5 cấp cấu hình.** Cấp sau ghi đè cấp trước, và giao diện luôn hiện giá trị đang có hiệu lực cùng nguồn của nó:
  1. **Project**: model/effort mặc định, đặt riêng cho từng chế độ. Gợi ý: Thảo luận = Sonnet + low, Làm việc = mặc định của agent + medium.
  2. **Agent**: lấy từ `model:` trong file (`inherit` thì theo cấp Project). Ghi đè được trong profile.
  3. **Cuộc trò chuyện**: ghi đè cho mọi agent trong cuộc, hoặc riêng từng agent trong cuộc.
  4. **Từng lượt**: bộ chọn nhanh ngay cạnh ô nhập tin, chỉ áp dụng cho tin đang gửi.
  5. **Task** (P2): mỗi task có model/effort riêng.
- **Đổi giữa phiên**: model qua `setModel()`, effort qua `applyFlagSettings({ effortLevel })`. Không cần mở phiên mới.
- **Minh bạch**: mỗi tin nhắn của agent có nhãn nhỏ ghi model và effort đã dùng (lấy từ `modelUsage`). Thanh trạng thái hiện model/effort đang có hiệu lực của agent đang chọn.
- **Cảnh báo chi phí**: đổi model giữa phiên làm mất prompt cache, nên hiện ước tính token phải nạp lại trước khi đổi. Chọn Opus/max trong nhóm đông thì hiện cảnh báo.
- **Lưu vào file agent**: tuỳ chọn, chỉ ghi khi người dùng xác nhận.

## 4. Mô hình dữ liệu (SQLite)

`Project(id, path, name, discussModel, discussEffort, workModel, workEffort, strictApproval, budget JSON)` ·
`Agent(projectId, name, filePath, hash, parsed JSON, profileSummary, avatar, hidden, overrides)` ·
`Conversation(id, projectId, title, type[direct|group], mode[discuss|work], hostAgent)` ·
`Participant(conversationId, agentName)` ·
`Message(id, conversationId, author[user|agent], agentName, content, toolEvents JSON, createdAt)` ·
`AgentSession(conversationId, agentName, sdkSessionId, model, effort, lastMessageIdSeen, usage JSON)` ·
`Approval(id, sessionRef, tool, input, status, decidedAt)` ·
`UsageSnapshot(ts, fiveHourPct, fiveHourReset, sevenDayPct, sevenDayReset)` ·
(P2) `Task(id, projectId, title, description, acceptance, owner, status, conversationId, files, result)`

## 5. Kiến trúc

```
Server local (Node) — sau này chạy trong Electron main
 ├─ ProjectManager    → mở/đóng project, mỗi project 1 cửa sổ chính
 ├─ Scanner+Watcher   → phân tích agent/skill/roster, phát sự kiện thay đổi
 ├─ AgentRuntime      → bọc query() của SDK: session, model/effort, canUseTool, hooks
 ├─ Orchestrator      → @tag / chủ trì, hàng đợi lượt nói, giới hạn vòng
 ├─ UsageMonitor      → token theo phiên, % gói 5 giờ / 7 ngày
 └─ Store (SQLite)
        ⇅ HTTP + WebSocket (typed)
Giao diện (React, trình duyệt)     → Danh bạ · Profile · Chat · Hoạt động · Hộp duyệt · Thanh usage
```

Cấu trúc thư mục: `AgentsStudio/app/` (code), `AgentsStudio/Templete/` (project mẫu), `AgentsStudio/PLAN.md`.

## 6. Lộ trình

| Giai đoạn | Nội dung | Kết quả |
|---|---|---|
| **P0. Spike** | Kiểm chứng SDK: đăng nhập bằng gói, nạp plugin đã cài (tự nạp qua settingSources hay phải truyền đường dẫn), model/effort, canUseTool, hook subagent, resume session, nguồn rate limit | Ghi chú kỹ thuật, quyết định nguồn dữ liệu F4 |
| **P1. MVP** (khung đã dựng 01/12, chờ chạy thử trên Mac) | Khung web app (server + UI), mỗi project 1 tab/cửa sổ trình duyệt, panel tách bằng cửa sổ phụ · Scanner/Watcher · **Kiểm tra sức khoẻ project** · Danh bạ, profile, avatar, lọc, sơ đồ tổ chức · Chat 1-1 và nhóm (@tag, chủ trì) · Thảo luận (phiên nhẹ) / Làm việc (phiên đầy đủ) · **Model/effort 4 cấp và bộ chọn nhanh** · Dòng hoạt động · Hộp duyệt và **chế độ duyệt nghiêm ngặt** · Thanh usage và **ngân sách tự động** · **Nhật ký sự kiện** | Dùng được với Templete |
| **P2. Công việc** | Bảng task (Kanban), bàn giao · Cây giao việc · Diff theo task · Git worktree mỗi agent · Ngân sách mỗi task · Xuất biên bản ra markdown · Thông báo macOS | Quy trình giao và nhận việc đầy đủ |

## 7. Rủi ro

- **Chính sách gói**: usage qua Agent SDK hiện vẫn trừ vào hạn mức gói. Đợt thay đổi tính phí riêng từ 15/6/2026 đang tạm hoãn và có thể quay lại. App cần hiện rõ nguồn bị trừ.
- **Token bùng nổ** khi chat nhóm nhiều agent. Giảm bằng: gửi phần tin mới, chủ trì, giới hạn vòng, chế độ Thảo luận chạy model rẻ.
- **Ghi đè file** khi nhiều agent cùng làm. P1: chỉ một agent ở chế độ Làm việc tại một thời điểm. P2: dùng worktree.
- **Endpoint usage không chính thức** có thể hỏng. Luôn có phương án dự phòng: chỉ hiện token theo phiên.
- **Hook của template** (validate-*.sh) có thể chặn thao tác. Hiển thị lý do bị chặn lên giao diện thay vì nuốt lỗi.

## 8. Kết quả P0 (01/12/2026) — ĐÃ XONG

Chạy trên Mac: Claude Code 2.1.333, Agent SDK 0.3.333, gói Claude Pro.

| Hạng mục | Kết quả | Ảnh hưởng thiết kế |
|---|---|---|
| Đăng nhập bằng gói | ✅ `accountInfo()` trả về Claude Pro | Không cần API key |
| Quét agent | ✅ 49/49, chia nhóm đúng theo roster | Dùng scanner trong spike |
| Plugin | ✅ Tự nạp qua `settingSources` (ponytail, figma, design…), skill dạng `ponytail:*` | **Không cần** truyền đường dẫn. App chỉ hiển thị và bật/tắt |
| Connector claude.ai và MCP | ✅ Agent thừa hưởng (Drive, ClickUp, Gmail…), kèm trạng thái connected/needs-auth/failed | Hiện trạng thái. Cho tắt theo agent để giảm context |
| Giao việc cho subagent | ✅ `SubagentStart/Stop` bắt được producer. Producer chạy opus theo `model:` trong file | Cây giao việc làm được |
| Hộp duyệt | ✅ Write bị chặn qua `canUseTool`, file không được tạo | ⚠️ Lệnh khớp `permissions.allow` của project (vd Bash) chạy luôn, **không** qua canUseTool → dòng hoạt động phải ghi "tự cho phép theo quy tắc" |
| Model / effort | ✅ `setModel()` giữa phiên. `supportedModels()` trả về danh sách và các mức effort | Dropdown lấy động từ SDK |
| % gói | ✅ Có 2 nguồn: `rate_limit_event` trong stream (5 giờ, 7 ngày, thời điểm reset) và hàm usage thử nghiệm (`limits[]`) | Nguồn chính là event. Gọi hàm thử nghiệm để làm mới, có try/catch |
| Context, chi phí | ✅ `getContextUsage()` và `modelUsage` theo model | Thanh token theo phiên |
| To-do của agent | ⚠️ Bản Claude Code này **không còn TodoWrite/Glob** | Tiến độ lấy từ các message task của SDK và tool event. Kiểm tra lại đầu P1 |
| Chi phí khởi động phiên | ⚠️ ~44k token/phiên (CLAUDE.md + 49 agent + 141 skill + MCP). Test ngắn ≈ $0.31 giá niêm yết | Bắt buộc tái dùng phiên (resume, cache 1 giờ). Chat nhóm N agent = N phiên → cảnh báo trước khi thêm nhiều agent, gói Pro hết nhanh |

## 9. Cải tiến sau P0 (đưa vào P1)

1. **Giảm token** (rủi ro lớn nhất với gói Pro)
   - **Phiên nhẹ cho Thảo luận**: tắt connector, plugin và MCP không cần, chỉ giữ CLAUDE.md và prompt của agent. Mục tiêu từ ~44k xuống 10–15k token/phiên. Đo ngay đầu P1.
   - **Mặc định rẻ**: Thảo luận dùng Sonnet/Haiku với effort low. Opus chỉ bật khi người dùng chọn (xem F5).
   - **Ngân sách tự động**: ước tính chi phí trước khi gửi vào nhóm ≥ 3 agent. Hạn mức 5 giờ > 80% thì tạm dừng các lượt agent tự nói tiếp và hỏi người dùng. Đặt được ngân sách theo cuộc trò chuyện.
   - **Báo phiên "nguội"**: phiên không hoạt động quá 1 giờ thì cache hết hạn. Hiện dấu và số token ước tính phải nạp lại.
2. **Chế độ duyệt nghiêm ngặt** (theo project): mọi thao tác ghi file và chạy lệnh đều vào Hộp duyệt, bỏ qua `permissions.allow` của project. Khi tắt, dòng hoạt động vẫn ghi rõ "tự cho phép theo quy tắc".
3. **Kiểm tra sức khoẻ khi mở project**: trust, plugin đang bật, MCP/connector (connected / needs-auth / failed / pending), hook bị lỗi. Kèm hướng dẫn sửa nhanh.
4. **Tiến độ khi không có TodoWrite**: thêm một chỉ dẫn ngắn vào system prompt (`append`) để agent báo bước theo định dạng cố định (ví dụ `[STEP 2/5] …`). App đọc dòng này, kết hợp với sự kiện task của SDK, để vẽ thanh tiến độ.
5. **Nhật ký sự kiện**: lưu mọi message, tool event, duyệt, usage của từng phiên vào SQLite. Dùng để xem lại, gỡ lỗi, thống kê token theo agent/cuộc trò chuyện/project.
6. **Giới hạn agent nạp vào phiên** (cần kiểm tra): ẩn trên giao diện không giảm context. Kiểm tra SDK có cho giới hạn danh sách agent hoặc skill theo phiên không. Nếu có, mỗi phiên chỉ nạp nhóm agent đang dùng (ví dụ bỏ Godot/UE trong project Unity).

## 10. Ghi chú triển khai P1

- **Lưu trữ**: tạm dùng JSON/JSONL thay cho SQLite, để tránh native module khi `npm install` trên Mac. Store có interface riêng nên đổi sang SQLite sau không ảnh hưởng phần khác.
- **Server lõi**: chạy process Node riêng (Electron dùng `ELECTRON_RUN_AS_NODE`), UI nói chuyện qua WebSocket có token.
- **Chạy agent**: dùng tuỳ chọn `agent: <tên>` của SDK để phiên chính chạy đúng prompt, công cụ và model của agent.
- **Phiên nhẹ (Thảo luận)**: `settingSources: ['project','local']`, `tools: [Read, Grep, Glob]`, `strictMcpConfig`, `skills: []`. Cần đo token thực tế trên Mac.
- **Chi phí theo lượt**: `total_cost_usd` của SDK là số cộng dồn, app tự tính phần chênh lệch cho mỗi lượt.
- **Cần kiểm chứng trên Mac**: stream chữ, `applyFlagSettings({effortLevel})`, duyệt nghiêm ngặt (PreToolUse → ask), token của phiên nhẹ.

## 11. Nâng cấp hiệu quả token — GĐ 1-2 (02/12/2026)

- **Gọi đúng người**: nhắc `@tên` trong câu trả lời không còn tự gọi agent đó. Chỉ dòng `HANDOFF: @tên — việc` mới là chuyển việc. Ở Hỏi đáp (`autoHandoff=false`, mặc định), chuyển việc chỉ hiện thành chip "Hỏi @x" để người dùng bấm. Họp/Task (GĐ 3) mới tự gọi, trong ngân sách lượt. Test: `npm test`.
- **Trả lời ngắn**: quy tắc độ dài (≤ 5 câu) gửi kèm **mỗi lượt**. "Chi tiết" khi bật công tắc, bấm "Nói rõ hơn", hoặc viết "chi tiết/giải thích/nói rõ". `[STEP i/n]` chỉ dùng ở chế độ Làm việc.
- **Dữ liệu thật trước nâng cấp** (cuộc "Định hướng dev game indie", 3 agent opus/medium): tag 1 agent nhưng có thêm 4 agent tự nối lượt. 11 câu trả lời, trung bình ~3.200 ký tự, ≈ $2.7.
- **Đo token khởi động phiên Thảo luận** (`spike/03-lite-session.mjs`, producer, sonnet/low, 1 lượt):

| Cấu hình | Token prompt | $ |
|---|---|---|
| Nhẹ (cũ: `settingSources: project,local`) | 16.4k | 0.067 |
| **Siêu nhẹ** (`settingSources: []` + agent truyền qua `agents` + tóm tắt CLAUDE.md ở `append`) | 6.1k (−63%) | 0.026 |
| Siêu nhẹ + hồ sơ rút gọn | 3.9k (−76%) | 0.007 |

  `systemPrompt.append` vẫn có tác dụng khi đặt `agent`. Cài đặt có thêm loại phiên "Siêu nhẹ" và tuỳ chọn "Hồ sơ rút gọn". System prompt được SDK ghi lại ở lượt đầu, nên đổi cấu hình cần bấm ↻ để làm mới phiên.

## 12. Vận hành như công ty — GĐ 3 (02/12/2026)

- **Gọi người bằng tag đầu tin**: chỉ những `@tên` mở đầu tin là gọi. `@tên` ở giữa câu ("theo phạm vi @b vừa chốt") chỉ là nhắc tên. Tin không mở đầu bằng tag thì vẫn gọi mọi người được tag. Lỗi này lộ ra khi test jigsaw: game-designer trả lời nhầm, tốn thêm $0.23.
- **Họp** (`conv.kind = 'meeting'`, luôn Thảo luận, lần lượt, `autoHandoff`):
  - Chủ trì gọi tối đa 3 người bằng `HANDOFF`, mỗi người nói 1 lượt.
  - Khi không còn ai được gọi, app nhắc chủ trì chốt **BIÊN BẢN** gồm QUYẾT ĐỊNH / VIỆC (`@tên — việc (xong khi: …)`) / CÂU HỎI MỞ. Lượt chốt không tính vào `maxAutoTurnsPerRound`.
  - Biên bản lưu ở `conv.minutes` và được ghim đầu cuộc trò chuyện. Agent vào sau nhận biên bản thay cho các tin trước nó.
- **Việc (task)**: `state.tasks`. Mỗi task chạy trong một cuộc trò chuyện Làm việc riêng với người nhận việc. Brief gồm VIỆC / YÊU CẦU / XONG KHI / BỐI CẢNH (tối đa 2.000 ký tự).
  - Trạng thái đọc từ dòng `TRẠNG THÁI: xong|bị chặn`: Xong, Cần bạn xem, Đang làm, Chưa chạy.
  - Báo xong kèm `HANDOFF` thì app tạo task con, gửi kèm kết quả và tự chạy, tối đa 3 bước.
  - Giao việc được từ tab Việc, từ nút Giao trên biên bản, hoặc từ nút "Giao việc" cạnh chip HANDOFF. RPC: `task.create/update/run`, sự kiện `task.updated/deleted`.
- **Lưu an toàn**: server ghi hết thay đổi đang chờ trước khi tắt (`Store.flush`). Trước đây có thể mất thay đổi trong 150 ms cuối.
- **Test thật trên Templete** (sonnet/low, phiên siêu nhẹ):
  - Họp 3 người: chủ trì gọi 2 người, nhận ý kiến rồi chốt. Biên bản có 4 quyết định, 7 việc, 3 câu hỏi mở. 5 lượt tổng $0.12.
  - Task README cho prototyper: báo "bị chặn" thì trạng thái thành Cần bạn xem; nhắn thêm một lần thì thành Xong. Tổng $0.18.

## 13. Giao diện — GĐ 4 phần 1 (02/12/2026)

- **Markdown** cho tin agent (react-markdown + remark-gfm): bảng, danh sách, code, link mở bằng trình duyệt ngoài. `@tên` vẫn tô màu và không đụng vào code.
- **Thu gọn tin dài** (> 12 dòng hoặc > 1.400 ký tự), có nút "Xem thêm". Tin mới nhất luôn mở sẵn.
- **Hàng thao tác** hiện khi rê chuột lên tin: Nói rõ hơn / Giao việc (giao cho chính agent đó, kèm câu trả lời làm bối cảnh) / Sao chép.
- **Đầu chat gọn còn 2 hàng**:
  - Hàng 1: tiêu đề · chi phí · Dừng · ⚙.
  - Hàng 2: thành viên · Thảo luận/Làm việc · Hỏi đáp/Họp.
  - Menu ⚙ chứa: chủ trì, song song/lần lượt, Model/Effort theo agent, tách cửa sổ, xoá.
- **Chống ghi đè**: mỗi lúc chỉ chạy 1 task. Task sau ở trạng thái "Chờ lượt". Nếu bị chặn (hạn mức, cuộc trò chuyện đang bận) thì task về "Chưa chạy". Chạy song song an toàn cần git worktree (P2).
- **Panel phải chia tab** Duyệt / Tiến độ / Việc, gập thành cột hẹp. Trạng thái tab và gập nhớ theo máy (localStorage).
  - Có yêu cầu duyệt mới thì panel tự mở tab Duyệt. Topbar có nút "Chờ duyệt N".
  - Tab Việc: nếu đang ở cuộc trò chuyện của một task thì hiện chi tiết task (yêu cầu, bối cảnh, việc trước/sau, Chạy lại, Xong). Nơi khác thì hiện các việc đang chạy, chờ lượt hoặc cần bạn xem.
- **Tab Nhân sự**: chấm xanh khi agent đang làm, chấm vàng khi chờ duyệt, kèm số việc chưa xong.
- **Xuống dòng đơn trong tin agent giữ nguyên** (plugin remark nhỏ, không thêm thư viện). Tin rộng tối đa 760px.
- **Bỏ qua**: thang khoảng cách và bộ icon thống nhất (chỉ là thẩm mỹ, chưa có vấn đề cụ thể).

## 14. Agent chạy tốt hơn (02/12/2026)

- **Lời từ chối rõ hơn**: thay "Người dùng từ chối" bằng "Chỉ thao tác này bị từ chối, đừng thử lại đúng thao tác này, vẫn đọc file được bằng Read/Glob/Grep". Trước đây agent hiểu nhầm là bị cấm đọc và mất thêm 1 lượt.
- **Siêu nhẹ là mặc định cho Thảo luận** (project mới). Project đã mở trước đó giữ lựa chọn đã lưu.
- **Loại phiên Làm việc** (`modes.work.session`), đo bằng `spike/04-work-session.mjs` (prototyper, sonnet/low, 1 lượt):

| Loại | Token khởi động | Ghi chú |
|---|---|---|
| Đầy đủ (`full`) | 18.0k | 17 MCP: 8 connector claude.ai (Gmail, Drive, Calendar…), 8 MCP của plugin figma/design (2 lỗi, 6 chưa đăng nhập), unity-mcp |
| **Tắt connector claude.ai** (`noConnectors`, mặc định) | 16.8k (−7%) | Giữ skill, plugin, unity-mcp cấp người dùng. Agent không đọc được email/tài liệu của người dùng |
| Chỉ project (`project`) | 15.5k (−14%) | Mất skill, plugin, MCP cấp người dùng (unity-mcp) |

  Phần lớn chi phí Làm việc (40k–150k token/lượt) đến từ vòng công cụ: mỗi lần đọc/ghi là một lần gọi lại với toàn bộ ngữ cảnh (chủ yếu tính giá cache read). Phiên khởi động không phải nguyên nhân chính.
- **Hàng chờ Làm việc chung**: cả task lẫn chat tay ở chế độ Làm việc chạy lần lượt trong project, cái sau hiện "Đang chờ lượt". Thảo luận không phải chờ.
- **Test** (12, `npm test`): hàng chờ đi qua `send()` thật với phiên giả; chuỗi HANDOFF giữa các task (3 bước tự chạy, bước 4 chỉ tạo); task bị chặn thì về "Chưa chạy".

## 15. Giao diện — bộ màu và polish (02/12/2026)

- **Bộ màu** (`renderer/src/theme.js`): 6 bộ có sẵn (Đêm xanh, Than chì, Rừng, Hoàng hôn, Sáng, Giấy), chỉnh được từng màu trong 10 màu gốc, chỉnh độ bo góc 0–18px. Mục chỉnh nằm ở Cài đặt › Giao diện. Lựa chọn lưu trên máy (localStorage) và áp cho mọi cửa sổ.
  - Các màu phụ (ô đang chọn, nút bật, nền cảnh báo/lỗi, bong bóng tin của bạn, viền focus) suy ra từ màu gốc bằng `color-mix` trong `styles.css`, nên mọi bộ màu kể cả màu tự chỉnh đều đồng bộ.
- **Polish theo tự đánh giá qua ảnh chụp**:
  - Đầu chat luôn 2 hàng: chế độ và Hỏi đáp/Họp lên hàng tiêu đề.
  - Ô nhập dạng thẻ, thanh dưới không gãy chữ.
  - Biên bản gập sẵn, kèm nhắc "N việc chưa giao".
  - Màn hình chào có 3 lối vào: Hỏi nhanh / Mở cuộc họp / Giao việc.
  - Nhãn sức khoẻ tách "2 lỗi · 15 cảnh báo" thay cho "17 vấn đề" màu đỏ.
  - Launcher dạng thẻ ở giữa.
  - Tin agent hiện vai trò cạnh tên.
  - Ngoài ra: viền focus, thanh cuộn mảnh, hàng bo tròn, bong bóng có góc nhọn phía người nói.

## 16. Trò chuyện chia Home / DM / AI, nhóm trong Home (02/12/2026)

- Tab Trò chuyện có 3 tab con:
  - **🏠 Home**: cuộc trò chuyện nhóm và cuộc họp.
  - **💬 DM**: 1-1 với một agent.
  - **✳ AI**: chat thuần với Claude.
  - Cuộc trò chuyện của task vẫn nằm ở tab Việc. Mở một cuộc trò chuyện từ nơi khác thì app tự nhảy đúng tab con.
- **Nhóm trong Home** (`state.convGroups`, `conv.groupId`):
  - Tạo nhóm, đổi tên, chọn biểu tượng (24 emoji có sẵn hoặc dán emoji bất kỳ, cắt theo grapheme), gập/mở, xoá. Xoá nhóm thì cuộc trò chuyện về "Chưa xếp nhóm", không bị xoá.
  - Xếp nhóm bằng kéo-thả, bằng menu ⚙ của cuộc trò chuyện, hoặc chọn nhóm khi tạo mới. Nút ＋ trên đầu nhóm tạo cuộc trò chuyện ngay trong nhóm.
  - RPC `group.create/update/delete`, sự kiện `groups.updated`. Test: tạo, đổi, xếp, xoá; groupId lạ bị từ chối.

## 17. Cuộn chat, bộ nhớ giữa các cuộc trò chuyện, tab File (02/12/2026)

- **Cuộn:** chỉ tự cuộn khi đang ở cuối (hoặc vừa gửi tin). Nút ↓ tròn hiện khi bạn cuộn lên.
- **Bộ nhớ `#[tên cuộc trò chuyện]`:**
  - Gõ `#` để mở gợi ý. Cuộc có agent đang được @ trong tin xếp lên đầu.
  - Khi gửi, server lấy bộ nhớ của cuộc đó: Haiku tóm ≤350 từ theo MỤC TIÊU / ĐÃ CHỐT / SẢN PHẨM / THEO NGƯỜI / CÒN MỞ, cache tới tin cuối trong `state.memories`.
  - Bộ nhớ được chèn thành tin hệ thống `kind: 'memory'` trước khi agent trả lời. Mọi agent trong cuộc đều thấy, bạn mở ra xem được.
  - Lúc chọn từ gợi ý, app tóm sẵn (RPC `memory.get`).
  - Trùng tên: chọn từ gợi ý thì dùng đúng id. Gõ tay thì ưu tiên cuộc có agent được gọi, rồi cuộc mới nhất.
  - Không tìm thấy thì báo trong chat.
  - Đo thật: tóm 11 tin, game-designer trả lời đúng 3 điều đã chốt, $0.045.
- **Tab File (panel phải):**
  - Sau mỗi lượt Làm việc, app quét project tìm file có mtime ≥ đầu lượt (bỏ thư mục ẩn, node_modules, Library, build…). Cách này bắt được cả file tạo qua Bash, vd PDF.
  - File cũ lấy từ nhật ký Write/Edit.
  - Lưu ở `state.files`. Có lọc Cuộc này / Tất cả.
  - Trình xem: markdown (Xem/Mã), văn bản/code, ảnh, PDF (Chromium, `plugins: true`). Có nút "Mở bằng app khác" và "Hiện trong Finder". File chạy được chỉ hiện trong Finder.
  - RPC `file.read` chỉ đọc file trong project (kể cả qua symlink), có test.
- **Kho file (`state.fileRefs`, chỉ lưu đường dẫn):**
  - Lưu/bỏ bằng nút ☆/★ trên mỗi file ở tab File và trong trình xem.
  - Mục "★ Đã lưu" có nút "＋ Thêm file từ project…", mở hộp thoại chọn nhiều file của Electron.
  - Trong ô chat gõ `@f:` (hoặc `@` rồi chọn "@f: chèn file") để chèn `@f:[đường/dẫn]`. Ngoặc vuông để dấu phẩy, dấu chấm hay dấu cách không lẫn vào đường dẫn.
  - Trong prompt, `@f:[…]` được đổi thành đường dẫn đầy đủ để agent tự Read. Tin của bạn hiện chip 📎, bấm vào để xem file.
  - RPC `fileref.add/remove` kiểm file có trong project.
  - Đo thật: Claude (Haiku) đọc GDD qua `@f:` và tóm đúng, $0.018.

## 18. Làm việc song song (đã làm)
- Cài đặt `modes.work.concurrency`: `locks` (mặc định), `worktree`, `serial`.
- **locks**: agent nhận khoá file ở PreToolUse (Write/Edit/MultiEdit/NotebookEdit) và giữ tới hết lượt (`orch._claim/_release`). Agent khác ghi vào file đó bị deny kèm lý do. Prompt Làm việc có dòng `[điều phối]` liệt kê file đang khoá. Tab File hiện mục "Đang sửa". Không khoá được file tạo bằng Bash.
- **worktree** (`server/worktree.mjs`): bản sao `git worktree --detach` đặt trong data dir của studio. Bản sao chép kèm thay đổi chưa commit, file untracked và settings.local.json. Gộp từng file bằng `git merge-file` (3 bên), không đụng index hay commit của project. Header cuộc có nút Gộp / Bỏ. Phiên Làm việc của cuộc được làm mới khi cwd đổi.
- Điều agent cần biết hiện được nhắc trong prompt; xem test trong `orchestrator.test.mjs` và `worktree.test.mjs`.

## 19. Phòng ban và bot quản lý (08/12/2026)
- **Phòng ban**:
  - Agent thuộc phòng theo `state.agents[id].dept`. Nếu chưa đặt thì lấy nhóm trong roster.
  - `state.depts[tên] = { icon, createdAt, convId }` lưu phòng tự tạo và cuộc nhắn tin của từng phòng.
  - Code nằm ở `orch.createDept/assignDept/updateDept/deleteDept/deptChat`, gọi qua RPC `dept.*`, phát sự kiện `depts.updated`.
  - Tab Nhân sự: mỗi phòng có dòng "💬 Nhắn tin cả phòng". Cuộc này luôn khớp thành viên hiện tại của phòng. Tin không tag ai sẽ đến trưởng phòng; `@all` gửi cho cả phòng.
  - Chuyển phòng bằng cách kéo agent sang phòng khác, hoặc chọn ở hồ sơ agent.
- **Bot quản lý** (`server/manager.mjs`, id `manager-bot`):
  - Là một phiên Claude với system prompt riêng, `tools: []`, `settingSources: []`, và một MCP server in-process tên `studio`.
  - Công cụ: team_overview, create_agent, create/assign/update/delete_department, create_conversation_group, create/update_conversation (phòng họp là `kind: meeting`).
  - Bot không đọc/sửa file và không tự nhắn agent.
  - Đo thử 1 lượt (tạo phòng họp, nhóm và phòng ban): sonnet, ≈ $0.03.
  - `create_agent` tạo file `.claude/agents/<id>.md` mới; không ghi đè agent đã có. Id được kiểm tra, công cụ chỉ chọn từ danh sách cho phép, mặc định chỉ đọc. Sau khi tạo, gọi `orch.rescan()` để các bước sau dùng được id mới ngay. Đo thử 1 lượt: ≈ $0.035.

## 20. Studio và nhiều project (21/12/2026)
- **Studio** = folder chứa `.claude` (agent, skill, CLAUDE.md). **Project** = folder code nằm ở bất kỳ đâu, được link vào studio. Studio cũ tự có một project chính là chính folder đó, dữ liệu giữ nguyên.
- Khoá lưu trữ: project chính = đường dẫn studio; project được link = `<studio>::<id>` (`server/projects.mjs`). Id sinh mới mỗi lần link nên link lại sau khi xoá là bắt đầu trống.
- Dùng chung cả studio: agent, hồ sơ, phòng ban, cài đặt. Riêng từng project: chat, việc, file, phiên, bộ nhớ, cuộc nhắn tin của phòng.
- Phiên của project được link: `cwd` = project, `projectConfigRoot` = studio, CLAUDE.md của studio đưa vào system prompt, `autoMemoryDirectory` = `<studio>/.claude/project-memory/<project>/<agent>/`.
- **Dùng thêm .claude của project** (nút ⚙︎ trên tab, mặc định tắt vì hook của project chạy lệnh trên máy): cộng agent, skill, command, hook, quy tắc quyền của project vào đội của studio; trùng tên thì studio thắng. Agent truyền qua `agents`, skill qua `additionalDirectories`, hook qua `settings` (kèm `cd` và `CLAUDE_PROJECT_DIR` về project). `allow` chỉ áp dụng khi project đã được trust. Không nạp `.mcp.json` và `env` của project.
- `projectConfigRoot` vốn dành cho git worktree: **đã khoá phiên bản SDK**, nâng bản thì chạy `node spike/05-studio-projects.mjs`.
- Xoá project: mất chat, việc, nhật ký, bản sao riêng, bộ nhớ, bản ghi phiên Claude Code; folder code chỉ vào Thùng rác khi chọn (hỏi lại). Xoá studio: như vậy cho mọi project, folder studio và code giữ nguyên.
