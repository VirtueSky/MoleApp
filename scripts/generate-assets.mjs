// Draws the assets listed in design/assets.json. Usage: node scripts/generate-assets.mjs [id...]
// Skips files that already exist, so a rerun never pays for or replaces an approved image.
import { access, readFile, writeFile } from "node:fs/promises";

const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error("OPENAI_API_KEY is not set");
const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const { model, assets } = JSON.parse(await readFile("design/assets.json", "utf8"));
const wanted = process.argv.slice(2);

const results = await Promise.allSettled(assets
  .filter(a => wanted.length === 0 || wanted.includes(a.id))
  .map(async ({ id, out, ...request }) => {
    if (await access(out).then(() => true, () => false)) return `${id}: exists, skipped`;
    const response = await fetch(`${base}/images/generations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, output_format: "png", n: 1, ...request }),
      signal: AbortSignal.timeout(240_000),
    });
    const body = await response.json().catch(() => ({}));
    const image = body.data?.[0]?.b64_json;
    if (!response.ok || !image) throw new Error(`${id}: HTTP ${response.status} ${body.error?.code ?? ""} ${body.error?.message ?? "no image"}`);
    await writeFile(out, Buffer.from(image, "base64"));
    return `${id}: saved ${out}`;
  }));
for (const r of results) console.log(r.status === "fulfilled" ? r.value : `FAILED ${r.reason.message}`);
if (results.some(r => r.status === "rejected")) process.exitCode = 1;
