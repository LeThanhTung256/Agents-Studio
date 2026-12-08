# AgentsStudio

App desktop quản lý các agent Claude Code của một project như một đội nhân sự: danh bạ chia theo phòng ban, chat riêng, chat nhóm, phòng họp có biên bản, giao việc, nhiều agent làm việc song song, hộp duyệt thao tác và bot quản lý.

## ⬇️ Tải về

**[Tải bản mới nhất →](https://github.com/LeThanhTung256/Agents-Studio/releases/latest)**

| Máy | File |
|---|---|
| Mac chip M (M1–M4) | `AgentsStudio-<phiên bản>-arm64.dmg` |
| Mac Intel | `AgentsStudio-<phiên bản>.dmg` |
| Windows | `AgentsStudio-Setup-<phiên bản>.exe` |

**Yêu cầu:** tài khoản Claude, và đã đăng nhập Claude Code trên máy (chạy `claude` rồi gõ `/login`).

App chưa được ký nên lần đầu mở sẽ bị cảnh báo:
- **Mac:** chuột phải vào app → Open. Nếu báo "app bị hỏng", chạy `xattr -cr /Applications/AgentsStudio.app`.
- **Windows:** SmartScreen → More info → Run anyway.

## Phát triển

Code nằm trong [`app/`](app/). Cách chạy, kiểm thử và phát hành bản mới xem [app/README.md](app/README.md).
