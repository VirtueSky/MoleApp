// Runs bridge.sh against the real engine in a throwaway home folder and checks
// that only approved items disappear. Needs macOS.
//   node scripts/test-bridge.mjs [engine folder]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const engine = resolve(process.argv[2] ?? "vendor/mole");
const bridge = resolve("src-tauri/resources/bridge.sh");
const has = path => { try { lstatSync(path); return true; } catch { return false; } };
const identify = path => ({ path, identity: `inode:${lstatSync(path).dev}:${lstatSync(path).ino}` });

/** A home folder of its own for each module, so the checks can run side by side. */
function sandbox() {
  // Not in the temp folder: Mole allows any removal below /private/var/folders,
  // so its protection rules would never be tested there.
  const root = realpathSync(mkdtempSync(join(homedir(), "cleanmac-bridge-")));
  const home = join(root, "home");
  const trash = join(root, "trash");
  for (const dir of [home, trash]) mkdirSync(dir);
  const put = (path, bytes = 64 * 1024) => {
    const full = join(home, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, Buffer.alloc(bytes, 1));
    return full;
  };
  async function run(mode, module, args = [], approved = [], extra = {}) {
    const list = join(root, "approved");
    writeFileSync(list, approved.map(i => `${i.identity}\0${i.path}\0`).join(""));
    const user = process.env.USER ?? "test";
    const env = { HOME: home, PATH: process.env.PATH, TMPDIR: `${root}/`, USER: user, LOGNAME: user, LANG: "en_US.UTF-8", CLEANMAC_APPROVED: list, ...extra };
    const child = spawn("/bin/bash", [bridge, engine, mode, module, ...args], { env, cwd: home, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 });
    const [out, err] = [[], []];
    child.stdout.on("data", d => out.push(d));
    child.stderr.on("data", d => err.push(d));
    const code = await new Promise((done, fail) => { child.on("error", fail); child.on("close", (c, signal) => done(c ?? signal)); });
    const stderr = Buffer.concat(err).toString();
    const fields = Buffer.concat(out).toString("utf8").split("\0");
    const records = [];
    for (let i = 0; i < fields.length - 1;) { const n = Number(fields[i]); records.push(fields.slice(i + 1, i + 1 + n)); i += 1 + n; }
    assert.equal(records.at(-1)?.[0], "E", `${mode} ${module} did not finish (exit ${code})\n${stderr}`);
    const rows = records.filter(r => r[0] === "R").map(([, kind, path, identity, bytes, known, section, name, selected]) =>
      ({ kind, path, identity, bytes: Number(bytes), known, section, name, selected }));
    return { rows, records, removed: records.filter(r => r[0] === "D").map(r => r[1]), stderr };
  }
  // Trash moves go to a test folder instead of the real Trash.
  return { root, home, put, run, testTrash: { MOLE_TEST_NO_AUTH: "1", MOLE_TEST_TRASH_DIR: trash } };
}
const row = (result, path) => {
  const found = result.rows.find(r => r.path === path);
  assert.ok(found, `${path} was not offered. Offered:\n${result.rows.map(r => r.path).join("\n")}\n${result.stderr}`);
  return found;
};
const steps = [];
const step = (name, body) => steps.push(async () => {
  const start = Date.now();
  const box = sandbox();
  try { await body(box); console.log(`ok  ${name} (${((Date.now() - start) / 1000).toFixed(1)}s)`); }
  finally { rmSync(box.root, { recursive: true, force: true }); }
});

step("clean removes only what was approved", async ({ root, home, put, run, testTrash }) => {
  const wanted = dirname(put("Library/Caches/Example wanted/blob"));
  const unwanted = dirname(put("Library/Caches/Example unwanted/blob"));
  const swapped = dirname(put("Library/Caches/Example swapped/blob"));
  const linked = dirname(put("Library/Caches/Example linked/blob"));
  const trashed = put(".Trash/old file.txt");
  const document = put("Documents/keep.txt");

  const scan = await run("scan", "clean");
  for (const path of [wanted, unwanted, swapped, linked, trashed]) assert.equal(row(scan, path).kind, "delete");
  assert.ok(row(scan, wanted).bytes >= 64 * 1024);
  for (const path of [wanted, unwanted, swapped, linked, trashed, document]) assert.ok(has(path), `scan removed ${path}`);
  assert.equal(scan.removed.length, 0);

  // Same name, different folder: approval must not carry over.
  renameSync(swapped, `${root}/moved`);
  put("Library/Caches/Example swapped/new");
  renameSync(linked, `${root}/moved-2`);
  symlinkSync(join(home, "Documents"), linked);

  const approved = [wanted, swapped, linked, trashed].map(path => row(scan, path));
  // An approved path the engine never offers must stay as well.
  approved.push(identify(document));
  const apply = await run("apply", "clean", [], approved);
  assert.deepEqual(apply.removed.sort(), [trashed, wanted].sort());
  assert.ok(!has(wanted) && !has(trashed));
  for (const path of [unwanted, join(swapped, "new"), linked, document]) assert.ok(has(path), `apply removed ${path}`);

  const again = await run("apply", "clean", [], []);
  assert.equal(again.removed.length, 0);
  assert.ok(has(unwanted));
});

