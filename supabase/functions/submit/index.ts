// UXness Voice Pulse: submit function (Milestone 3)
// Receives one voice note from the widget, checks it, stores it privately.
// Deployed in Supabase as an Edge Function named "submit", with "Verify JWT" OFF
// (visitors have no account, so they carry no login token).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_BYTES = 400 * 1024;          // 400 KB
const MAX_DURATION_MS = 31_000;        // 30 s plus a little slack
const RATE_WINDOW_MIN = 10;            // look back this many minutes
const RATE_MAX_HITS = 5;               // notes allowed per visitor per window
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function reply(body: unknown, status = 200, origin?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "content-type";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function hostOf(origin: string | null): string | null {
  try {
    return origin ? new URL(origin).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

// "uxness.in" allows uxness.in and www.uxness.in (any subdomain)
function domainAllowed(host: string, allowed: string[]): boolean {
  return allowed.some((d) => {
    const dom = d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return dom !== "" && (host === dom || host.endsWith("." + dom));
  });
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");

  // Browsers may ask permission first; the real checks happen on the POST.
  if (req.method === "OPTIONS") return reply({}, 204, origin ?? undefined);
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return reply({ error: "bad_request" }, 400);
  }

  const projectId = String(form.get("project_id") ?? "");
  const pageUrl = String(form.get("page_url") ?? "");
  const device = form.get("device") === "mobile" ? "mobile" : "desktop";
  const durationMs = Math.round(Number(form.get("duration_ms")));
  const mimeBase = String(form.get("mime_type") ?? "").split(";")[0].trim().toLowerCase();
  const audio = form.get("audio");

  // 1. Basic checks on what was sent
  if (!UUID.test(projectId)) return reply({ error: "bad_project" }, 400);
  if (!(audio instanceof File)) return reply({ error: "no_audio" }, 400);
  if (audio.size < 1 || audio.size > MAX_BYTES) return reply({ error: "bad_size" }, 413);
  if (!Number.isFinite(durationMs) || durationMs < 1 || durationMs > MAX_DURATION_MS) {
    return reply({ error: "bad_duration" }, 400);
  }
  const ext = EXT[mimeBase];
  if (!ext) return reply({ error: "bad_type" }, 415);

  // 2. Does the project exist, and is this website on its allow-list?
  const { data: project } = await supabase
    .from("projects")
    .select("id, allowed_domains")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return reply({ error: "bad_project" }, 404);

  const host = hostOf(origin);
  if (!host || !domainAllowed(host, project.allowed_domains ?? [])) {
    return reply({ error: "site_not_allowed" }, 403);
  }
  const allowOrigin = origin!;

  // 3. Rate limit: a scrambled IP (never stored raw), kept up to 24 hours
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const salt = Deno.env.get("IP_SALT") ?? "";
  if (!salt) return reply({ error: "server_not_ready" }, 500, allowOrigin);
  const ipHash = await sha256(`${salt}:${ip}`);

  const since = new Date(Date.now() - RATE_WINDOW_MIN * 60_000).toISOString();
  const { count } = await supabase
    .from("rate_limits")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .eq("project_id", projectId)
    .gte("hit_at", since);
  if ((count ?? 0) >= RATE_MAX_HITS) {
    return reply({ error: "too_many" }, 429, allowOrigin);
  }
  await supabase.from("rate_limits").insert({ ip_hash: ipHash, project_id: projectId });

  // 4. Keep the page path only: no domain, no search terms, no #fragment
  let pagePath = "/";
  try {
    pagePath = new URL(pageUrl).pathname.slice(0, 300) || "/";
  } catch { /* keep "/" */ }

  // 5. Store the audio in the private bucket, then record it
  const noteId = crypto.randomUUID();
  const audioPath = `${projectId}/${noteId}.${ext}`;

  const { error: upErr } = await supabase.storage
    .from("voice-notes")
    .upload(audioPath, audio, { contentType: mimeBase, upsert: false });
  if (upErr) return reply({ error: "store_failed" }, 500, allowOrigin);

  const { error: dbErr } = await supabase.from("voice_notes").insert({
    id: noteId,
    project_id: projectId,
    page_path: pagePath,
    device,
    duration_ms: durationMs,
    audio_path: audioPath,
    mime_type: mimeBase,
    size_bytes: audio.size,
  });
  if (dbErr) {
    await supabase.storage.from("voice-notes").remove([audioPath]); // no orphan files
    return reply({ error: "store_failed" }, 500, allowOrigin);
  }

  return reply({ ok: true }, 200, allowOrigin);
});
