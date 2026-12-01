// The parent portal's own address. On this host the whole site is the parent
// portal (no admin screens); the same pages also still work at
// dojang-portal.netlify.app/parent.
export const PARENT_HOST = 'teamhankook.canadataekwondo.org';
export const PARENT_ORIGIN = `https://${PARENT_HOST}`;
export const ADMIN_ORIGIN = 'https://dojang-portal.netlify.app';
export const isParentHost = () => typeof window !== 'undefined' && window.location.hostname === PARENT_HOST;
// Where parents sign in (used in emails and invites).
export const PARENT_PORTAL_URL = PARENT_ORIGIN;
