import { useEffect, useState, type ReactNode } from 'react';

/**
 * Renders a long list in steps: the first rows at once, the rest a batch per frame. A screen with
 * hundreds of songs opens instantly instead of building every row before the first paint.
 */
export function Progressive<T>({ items, render, first = 40, step = 60 }: { items: T[]; render: (item: T, index: number) => ReactNode; first?: number; step?: number }) {
  const [count, setCount] = useState(first);
  useEffect(() => {
    if (count >= items.length) return;
    const h = requestAnimationFrame(() => setCount((n) => n + step));
    return () => cancelAnimationFrame(h);
  }, [count, items.length, step]);
  return <>{items.slice(0, count).map(render)}</>;
}
