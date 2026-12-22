// Usage: node scripts/render-cask.mjs <file.dmg> <output.rb> <tag>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [dmg, out, tag] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
if (!dmg || !out || !tag) throw new Error("Usage: render-cask.mjs <file.dmg> <output.rb> <tag>");
if (tag.replace(/^v/, "") !== version) throw new Error(`Tag ${tag} does not match version ${version}`);
if (basename(dmg) !== `CleanMac_${version}_aarch64.dmg`) throw new Error(`Unexpected DMG name: ${basename(dmg)}`);
const sha256 = createHash("sha256").update(readFileSync(dmg)).digest("hex");
writeFileSync(out, readFileSync("packaging/cleanmac.rb.template", "utf8").replace("{{version}}", version).replace("{{sha256}}", sha256)
  .replace("{{tag}}", tag.startsWith("v") ? "v#{version}" : "#{version}"));
console.log(`Wrote ${out} for ${version}`);
