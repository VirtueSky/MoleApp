// Writes Casks/cleanmac.rb. Usage: node scripts/render-cask.mjs <tag> <sha256>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [tag = "", digest = ""] = process.argv.slice(2);
const sha256 = digest.replace(/^sha256:/, "");
if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Invalid version tag: ${tag}`);
if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`Invalid SHA-256: ${digest}`);

mkdirSync("Casks", { recursive: true });
writeFileSync("Casks/cleanmac.rb", readFileSync("packaging/cleanmac.rb.template", "utf8")
  .replace("{{version}}", tag.replace(/^v/, ""))
  .replace("{{sha256}}", sha256)
  .replace("{{tag}}", tag.startsWith("v") ? "v#{version}" : "#{version}"));
console.log(`Casks/cleanmac.rb now points at ${tag}`);
