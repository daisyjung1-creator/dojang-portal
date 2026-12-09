// photo-cleanup: deletes photo albums whose keep-until date (expires_on) has
// passed — their files in the private "photos" bucket, then the rows.
// Called daily by pg_cron with the private key from app_secrets
// (photo_cleanup_key), or by the admin from the Photos page.
//
// POST { key }                       (pg_cron)
// POST {} with the admin's login     (Photos page "Clean up now")
// POST { album_id } with admin login (delete one album now, files included)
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
    const { data: expired } = await admin.from('photo_albums').select('id').lt('expires_on', today);
    const ids = (expired || []).map((a) => a.id);
    const files = ids.length ? await removeAlbums(ids) : 0;
    return json({ ok: true, albums: ids.length, files });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
