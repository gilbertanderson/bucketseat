import { lazy, Suspense, useEffect, useState } from 'react';
import FinderView from './views/FinderView';

const HallView = lazy(() => import('./views/HallView'));

type AppScreen = 'hall' | 'finder';

function readInitialScreen(): AppScreen {
  if (typeof location === 'undefined') return 'hall';
  const params = new URLSearchParams(location.search);
  return params.get('view') === 'finder' ? 'finder' : 'hall';
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>(readInitialScreen);

  useEffect(() => {
    const url = new URL(location.href);
    if (screen === 'finder') url.searchParams.set('view', 'finder');
    else url.searchParams.delete('view');
    history.replaceState(null, '', url.toString());
  }, [screen]);

  if (screen === 'finder') {
    return <FinderView onOpenHall={() => setScreen('hall')} />;
  }

  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            background: '#0b0910',
            color: '#f4f1fa',
            fontFamily: 'Inter, system-ui, sans-serif',
          }}
        >
          Loading BucketSeat…
        </div>
      }
    >
      <HallView onOpenFinder={() => setScreen('finder')} />
    </Suspense>
  );
}
