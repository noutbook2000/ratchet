import { useEffect, useState } from 'react';
import { Back } from './screens/Back';
import { Check } from './screens/Check';
import { Covers } from './screens/Covers';
import { Demo } from './screens/Demo';
import { Home } from './screens/Home';

const PAGES = [
  ['check', 'Check a vault'],
  ['demo', 'Demo'],
  ['covers', 'Your covers'],
  ['back', 'Back a vault'],
];
const HOME = 'Ratchet: a cover for vault deposits';

export function App() {
  const [hash, setHash] = useState(location.hash);
  const [, page = '', arg = ''] = hash.split('/');
  useEffect(() => {
    const on = () => {
      setHash(location.hash);
      scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    const name = PAGES.find(([id]) => id === page)?.[1];
    document.title = name ? `${name} · Ratchet` : HOME;
  }, [page]);
  return (
    <>
      <nav className="top">
        <a href="#/" className="mark">
          Ratchet
        </a>
        {PAGES.map(([id, name]) => (
          <a key={id} href={`#/${id}`} aria-current={page === id ? 'page' : undefined}>
            {name}
          </a>
        ))}
      </nav>
      {page === 'demo' ? <Demo /> : page === 'check' ? <Check address={arg} /> : page === 'covers' ? <Covers /> : page === 'back' ? <Back /> : <Home />}
    </>
  );
}
