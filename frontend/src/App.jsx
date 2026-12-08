// Child Mode is the default screen. The parent's quick log stays available at #/parent-log
// (this is also where "exit Child Mode" with the parent PIN leads).
import { useEffect, useState } from 'react';
import ChildApp from './child/ChildApp.jsx';
import ParentQuickLog from './ParentQuickLog.jsx';

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash === '#/parent-log' ? <ParentQuickLog /> : <ChildApp />;
}
