# P0 Spike — chạy trên Mac (Terminal)

Yêu cầu: Node 20+, đã đăng nhập Claude Code bằng gói Claude (`claude` → /login).

```bash
cd ~/Desktop/AgentsStudio/Templete && claude   # chỉ lần đầu: chấp nhận "trust this folder" rồi /exit
cd ../spike
npm install
npm run scan      # quét Templete + plugin đã cài → scan-result.json
npm run session   # phiên agent thật (~1-2 phút, tốn rất ít usage) → spike-report.json
```

Script phiên agent chỉ cho phép công cụ đọc. Lệnh ghi file sẽ bị từ chối có chủ đích để kiểm tra hộp duyệt.

`node 05-studio-projects.mjs`: kiểm tra thật việc dùng chung agent cho nhiều project, bộ nhớ riêng và xoá dữ liệu (haiku, khoảng 4 lượt). Chạy lại mỗi khi nâng Agent SDK.
