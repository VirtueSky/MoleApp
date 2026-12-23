// Writes the manifest the in-app updater reads, after checking the signature the
// way the app will: a package signed with another key would strand every user.
//   node scripts/render-update.mjs <tag> <archive> <output>      expects <archive>.sig
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [tag = "", archive = "", output = ""] = process.argv.slice(2);
const version = tag.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid version tag: ${tag}`);

const signature = readFileSync(`${archive}.sig`, "utf8").trim();
const { endpoints, pubkey } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins.updater;
const lines = text => Buffer.from(text, "base64").toString("utf8").split(/\r?\n/);

// Minisign: algorithm (2 bytes), key id (8), then the key or signature.
const key = Buffer.from(lines(pubkey)[1], "base64");
const [, signed, comment, global] = lines(signature);
const sig = Buffer.from(signed, "base64");
const ed25519 = createPublicKey({ format: "der", type: "spki", key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key.subarray(10)]) });
const trusted = comment.replace(/^trusted comment: /, "");
if (sig.toString("latin1", 0, 2) !== "ED" || !sig.subarray(2, 10).equals(key.subarray(2, 10)))
  throw new Error("The package is signed with a key other than the pubkey in tauri.conf.json");
if (!verify(null, createHash("blake2b512").update(readFileSync(archive)).digest(), ed25519, sig.subarray(10)) ||
  !verify(null, Buffer.concat([sig.subarray(10), Buffer.from(trusted)]), ed25519, Buffer.from(global, "base64")))
  throw new Error("The package signature is not valid");
if (!trusted.split("\t").includes(`version:${version}`)) throw new Error(`The signature is not bound to version ${version}: ${trusted}`);

const repository = new URL(endpoints[0]).pathname.split("/").slice(1, 3).join("/");
const url = `https://github.com/${repository}/releases/download/${tag}/${basename(archive)}`;
writeFileSync(output, `${JSON.stringify({ version, pub_date: new Date().toISOString(), platforms: { "darwin-aarch64": { url, signature } } }, null, 2)}\n`);
console.log(`Update manifest for ${version}: ${url}`);
