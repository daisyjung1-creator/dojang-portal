import { supabase } from '../supabaseClient';

// Parent portal status per family (admin): logins, whether anyone has joined
// (signed in at least once) and the latest sign-in.
export async function loadPortalStatus() {
  const { data } = await supabase.rpc('parent_portal_status');
  const out = {};
  (data || []).forEach((r) => {
    const f = (out[r.customer_id] ||= { logins: [], joined: false, last: null });
    f.logins.push(r);
    if (r.joined) f.joined = true;
    if (r.last_sign_in_at && (!f.last || r.last_sign_in_at > f.last)) f.last = r.last_sign_in_at;
  });
  return out;
}

// 'joined' | 'invited' (login made, never signed in) | 'none'
export function portalState(status, invitedAt) {
  if (status?.joined) return 'joined';
  if (status?.logins?.length || invitedAt) return 'invited';
  return 'none';
}

export const shortDate = (ts) => (ts ? new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Edmonton' }) : '');