step("clean offers the Dew cache but never its Accounts folder", async ({ home, put, run }) => {
  const dew = join(home, "Library/Caches/Dew");
  const cache = put("Library/Caches/Dew/blob");
  // It may hold sign-in state, so it must not go along with the cache around it.
  const account = put("Library/Caches/Dew/Accounts/one/entry");
  const scan = await run("scan", "clean");
  assert.deepEqual(scan.rows.map(r => r.path).filter(path => path === dew || path.startsWith(`${dew}/`)), [cache]);
  assert.equal(row(scan, cache).kind, "delete");
  assert.ok(has(cache) && has(account));

  const approved = [row(scan, cache), ...[dew, dirname(dirname(account)), account].map(identify)];
  const apply = await run("apply", "clean", [], approved);
  assert.deepEqual(apply.removed, [cache]);
  assert.ok(!has(cache) && has(account));
});

step("purge removes only the approved project folder", async ({ root, home, put, run, testTrash }) => {
  const old = new Date(Date.now() - 90 * 86400e3);
  const modules = ["one", "two"].map(name => {
    // Mole keeps node_modules that no package manager vouches for.
    for (const file of ["package.json", "package-lock.json", "node_modules/.package-lock.json"]) utimesSync(put(`Projects/${name}/${file}`, 10), old, old);
    const file = put(`Projects/${name}/node_modules/pkg/index.js`);
    for (let p = file; p !== join(home, "Projects"); p = dirname(p)) utimesSync(p, old, old);
    return join(home, `Projects/${name}/node_modules`);
  });
  const scan = await run("scan", "purge");
  for (const path of modules) assert.equal(row(scan, path).kind, "delete");
  assert.ok(modules.every(has));
  const apply = await run("apply", "purge", [], [row(scan, modules[0])]);
  assert.deepEqual(apply.removed, [modules[0]]);
  assert.ok(!has(modules[0]) && has(modules[1]) && has(join(home, "Projects/one/package.json")));
});

step("installer moves only the approved file to the Trash", async ({ root, home, put, run, testTrash }) => {
  const [first, second] = ["first.dmg", "second.dmg"].map(name => put(`Downloads/${name}`));
  const scan = await run("scan", "installer");
  row(scan, second);
  const apply = await run("apply", "installer", [], [row(scan, first)], testTrash);
  assert.deepEqual(apply.removed, [first]);
  assert.ok(!has(first) && has(second));
});

step("trash moves only the approved file and refuses protected ones", async ({ root, home, put, run, testTrash }) => {
  const [file, other] = ["big.bin", "other.bin"].map(name => put(`Movies/${name}`));
  const keychain = put("Library/Keychains/login.keychain-db");
  const folders = ["Library", "Library/Keychains", "Movies"].map(name => join(home, name));
  const apply = await run("apply", "trash", [], [identify(file), { path: other, identity: "inode:1:1" }, ...[keychain, ...folders].map(identify)], testTrash);
  assert.deepEqual(apply.removed, [file]);
  assert.ok(has(other) && has(keychain));
});

step("uninstall removes the app and only the approved leftovers", async ({ root, home, put, run, testTrash }) => {
  const app = join(home, "Applications/CleanMac Sample.app");
  put("Applications/CleanMac Sample.app/Contents/MacOS/sample");
  writeFileSync(join(app, "Contents/Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.cleanmacsample</string>
<key>CFBundleName</key><string>CleanMac Sample</string><key>CFBundleExecutable</key><string>sample</string>
<key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
  const cache = dirname(put("Library/Caches/com.example.cleanmacsample/blob"));
  const data = dirname(put("Library/Application Support/com.example.cleanmacsample/db"));
  const scan = await run("scan", "uninstall", [app]);
  assert.equal(row(scan, app).section, "app");
  row(scan, cache);
  row(scan, data);
  assert.ok(has(app) && has(cache) && has(data));

  const refused = await run("apply", "uninstall", [app], [row(scan, cache)], testTrash);
  assert.equal(refused.removed.length, 0);
  assert.ok(has(app) && has(cache), "leftovers must not go without the app");

  const apply = await run("apply", "uninstall", [app], [row(scan, app), row(scan, cache)], testTrash);
  assert.ok(!has(app) && !has(cache) && has(data), JSON.stringify(apply.records));
  assert.deepEqual(apply.removed.sort(), [app, cache].sort());
});

step("optimize lists its tasks and refuses unknown ones", async ({ root, home, put, run, testTrash }) => {
  const tasks = (await run("scan", "optimize")).records.filter(r => r[0] === "T").map(r => r[1]);
  for (const task of ["cache_refresh", "network_optimization", "login_items_audit"]) assert.ok(tasks.includes(task), task);
  await assert.rejects(run("apply", "optimize", ["rm_everything"]), /unknown task/);
  const result = (await run("apply", "optimize", ["saved_state_cleanup"])).records.find(r => r[0] === "O");
  assert.equal(result[1], "saved_state_cleanup");
});
const failed = (await Promise.allSettled(steps.map(run => run()))).filter(r => r.status === "rejected");
for (const { reason } of failed) console.error(reason);
if (failed.length) process.exit(1);
console.log("All bridge checks passed.");
