import React, { useEffect, useState } from 'react';
import NotFoundScreen from '../components/v2/NotFoundScreen.jsx';

const AdminApp = React.lazy(() => import('./AdminApp.jsx'));

/**
 * What opens at the admin page's address. Anyone who isn't an admin, signed in or not, sees the same "Page not found"
 * as for any unknown address, and their browser never downloads the admin code. Admins log in on the normal screen: "Log in" there brings them back here.
 */
export default function AdminGate() {
  const [access, setAccess] = useState('checking'); // checking | admin | none
  useEffect(() => {
    let token = '';
    try { token = localStorage.getItem('clevertize_token') || ''; } catch {}
    if (!token) {
      setAccess('none');
      return;
    }
    fetch('/api/auth/access', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => setAccess(data.admin === true ? 'admin' : 'none'))
      .catch(() => setAccess('none'));
  }, []);
  if (access === 'checking') return null;
  if (access === 'none') return <NotFoundScreen onGoHome={() => window.location.assign('/')} />;
  return <React.Suspense fallback={null}><AdminApp /></React.Suspense>;
}
