#!/bin/bash
# Installs or updates CleanMac from the newest published GitHub release. No sudo.
#   curl -fsSL https://raw.githubusercontent.com/VirtueSky/MoleApp/main/install.sh | bash
set -euo pipefail

REPO="VirtueSky/MoleApp"
APP_ID="io.github.virtuesky.cleanmac"
TMP=""; MOUNT=""; STAGE=""; APP=""; OLD=""

die() { printf 'Lỗi: %s\n' "$*" >&2; exit 1; }

cleanup() {
  [ -z "$MOUNT" ] || hdiutil detach "$MOUNT" -quiet >/dev/null 2>&1 || true
  # An interrupted swap puts the previous version back.
  if [ -n "$OLD" ] && [ -d "$OLD" ] && [ ! -e "$APP" ]; then mv "$OLD" "$APP" || true; fi
  [ -z "$STAGE" ] || rm -rf "$STAGE"
  [ -z "$TMP" ] || rm -rf "$TMP"
}

running() { pgrep -x cleanmac >/dev/null 2>&1 || pgrep -x CleanMac >/dev/null 2>&1; }
plist() { plutil -extract "$2" raw -o - "$1" 2>/dev/null; }

# Everything runs from main, so a partly downloaded script does nothing.
main() {
  [ "$(uname -s)" = "Darwin" ] || die "CleanMac chỉ dành cho macOS."
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ] || die "CleanMac cần máy Mac dùng Apple Silicon."
  if [ -d "${HOMEBREW_PREFIX:-/opt/homebrew}/Caskroom/cleanmac" ]; then
    die "CleanMac đã được cài bằng Homebrew. Hãy cập nhật bằng: brew upgrade --cask cleanmac"
  fi
  local os; os=$(sw_vers -productVersion)
  [ "${os%%.*}" -ge 26 ] || die "CleanMac cần macOS 26 trở lên (máy đang chạy $os)."
  trap cleanup EXIT
  trap 'exit 130' INT TERM
  TMP=$(mktemp -d "${TMPDIR:-/tmp}/cleanmac-install.XXXXXX")

  echo "Đang tìm bản CleanMac mới nhất…"
  local json="$TMP/release.json"
  # The list, unlike releases/latest, also returns the internal test versions.
  curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=1" -o "$json" || die "Không đọc được bản phát hành từ GitHub."
  local tag version name url="" expected="" i=0 asset
  tag=$(plist "$json" 0.tag_name) || die "Chưa có bản phát hành nào được publish."
  version=${tag#v}
  name="CleanMac_${version}_aarch64.dmg"
  while asset=$(plist "$json" "0.assets.$i.name"); do
    if [ "$asset" = "$name" ]; then
      url=$(plist "$json" "0.assets.$i.browser_download_url") || true
      expected=$(plist "$json" "0.assets.$i.digest") || true
      break
    fi
    i=$((i + 1))
  done
  case "$url" in "https://github.com/$REPO/releases/download/"*) ;; *) die "Bản $tag không có file $name." ;; esac
  expected=${expected#sha256:}
  [ "${#expected}" -eq 64 ] || die "Bản $tag không có mã SHA-256 nên không cài."

  echo "Đang tải CleanMac ${version}…"
  curl -fL --progress-bar "$url" -o "$TMP/$name" || die "Tải file thất bại."
  [ "$(shasum -a 256 "$TMP/$name" | awk '{print $1}')" = "$expected" ] || die "Mã SHA-256 không khớp, đã hủy cài đặt."

  local dest=/Applications
  [ -n "${CLEANMAC_INSTALL_DIR:-}" ] && dest="$CLEANMAC_INSTALL_DIR"
  [ -n "${CLEANMAC_INSTALL_DIR:-}" ] || [ -w "$dest" ] || dest="$HOME/Applications"
  mkdir -p "$dest" || die "Không tạo được thư mục $dest."
  APP="$dest/CleanMac.app"

  # Copy next to the target, so the final step is a rename on one volume.
  STAGE=$(mktemp -d "$dest/.cleanmac-update.XXXXXX") || die "Không ghi được vào $dest."
  mkdir "$TMP/dmg"
  hdiutil attach "$TMP/$name" -nobrowse -readonly -quiet -mountpoint "$TMP/dmg" || die "Không mở được file DMG."
  MOUNT="$TMP/dmg"
  ditto "$MOUNT/CleanMac.app" "$STAGE/CleanMac.app" || die "Không chép được ứng dụng."
  hdiutil detach "$MOUNT" -quiet && MOUNT=""

  local info="$STAGE/CleanMac.app/Contents/Info.plist"
  [ "$(plist "$info" CFBundleIdentifier)" = "$APP_ID" ] || die "File tải về không phải CleanMac."
  [ "$(plist "$info" CFBundleShortVersionString)" = "$version" ] || die "Phiên bản trong file không khớp $version."
  codesign --verify --deep --strict "$STAGE/CleanMac.app" || die "Ứng dụng bị hỏng hoặc đã bị sửa."

  if running; then
    echo "Đang thoát CleanMac…"
    osascript -e "quit app id \"$APP_ID\"" >/dev/null 2>&1 || true
    for i in 1 2 3 4 5 6 7 8 9 10; do running || break; sleep 1; done
    if running; then die "CleanMac chưa thoát. Hãy thoát app rồi chạy lại."; fi
  fi

  if [ -e "$APP" ]; then
    mv "$APP" "$STAGE/old.app" || die "Không thay được bản cũ. Hãy cho phép Terminal trong System Settings > Privacy & Security > App Management."
    OLD="$STAGE/old.app"
  fi
  mv "$STAGE/CleanMac.app" "$APP" || die "Không cài được vào $dest, đã khôi phục bản cũ nếu có."

  echo "Đã cài CleanMac $version vào $APP"
  open "$APP" || true
}

main "$@"
