import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * [ref, near]: `near` turns true once, when the element comes within about a screen of being visible.
 * It doesn't look until `ready`: while the page above is still loading it is short, so everything seems near.
 */
export function useNearScreen(ready = true) {
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ready || near || !ref.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); setNear(true); }
    }, { rootMargin: '600px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ready, near]);
  return [ref, near];
}
