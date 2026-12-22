// Stages the pinned Mole engine into src-tauri/resources/mole for Apple Silicon.
// Nothing is downloaded except Go modules, which go.sum verifies.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const source = resolve("vendor/mole");
const target = resolve("src-tauri/resources/mole");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

const pinned = git("rev-parse", ":vendor/mole");
const commit = git("-C", source, "rev-parse", "HEAD");
if (commit !== pinned) throw new Error(`vendor/mole is at ${commit}, but the app pins ${pinned}`);
if (git("-C", source, "status", "--porcelain", "--untracked-files=no")) throw new Error("vendor/mole has local changes");

rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, "bin"), { recursive: true });
// Only tracked files, so local build output never ships.
for (const file of git("-C", source, "ls-files", "mole", "bin", "lib", "LICENSE").split("\n"))
  cpSync(join(source, file), join(target, file));
for (const file of ["mole", ...readdirSync(join(target, "bin")).map(f => `bin/${f}`)]) chmodSync(join(target, file), 0o755);

const identity = process.env.APPLE_SIGNING_IDENTITY;
for (const tool of ["analyze", "status"]) {
  const out = join(target, "bin", `${tool}-go`);
  execFileSync("go", ["build", "-trimpath", "-ldflags=-s -w", "-o", out, `./cmd/${tool}`], {
    cwd: source, stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0", GOOS: "darwin", GOARCH: "arm64" },
  });
  // Notarization rejects nested executables that lack our signature.
  if (identity) execFileSync("codesign", ["--force", "--options", "runtime", "--timestamp", "--sign", identity, out], { stdio: "inherit" });
}

const walk = dir => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const files = Object.fromEntries(walk(target).map(path => [
  relative(target, path).replaceAll("\\", "/"), createHash("sha256").update(readFileSync(path)).digest("hex"),
]));
for (const need of ["mole", "LICENSE", "bin/analyze-go", "bin/status-go", "bin/history.sh", "bin/uninstall.sh", "lib/core/common.sh"])
  if (!existsSync(join(target, need))) throw new Error(`engine is missing ${need}`);
writeFileSync(join(target, "manifest.json"), JSON.stringify({ commit, target: "aarch64-apple-darwin", license: "GPL-3.0", files }, null, 2));
console.log(`Staged Mole ${commit.slice(0, 8)}: ${Object.keys(files).length} files`);
