// Text effects for portal emails, typed as markers in the message box:
//   **bold**   ==highlight==   __underline__   !!red!!
// The email itself is built by the send-emails function (invoiceDocs.ts,
// same rules); this file is for the toolbar and the preview in the portal.

export const EFFECTS = [
  { id: 'bold', mark: '**', label: 'B', title: 'Bold', style: { fontWeight: 700 } },
  { id: 'highlight', mark: '==', label: 'H', title: 'Highlight', style: { background: '#FFF0A6' } },
  { id: 'underline', mark: '__', label: 'U', title: 'Underline', style: { textDecoration: 'underline' } },
  { id: 'red', mark: '!!', label: 'A', title: 'Red text', style: { color: '#B3261E', fontWeight: 700 } },
];

const FORMATS = [
  [/\*\*(.+?)\*\*/g, '<b>$1</b>'],
  [/==(.+?)==/g, '<span style="background:#FFF0A6;padding:0 2px">$1</span>'],
  [/__(.+?)__/g, '<u>$1</u>'],
  [/!!(.+?)!!/g, '<span style="color:#B3261E">$1</span>'],
];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const formatText = (t) => FORMATS.reduce((out, [re, html]) => out.replace(re, html), t);
const line = (t) =>
  esc(t)
    .split(/(https?:\/\/[^\s<]+)/g)
    .map((part, i) => (i % 2 ? `<a href="${part}" target="_blank" rel="noreferrer" style="color:#1b1b1b;text-decoration:underline">${part}</a>` : formatText(part)))
    .join('');

// Message → HTML paragraphs for the preview (blank line = new paragraph).
export function previewHtml(message) {
  return String(message || '')
    .replace(/\r/g, '')
    .trim()
    .split(/\n\s*\n/)
    .map((block) => `<p style="margin:0 0 14px">${block.split('\n').map(line).join('<br>')}</p>`)
    .join('');
}

export const hasEffects = (message) => FORMATS.some(([re]) => new RegExp(re.source).test(String(message || '')));
