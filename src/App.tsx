import {useEffect, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {CustomerPrintPage} from './components/CustomerPrintPage';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ShopDashboard} from './components/ShopDashboard';
import {auth, testConnection} from './lib/firebase';

const THEME_KEY = 'sqp_theme_dark';

function normalizeRoute(pathname: string): '/' | '/print' {
  return pathname.startsWith('/print') ? '/print' : '/';
}

export default function App() {
  const [route, setRoute] = useState<'/' | '/print'>(() =>
    normalizeRoute(window.location.pathname),
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore storage access errors
    }
    return false;
  });

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }, [darkMode]);

  // Startup Firestore connectivity test & Firebase Auth listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Browser back/forward navigation support
  useEffect(() => {
    const onPopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: string) => {
    const target = normalizeRoute(path);
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setRoute(target);
    window.scrollTo({top: 0, behavior: 'instant'});
  };

  return (
    <ErrorBoundary>
      {route === '/print' ? (
        <CustomerPrintPage
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onNavigate={navigate}
        />
      ) : (
        <ShopDashboard
          user={user}
          authReady={authReady}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onNavigate={navigate}
        />
      )}
    </ErrorBoundary>
  );
}
