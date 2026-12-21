import { lazy, Suspense, useEffect, useState } from 'react';
import FinderView from './views/FinderView';

const HallView = lazy(() => import('./views/HallView'));

type AppScreen = 'finder' | 'hall';

/** Default to the fast, 2D-first Live Availability Finder; ?view=hall keeps the v1 standalone 3D hall reachable. */
function readInitialScreen(): AppScreen {
  if (typeof location === 'undefined') return 'finder';
  const params = new URLSearchParams(location.search);
  return params.get('view') === 'hall' ? 'hall' : 'finder';
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>(readInitialScreen);

  useEffect(() => {
    const url = new URL(location.href);
    if (screen === 'hall') url.searchParams.set('view', 'hall');
    else url.searchParams.delete('view');
    history.replaceState(null, '', url.toString());
  }, [screen]);

  if (screen === 'hall') {
    return (
      <Suspense
        fallback={
          <div
            style={{
              minHeight: '100vh',
              display: 'grid',
              placeItems: 'center',
              background: '#121214',
              color: '#f5f5f7',
              fontFamily: 'Inter, system-ui, sans-serif',
            }}
          >
            Loading 3D Hall…
          </div>
        }
      >
        <HallView onOpenFinder={() => setScreen('finder')} />
      </Suspense>
    );
  }

  return <FinderView onOpenHall={() => setScreen('hall')} />;
}
