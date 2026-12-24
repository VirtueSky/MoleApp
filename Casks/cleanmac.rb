# Generated from packaging/cleanmac.rb.template by .github/workflows/cask.yml. Do not edit.
cask "cleanmac" do
  version "1.3.2"
  sha256 "e9c420a364cae6f4af0876aaf03406d9122b369955af8ffb1e228f91f10c2fa5"

  url "https://github.com/VirtueSky/MoleApp/releases/download/#{version}/CleanMac_#{version}_aarch64.dmg"
  name "CleanMac"
  desc "Review and clean caches, inspect disk usage and monitor system health"
  homepage "https://github.com/VirtueSky/MoleApp"

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :tahoe

  app "CleanMac.app"

  # The app is not notarized yet, so Gatekeeper would refuse to open it.
  # Remove this block once releases are signed with a Developer ID.
  postflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{appdir}}/CleanMac.app"], must_succeed: false
  end

  uninstall quit: "io.github.virtuesky.cleanmac"

  # ~/.config/mole and ~/Library/Logs/mole stay: the Mole CLI shares them.
  zap trash: [
    "~/Library/Application Support/io.github.virtuesky.cleanmac",
    "~/Library/LaunchAgents/io.github.virtuesky.cleanmac.plist",
    "~/Library/Caches/io.github.virtuesky.cleanmac",
    "~/Library/Preferences/io.github.virtuesky.cleanmac.plist",
    "~/Library/Saved Application State/io.github.virtuesky.cleanmac.savedState",
    "~/Library/WebKit/io.github.virtuesky.cleanmac",
  ]
end
