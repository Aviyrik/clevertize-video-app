import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import { loginThenReturn } from '../../utils/afterLogin.js';

const isSignedOut = () => { try { return !localStorage.getItem('clevertize_token'); } catch { return true; } };

// One short script about the missing page for each take
const TAKES = [
  ['Wide shot. An empty set.', 'Weren’t we meant to film a page here?', 'Someone moved it. Or the address has a typo.'],
  ['Close-up. A chai going cold.', 'How long have you been waiting for this page?', 'Since the link was shared.'],
  ['A phone rings. Nobody picks up.', 'Hello? Is this the page?', 'Wrong number. Try the home page.'],
  ['Slow zoom on a locked shutter.', 'Is the shop closed?', 'No, this door never had a shop.'],
];

/**
 * Shown for addresses the app doesn't know (the server also answers them with a 404 status), and to anyone who opens a
 * page they aren't allowed to see. The clapperboard is a button: every snap gives the next take of the missing scene.
 */
export default function NotFoundScreen({ onGoHome }) {
  const [take, setTake] = useState(1);
  const [direction, first, second] = TAKES[(take - 1) % TAKES.length];
  return (
    <main data-testid="not-found-screen" className="nf cc-keylight">
      <header><BrandMark size={32} /><span>CleverCut</span></header>
      <section aria-labelledby="not-found-title">
        <button type="button" className="nf-clap" onClick={() => setTake((t) => t + 1)} aria-label={`Scene 404, take ${take}. Snap the clapperboard for another take`}>
          <span className="nf-arm" key={take} aria-hidden="true" />
          <span className="nf-bar" aria-hidden="true" />
          <span className="nf-slate" aria-hidden="true">
            <span className="nf-scene">Scene<b>404</b></span>
            <span>Take<b>{take}</b></span>
            <span>Page<b>Missing</b></span>
          </span>
        </button>
        <div className="nf-text">
          <h1 id="not-found-title">Page not found</h1>
          <p className="nf-lead">This scene was cut, or it was never filmed.</p>
          <div className="nf-script" key={take} aria-live="polite">
            <p>{direction}</p>
            <p><b>Customer</b>{first}</p>
            <p><b>Shopkeeper</b>{second}</p>
          </div>
          <div className="nf-actions">
            <button type="button" className="cc-btn cc-btn--primary cc-btn--lg" onClick={onGoHome}><span>Go to CleverCut</span><ArrowRight size={16} aria-hidden="true" /></button>
            {isSignedOut() && <button type="button" className="cc-btn cc-btn--secondary cc-btn--lg" onClick={loginThenReturn}>Log in</button>}
          </div>
          {isSignedOut() && <p className="nf-note">Some pages only open after you log in.</p>}
        </div>
      </section>
    </main>
  );
}
