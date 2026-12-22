# Generated from packaging/cleanmac.rb.template by .github/workflows/cask.yml. Do not edit.
cask "cleanmac" do
  version "1.0.3"
  sha256 "b5ed21f0a1f85d479ae128f6f643c16779096cb6891ea44ff08cc60a290eff71"

  url "https://github.com/VirtueSky/MoleApp/releases/download/#{version}/CleanMac_#{version}_aarch64.dmg"
  name "CleanMac"
  desc "Review and clean caches, inspect disk usage and monitor system health"
  homepage "https://github.com/VirtueSky/MoleApp"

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
    "~/Library/Caches/io.github.virtuesky.cleanmac",
    "~/Library/Preferences/io.github.virtuesky.cleanmac.plist",
    "~/Library/Saved Application State/io.github.virtuesky.cleanmac.savedState",
    "~/Library/WebKit/io.github.virtuesky.cleanmac",
  ]
end
