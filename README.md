# CleanMac

Ứng dụng macOS để xem tình trạng máy, phân tích ổ đĩa và dọn dẹp bằng engine [Mole CLI](https://github.com/tw93/Mole) mà không cần terminal.
CleanMac là dự án độc lập, không phải sản phẩm chính thức của Mole.

Yêu cầu: Apple Silicon, macOS 26 trở lên.

## Chức năng

- **Tổng quan:** CPU, bộ nhớ, ổ đĩa, mạng theo thời gian thực.
- **Dọn thông minh:** quét, xem, chọn từng mục rồi mới xóa.
- **Phân tích ổ đĩa:** mở từng thư mục, chuyển mục không cần vào Thùng rác.
- **Ứng dụng:** gỡ ứng dụng cùng các file còn sót bạn chọn.
- **Nhà phát triển:** dọn file build của dự án cũ và bộ cài đã tải.
- **Tối ưu:** chạy từng tác vụ bảo trì.
- **Lịch sử:** dùng chung nhật ký với Mole CLI.

Chưa hỗ trợ: mục cần quyền admin, `brew cleanup`, gỡ ứng dụng cài bằng Homebrew, và xóa mã Intel (`mo slim`).

### Cách app giữ an toàn khi xóa

App không sửa Mole mà chạy qua `src-tauri/resources/bridge.sh`. Với việc dọn dẹp, engine luôn ở chế độ xem trước, kể cả lúc xóa.
Một mục chỉ bị xóa thật khi engine tìm lại đúng đường dẫn đó, mọi kiểm tra an toàn của Mole đều qua, và cả đường dẫn lẫn inode khớp với mục bạn đã chọn.
`scripts/test-bridge.mjs` kiểm tra điều này với engine thật trên macOS.

## Cài đặt

Chọn một trong hai cách.

```bash
curl -fsSL https://raw.githubusercontent.com/VirtueSky/MoleApp/main/install.sh | bash
```

Hoặc bằng Homebrew:

```bash
brew tap virtuesky/cleanmac https://github.com/VirtueSky/MoleApp
brew install --cask virtuesky/cleanmac/cleanmac
```

**Cập nhật:** chạy lại lệnh `curl`, hoặc `brew update && brew upgrade --cask cleanmac` nếu cài bằng Homebrew.

Các bản hiện tại chưa được Apple notarize. Cả hai cách đều kiểm tra SHA-256 và để app mở được mà không qua bước kiểm tra của Gatekeeper.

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
Push code hoặc mở PR chỉ chạy type-check và test, gồm cả test engine trên máy macOS. Khi chưa có secret của Apple, bản phát hành chưa được notarize.

1. Để notarize (không bắt buộc): tạo environment `release` với các secret `APPLE_CERTIFICATE` (file .p12 dạng base64), `APPLE_CERTIFICATE_PASSWORD`,
   `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID`.
2. Push tag phiên bản. Workflow build, publish release công khai ngay, rồi tự cập nhật `Casks/cleanmac.rb` trên `main`.

## Giấy phép

GPL-3.0. Mole thuộc bản quyền của các tác giả Mole, cũng theo GPL-3.0.
