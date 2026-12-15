import { useEffect, useRef, useState } from 'react';

/**
 * Tracks viewport visibility and increments `visitKey` each time an element
 * re-enters the viewport after leaving, enabling reliable scroll-triggered
 * animation replay without duplicating timelines.
 */
export function useViewportReplay<T extends HTMLElement = HTMLElement>(threshold = 0.16) {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  const [visitKey, setVisitKey] = useState(0);
  const hasExitedRef = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (hasExitedRef.current) {
              hasExitedRef.current = false;
              setVisitKey((k) => k + 1);
            }
          } else {
            hasExitedRef.current = true;
            setInView(false);
          }
        }
      },
      { threshold, rootMargin: '-40px 0px -40px 0px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, inView, visitKey };
}
