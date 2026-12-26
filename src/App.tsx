import {useEffect, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {AdminPanel} from './components/AdminPanel';
import {CustomerPrintPage} from './components/CustomerPrintPage';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ShopDashboard} from './components/ShopDashboard';
import {ShopOwnerLoginPage} from './components/ShopOwnerLoginPage';
import {ShopRegisterPage} from './components/ShopRegisterPage';
import {checkIsCurrentUserAdmin} from './lib/adminService';
import {auth, testConnection} from './lib/firebase';

const THEME_KEY = 'sqp_theme_dark';

type AppRoute =
  | {page: 'dashboard'}
  | {page: 'admin'}
  | {page: 'login'}
  | {page: 'register'}
  | {page: 'print'; shopId: string};

function parseRoute(pathname: string, search: string): AppRoute {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  if (trimmed === '/admin') {
    return {page: 'admin'};
  }
  if (trimmed === '/login' || trimmed === '/shop-login') {
    return {page: 'login'};
  }
  if (trimmed === '/register') {
    return {page: 'register'};
  }
  if (trimmed === '/print') {
    const params = new URLSearchParams(search);
    const queryShop = (params.get('shop') || '').trim();
    return {page: 'print', shopId: queryShop};
  }
  if (trimmed.startsWith('/print/')) {
    const rawId = trimmed.slice('/print/'.length).split('/')[0] || '';
    let decoded = '';
    try {
      decoded = decodeURIComponent(rawId).trim();
    } catch {
      decoded = rawId.trim();
    }
    return {page: 'print', shopId: decoded};
  }
  return {page: 'dashboard'};
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search),
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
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
      if (firebaseUser) {
        checkIsCurrentUserAdmin()
          .then((ok) => setIsAdminUser(ok))
          .catch(() => setIsAdminUser(false));
      } else {
        setIsAdminUser(false);
      }
    });
    return unsub;
  }, []);

  // Browser back/forward navigation support
  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: string) => {
    const resolved = new URL(path, window.location.origin);
    const nextUrl = `${resolved.pathname}${resolved.search}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute(parseRoute(resolved.pathname, resolved.search));
    window.scrollTo({top: 0, behavior: 'instant'});
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
        <div className="flex-1 flex flex-col [&>*]:flex-1 [&>*]:min-h-0">
          {route.page === 'print' ? (
            <CustomerPrintPage
              shopId={route.shopId}
              darkMode={darkMode}
              onToggleDark={() => setDarkMode((d) => !d)}
              onNavigate={navigate}
            />
          ) : route.page === 'admin' ? (
            <AdminPanel
              user={user}
              authReady={authReady}
              darkMode={darkMode}
              onToggleDark={() => setDarkMode((d) => !d)}
              onNavigate={navigate}
            />
          ) : route.page === 'login' ? (
            <ShopOwnerLoginPage
              darkMode={darkMode}
              onToggleDark={() => setDarkMode((d) => !d)}
              onNavigate={navigate}
            />
          ) : route.page === 'register' ? (
            <ShopRegisterPage
              darkMode={darkMode}
              onToggleDark={() => setDarkMode((d) => !d)}
              onNavigate={navigate}
            />
          ) : (
            <ShopDashboard
              user={user}
              authReady={authReady}
              darkMode={darkMode}
              isAdminUser={isAdminUser}
              onToggleDark={() => setDarkMode((d) => !d)}
              onNavigate={navigate}
            />
          )}
        </div>

        <footer className="w-full shrink-0 border-t border-stone-200 dark:border-stone-800 bg-white/80 dark:bg-[#191c22]/80 px-4 py-3 text-center">
          <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
            Develop and manage by{' '}
            <span className="font-semibold text-stone-700 dark:text-stone-200">
              &quot;Sanjay Bairwa&quot;
            </span>{' '}
            Computer Instructor, Govt. Sen. Sec. School, Phuleta Nainwa
          </p>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
