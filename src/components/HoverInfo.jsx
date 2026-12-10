import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Shows a small info card when the mouse rests on `children` (a name, say).
// On a touch screen (the dojang iPad) a tap opens / closes it instead.
export default function HoverInfo({ children, content, width = 320 }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const [pos, setPos] = useState(null);

  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 6;
    // Open upwards when there's no room below.
    const up = below + 260 > window.innerHeight && r.top > 280;
    setPos({ left, w, top: up ? null : below, bottom: up ? window.innerHeight - r.top + 6 : null });
  };
  const open = () => { clearTimeout(timer.current); timer.current = setTimeout(place, 150); };
  const close = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setPos(null), 120); };

  useEffect(() => {
    if (!pos) return undefined;
    const outside = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-hover-card]')) setPos(null); };
    const hide = () => setPos(null);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', hide, true);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('scroll', hide, true); };
  }, [pos]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') open(); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') close(); }}
        onFocus={open}
        onBlur={close}
        onClick={() => (pos ? setPos(null) : place())}
        style={{ cursor: 'help', textDecoration: 'underline dotted var(--dp-ink-faint)', textUnderlineOffset: 3, outline: 'none' }}
      >
        {children}
      </span>
      {pos && createPortal(
        <div
          data-hover-card
          role="tooltip"
          onMouseEnter={() => clearTimeout(timer.current)}
          onMouseLeave={close}
          style={{
            position: 'fixed', zIndex: 1000, left: pos.left, width: pos.w,
            ...(pos.top != null ? { top: pos.top } : { bottom: pos.bottom }),
            background: '#fff', border: '1px solid var(--dp-line)', borderRadius: 10,
            boxShadow: '0 8px 28px rgba(0,0,0,0.14)', padding: '12px 14px', fontSize: 13, fontWeight: 400,
            color: 'var(--dp-ink)', lineHeight: 1.45, maxHeight: '60vh', overflowY: 'auto', textAlign: 'left', whiteSpace: 'normal',
          }}
        >
          {content}
        </div>,
        document.body
      )}
    </>
  );
}

// One "label: value" line in an info card (skipped when there's no value).
export function InfoRow({ k, children }) {
  if (children == null || children === '' || children === false) return null;
  return (
    <div style={{ display: 'flex', gap: 8, margin: '2px 0' }}>
      <span style={{ color: 'var(--dp-ink-soft)', minWidth: 74, flexShrink: 0 }}>{k}</span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}
