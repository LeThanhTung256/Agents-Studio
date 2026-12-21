# AgentsStudio (P1)

App desktop (Electron) xem các agent Claude Code của một studio (folder có `.claude/agents`, skill, CLAUDE.md) như nhân viên: danh bạ, hồ sơ, chat 1-1 / nhóm, giao việc, tiến độ, hộp duyệt, trạng thái gói, chỉnh model/effort.

## Chạy (Terminal trên Mac)

```bash
cd ~/Desktop/AgentsStudio/app
npm install          # lần đầu
npm run dev          # mở app (UI tự cập nhật khi sửa code)
```

Mở thẳng một studio: `STUDIO_PROJECT=../Templete npm run dev`

Yêu cầu: Node 20+, đã đăng nhập Claude Code bằng gói Claude, folder studio đã được trust (`claude` trong folder đó một lần).

## Cấu trúc

- `electron/`: cửa sổ (launcher, mỗi studio một cửa sổ, tách cuộc trò chuyện ra cửa sổ riêng).
- `server/`: lõi chạy bằng Node riêng, nói chuyện với UI qua WebSocket.
  - `scanner`: quét agent/roster/skill, theo dõi thay đổi.
  - `health`: trust, plugin, MCP, tài khoản, model, % gói. Không gọi model.
  - `claude`: tìm Claude Code đã cài trên máy (app không kèm file chạy `claude`).
  - `runtime`: phiên Agent SDK, hộp duyệt, hook, đổi model/effort giữa phiên.
  - `orchestrator`: @tag, người chủ trì (`NEXT:`), giới hạn lượt, ngân sách, phiên nhẹ/đầy đủ.
  - `config`: thứ tự ưu tiên model/effort.
  - `usage`: hạn mức 5 giờ / 7 ngày.
  - `store`: JSON/JSONL trong `~/Library/Application Support/agents-studio/studio-data`.
- `renderer/`: React + Vite.

## Cài bản phát hành (cho người dùng)
1. Tải file ở trang **Releases** của repo:
   - Mac chip M: file `…-arm64.dmg`.
   - Mac chip Intel: file `.dmg` không có chữ arm64.
   - Windows: file `…Setup….exe`.
2. Cần có tài khoản Claude (gói Pro/Max hoặc API), đăng nhập Claude Code một lần trên máy: cài Claude Code (https://claude.com/claude-code), chạy `claude`, rồi dùng lệnh `/login`. App dùng Claude Code và đăng nhập này, cần Claude Code từ 2.1.326 (cập nhật bằng `claude update`).
3. App chưa được ký nên lần đầu mở sẽ bị hệ điều hành cảnh báo:
   - **Mac**: mở app một lần rồi đóng cảnh báo, vào **System Settings → Privacy & Security** và bấm **Open Anyway**. Nếu máy báo "app bị hỏng" (các bản ≤ 0.1.3), chạy `xattr -cr /Applications/AgentsStudio.app`.
   - **Windows**: SmartScreen → More info → Run anyway.

## Phát hành bản mới (cho người phát triển)
1. Tăng `version` trong `app/package.json`, ví dụ 0.1.1.
2. Commit rồi chạy `git tag v0.1.1 && git push && git push --tags`.
3. GitHub Actions (`.github/workflows/release.yml`) build bản Mac arm64, Mac Intel và Windows, rồi tạo một **bản nháp** trong Releases. Vào đó kiểm tra rồi bấm Publish.

Build thử trên máy: `npm run dist -- --mac --arm64`. Kết quả nằm trong `release/`.
