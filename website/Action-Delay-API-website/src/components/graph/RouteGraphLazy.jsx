import { useEffect, useState } from 'preact/hooks';
import { useNearScreen } from './useNearScreen';

/** RouteGraph, loaded once the page is `ready` and it's nearly on screen: it brings the chart library (1 MB), which nothing above it needs. */
export default function RouteGraphLazy({ ready, ...props }) {
  const [ref, near] = useNearScreen(ready);
  const [Graph, setGraph] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!near) return;
    let alive = true;
    import('./RouteGraph').then((m) => { if (alive) setGraph(() => m.default); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [near]);

  if (Graph) return <Graph {...props} />;
  const { height } = props;
  return (
    <div ref={ref} role="status" class="chart-state flex items-center justify-center" style={{ minHeight: typeof height === 'number' ? `${height}px` : height }}>
      {failed ? 'Chart unavailable. Reload to try again.' : 'Loading chart…'}
    </div>
  );
}
