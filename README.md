# CleanMac

Ứng dụng macOS để xem tình trạng máy, phân tích ổ đĩa và dọn dẹp bằng engine [Mole CLI](https://github.com/tw93/Mole) mà không cần terminal.
CleanMac là dự án độc lập, không phải sản phẩm chính thức của Mole.

Yêu cầu: Apple Silicon, macOS 26 trở lên.

## Trạng thái

Đang phát triển. App hiện chỉ đọc dữ liệu; chưa có chức năng nào xóa file.

## Cài đặt (khi có bản phát hành đầu tiên)

```bash
brew install --cask virtuesky/tap/cleanmac
```

## Phát triển

```bash
git clone --recurse-submodules https://github.com/VirtueSky/MoleApp.git
npm install
npm run dev                          # chỉ giao diện, dữ liệu mẫu, chạy trên mọi hệ điều hành
node scripts/prepare-engine.mjs      # cần Go
npm run tauri dev                    # cần Mac và Rust
```

## Phát hành

App chỉ được build khi push tag phiên bản (`1.0.1` hoặc `v1.0.1`), và tag phải khớp `version` trong `src-tauri/tauri.conf.json`.
Push code hoặc mở PR chỉ chạy type-check và test. Khi chưa có secret của Apple, tag tạo bản thử nội bộ chưa notarize và không có cask.

1. Tạo environment `release` với các secret `APPLE_CERTIFICATE` (file .p12 dạng base64), `APPLE_CERTIFICATE_PASSWORD`,
   `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID`.
2. Push tag phiên bản. Workflow ký, notarize và tạo bản nháp kèm `cleanmac.rb`.
3. Thử DMG trên máy sạch, publish bản nháp, rồi chép `cleanmac.rb` vào `Casks/` của repo `VirtueSky/homebrew-tap`.

## Giấy phép

GPL-3.0. Mole thuộc bản quyền của các tác giả Mole, cũng theo GPL-3.0.
