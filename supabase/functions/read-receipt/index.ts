// Caisse Claire — read a receipt photo with Claude and save what was read.
// POST { "receipt_id": "<uuid>" } with the signed-in user's token.
// The Anthropic key stays here on the server (secret ANTHROPIC_API_KEY); the app never sees it.
// Every database and storage call uses the USER's token, so row-level security still applies.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("RECEIPT_MODEL") ?? "claude-haiku-5-5";

const PROMPT = 'This image is a shop receipt or invoice (facture), probably from Luxembourg. Reply with only JSON: {"total": number|null, "date": "YYYY-MM-DD"|null, "vendor": string|null, "receiptNo": string|null, "items": [short strings, max 6]}. total is the final amount paid in euros. Never include card numbers or personal names.';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function parseJson(text: string): Record<string, unknown> {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return {};
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return {}; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "not_signed_in" }, 401);
  if (!KEY) return json({ error: "ai_not_configured" }, 503);
  let id = "", force = false;
  try { const b = await req.json(); id = String(b.receipt_id ?? ""); force = b.force === true; } catch { /* empty */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "bad_receipt_id" }, 400);

  const h = { apikey: ANON, Authorization: auth };
  const rows = await fetch(`${SUPABASE_URL}/rest/v1/receipts?id=eq.${id}&select=*`, { headers: h }).then((r) => r.json());
  const rc = Array.isArray(rows) ? rows[0] : null;
  if (!rc) return json({ error: "not_found" }, 404);

  const file = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/receipts/${rc.storage_path}`, { headers: h });
  if (!file.ok) return json({ error: "file_not_found" }, 404);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > 15_000_000) return json({ error: "too_large" }, 413);

  const media = rc.content_type as string;
  const part = media === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: media, data: toBase64(bytes) } }
    : { type: "image", source: { type: "base64", media_type: media, data: toBase64(bytes) } };

  const ai = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 400, messages: [{ role: "user", content: [part, { type: "text", text: PROMPT }] }] }),
  });
  if (ai.status === 429) return json({ error: "rate_limited" }, 429);
  if (!ai.ok) return json({ error: "ai_failed", status: ai.status }, 502);
  const out = await ai.json();
  const text = (out.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  const x = parseJson(text);

  const total = typeof x.total === "number" && isFinite(x.total) ? Math.round(x.total * 100) / 100 : null;
  const date = typeof x.date === "string" && /^\d{4}-\d\d-\d\d$/.test(x.date) ? x.date : null;
  const patch = {
    ai_read: true,
    total: force ? total : rc.total ?? total,
    date: force ? date : rc.date ?? date,
    vendor: (force ? null : rc.vendor) ?? (typeof x.vendor === "string" ? x.vendor.slice(0, 120) : null),
    receipt_no: (force ? null : rc.receipt_no) ?? (typeof x.receiptNo === "string" ? x.receiptNo.slice(0, 60) : null),
    items: Array.isArray(x.items) ? x.items.slice(0, 6).map((i) => String(i).slice(0, 60)) : [],
  };
  const upd = await fetch(`${SUPABASE_URL}/rest/v1/receipts?id=eq.${id}`, {
    method: "PATCH",
    headers: { ...h, "content-type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  if (!upd.ok) return json({ error: "save_failed", ...patch }, 403);
  const saved = (await upd.json())[0] ?? patch;
  return json({ total: saved.total, date: saved.date, vendor: saved.vendor, receipt_no: saved.receipt_no, items: saved.items });
});
