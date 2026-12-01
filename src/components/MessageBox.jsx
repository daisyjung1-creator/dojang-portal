import React, { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { EFFECTS, previewHtml } from '../lib/emailFormat';

// Email message box with text effects: select words, then tap B (bold),
// H (highlight), U (underline) or A (red). The effect is kept as a marker
// in the text (**…**, ==…==, __…__, !!…!!) and turned into real styling in the
// email. "Preview" shows how the family will see it.
export default function MessageBox({ value, onChange, preview: startPreview = false, style, ...rest }) {
  const ref = useRef(null);
  const [preview, setPreview] = useState(startPreview);

  function apply(mark) {
    const el = ref.current;
    const v = value || '';
    if (!el) return;
    let a = el.selectionStart ?? v.length;
    let b = el.selectionEnd ?? v.length;
    // Leave spaces at the edges of the selection outside the marker.
    while (a < b && /\s/.test(v[a])) a++;
    while (b > a && /\s/.test(v[b - 1])) b--;
    const sel = v.slice(a, b);
    let next;
    let caretA;
    let caretB;
    if (sel && v.slice(a - mark.length, a) === mark && v.slice(b, b + mark.length) === mark) {
      // Already has this effect: take it off.
      next = v.slice(0, a - mark.length) + sel + v.slice(b + mark.length);
      caretA = a - mark.length;
      caretB = caretA + sel.length;
    } else if (sel.includes('\n')) {
      // Several lines: each line gets the effect (effects stay within one line).
      const wrapped = sel.split('\n').map((l) => (l.trim() ? mark + l + mark : l)).join('\n');
      next = v.slice(0, a) + wrapped + v.slice(b);
      caretA = a;
      caretB = a + wrapped.length;
    } else {
      const text = sel || 'text';
      next = v.slice(0, a) + mark + text + mark + v.slice(b);
      caretA = a + mark.length;
      caretB = caretA + text.length;
    }
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caretA, caretB);
    });
  }

  const tb = { minWidth: 32, minHeight: 30, padding: '2px 8px', border: '1px solid var(--dp-line)', borderRadius: 6, background: 'var(--dp-paper)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, lineHeight: 1 };
  return (
    <div>
      <div role="toolbar" aria-label="Text effects" style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
        {EFFECTS.map((e) => (
          <button key={e.id} type="button" title={`${e.title} — select words, then tap`} aria-label={e.title} style={{ ...tb, ...e.style }} onMouseDown={(ev) => ev.preventDefault()} onClick={() => apply(e.mark)}>
            {e.label}
          </button>
        ))}
        <span style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginLeft: 4 }}>Select words, then tap an effect</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="dp-btn" style={{ padding: '3px 10px', minHeight: 30, fontSize: 12.5 }} onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
          {preview ? <EyeOff size={13} /> : <Eye size={13} />} {preview ? 'Hide preview' : 'Preview'}
        </button>
      </div>
      <textarea ref={ref} className="dp-input" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: 13.5, lineHeight: 1.5, ...style }} {...rest} />
      {preview && (
        <div
          data-testid="message-preview"
          style={{ marginTop: 8, padding: '14px 16px', border: '1px solid var(--dp-line)', borderRadius: 8, background: '#fff', fontFamily: 'Helvetica, Arial, sans-serif', fontSize: 15, lineHeight: 1.55, color: '#20241F' }}
          dangerouslySetInnerHTML={{ __html: previewHtml(value) || '<span style="color:#999">Nothing written yet.</span>' }}
        />
      )}
    </div>
  );
}
