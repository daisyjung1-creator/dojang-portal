// photo-cleanup: deletes photo albums whose keep-until date (expires_on) has
// passed — their files in the private "photos" bucket, then the rows.
// Called daily by pg_cron with the private key from app_secrets
// (photo_cleanup_key), or by the admin from the Photos page.
//
// POST { key }                       (pg_cron)
// POST {} with the admin's login     (Photos page "Clean up now")
// POST { album_id } with admin login (delete one album now, files included)
//
// The daily run also emails a reminder 3 days before an album is deleted, to
// families with a portal login who haven't downloaded from it yet (if the
// album's "remind" is on). Same wording as src/lib/photos.js photoEmail().
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function callerIsAdmin(req: Request) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth) return false;
  const caller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data } = await caller.rpc('is_admin');
  return data === true;
}

const PHOTOS_LINK = 'https://teamhankook.canadataekwondo.org/?tab=photos';
const longDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
function reminderEmail(album: { title: string; expires_on: string }, familyName: string) {
  return {
    subject: `Reminder: ${album.title} photos will be deleted on ${longDay(album.expires_on)}`,
    message: `Hello ${familyName || 'there'},\n\nThe ${album.title} photo album in the parent portal will be deleted on ${longDay(album.expires_on)}. If you'd like to keep any photos, please download them before then (the Photos tab has a "Download all" button):\n${PHOTOS_LINK}\n\nBest Regards,\nMaster Daisy`,
  };
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function sendReminders(today: string) {
  const { data: albums } = await admin.from('photo_albums').select('*')
    .eq('published', true).eq('remind', true).is('reminded_at', null)
    .gte('expires_on', today).lte('expires_on', addDays(today, 3));
  if (!albums?.length) return 0;
  const { data: profs } = await admin.from('profiles').select('customer_id').eq('role', 'parent').not('customer_id', 'is', null);
  const famIds = [...new Set((profs || []).map((p) => p.customer_id))];
  const { data: fams } = famIds.length ? await admin.from('customers').select('id, name, email').in('id', famIds) : { data: [] };
  let sent = 0;
  for (const a of albums) {
    const { data: views } = await admin.from('photo_album_views').select('customer_id, downloaded_at').eq('album_id', a.id);
    const done = new Set((views || []).filter((v) => v.downloaded_at).map((v) => v.customer_id));
    let allowed: Set<string> | null = null; // "Only families I pick" albums
    if (a.audience === 'selected') {
      const { data: picks } = await admin.from('photo_album_families').select('customer_id').eq('album_id', a.id);
      allowed = new Set((picks || []).map((p) => p.customer_id));
    }
    const to = (fams || []).filter((f) => (!allowed || allowed.has(f.id)) && !done.has(f.id) && String(f.email || '').trim());
    // Mark first so a retry can never send twice.
    await admin.from('photo_albums').update({ reminded_at: new Date().toISOString() }).eq('id', a.id);
    if (!to.length) continue;
    const first = reminderEmail(a, '');
    const { data: b, error } = await admin.from('email_broadcasts')
      .insert({ subject: first.subject, message: first.message, audience: 'Photo album (reminder): families who haven\'t downloaded', recipient_count: to.length })
      .select().single();
    if (error) throw new Error(error.message);
    const rows = to.map((f) => ({ type: 'broadcast', broadcast_id: b.id, recipient_email: f.email, payload: reminderEmail(a, f.name) }));
    for (let i = 0; i < rows.length; i += 50) {
      const { error: e2 } = await admin.from('email_queue').insert(rows.slice(i, i + 50));
      if (e2) throw new Error(e2.message);
    }
    sent += rows.length;
  }
  return sent;
}

async function removeAlbums(ids: string[]) {
  let files = 0;
  for (const id of ids) {
    const { data: rows } = await admin.from('photos').select('path, thumb_path').eq('album_id', id);
    const paths = (rows || []).flatMap((r) => [r.path, r.thumb_path]).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from('photos').remove(paths.slice(i, i + 100));
      if (error) throw new Error(`Could not delete files: ${error.message}`);
    }
    files += paths.length;
    // Anything left in the album's folder (e.g. an upload that never got a row).
    const { data: left } = await admin.storage.from('photos').list(id, { limit: 1000 });
    const leftovers = (left || []).map((f) => `${id}/${f.name}`);
    if (leftovers.length) await admin.storage.from('photos').remove(leftovers);
    const { error } = await admin.from('photo_albums').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
  return files;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    let ok = false;
    if (body?.key) {
      const { data } = await admin.from('app_secrets').select('value').eq('name', 'photo_cleanup_key').maybeSingle();
      ok = !!data?.value && data.value === String(body.key);
    }
    if (!ok) ok = await callerIsAdmin(req);
    if (!ok) return json({ error: 'Not allowed.' }, 403);

    if (body?.album_id) {
      const files = await removeAlbums([String(body.album_id)]);
      return json({ ok: true, albums: 1, files });
    }
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
    // A reminder problem must not stop old albums from being deleted.
    let reminders: number | string = 0;
    try {
      reminders = await sendReminders(today);
    } catch (e) {
      console.error('reminders', e);
      reminders = `failed: ${(e as Error)?.message || e}`;
    }
    const { data: expired } = await admin.from('photo_albums').select('id').lt('expires_on', today);
    const ids = (expired || []).map((a) => a.id);
    const files = ids.length ? await removeAlbums(ids) : 0;
    return json({ ok: true, albums: ids.length, files, reminders });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
