// UXness Voice Pulse: cleanup function (Milestone 4)
// Runs once a day. Deletes every voice note past its 30-day expiry:
// the audio file first, then the database row. The daily totals stay.
// Deployed as an Edge Function named "cleanup", with "Verify JWT" OFF.
// It is protected by its own secret (CLEANUP_SECRET), checked below.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BATCH = 100;        // notes handled at a time
const MAX_BATCHES = 10;   // safety stop: at most 1000 notes per run

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CLEANUP_SECRET") ?? "";
  if (!secret) return reply({ error: "server_not_ready" }, 500);
  if (req.method !== "POST" || req.headers.get("x-cleanup-secret") !== secret) {
    return reply({ error: "not_allowed" }, 403);
  }

  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { data: expired, error } = await supabase
      .from("voice_notes")
      .select("id, audio_path")
      .lt("expires_at", new Date().toISOString())
      .limit(BATCH);

    if (error) return reply({ error: "lookup_failed", deleted }, 500);
    if (!expired || expired.length === 0) break;

    // 1. Delete the audio files (a file that is already gone is not an error)
    const { error: rmErr } = await supabase.storage
      .from("voice-notes")
      .remove(expired.map((n) => n.audio_path));
    if (rmErr) return reply({ error: "file_delete_failed", deleted }, 500);

    // 2. Only then delete the rows, so we never lose track of a file
    const { error: delErr } = await supabase
      .from("voice_notes")
      .delete()
      .in("id", expired.map((n) => n.id));
    if (delErr) return reply({ error: "row_delete_failed", deleted }, 500);

    deleted += expired.length;
  }

  return reply({ ok: true, deleted });
});
