import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import CreditsSection from './CreditsSection.jsx';

const headingStyle = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' };
const cardStyle = { marginTop: 20, padding: 16, borderRadius: 'var(--cc-radius-md)', backgroundColor: 'var(--cc-raised)', border: '1px solid var(--cc-line-1)' };

/** Someone wants a video and has no credits for it: add an invite code here, or look at the plans. */
export default function NoCreditsModal({ isOpen, balance = 0, onClose, onLoad, onRedeem, onSeePlans }) {
  const ref = useRef(null);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setAdded(false);
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, [isOpen]);
  if (!isOpen) return null;
  const redeem = async (code) => {
    const r = await onRedeem(code);
    setAdded(true);
    return r;
  };
  return (
    <dialog ref={ref} className="cc-subscribe" data-testid="no-credits-modal" aria-labelledby="no-credits-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <div>
        <button type="button" className="cc-subscribe-x" aria-label="Close" onClick={() => ref.current.close()}><X size={18} /></button>
        <h2 id="no-credits-title">{added ? 'Your credits are ready' : balance > 0 ? 'You need more credits' : 'You have 0 credits'}</h2>
        <p>{added ? 'Close this and start your video. Your script is where you left it.' : 'Making a video uses credits. Add an invite code or choose a plan to get some. Your script is saved.'}</p>
        <CreditsSection isOpen={isOpen} title="Invite code" onLoad={onLoad} onRedeem={redeem} headingStyle={headingStyle} cardStyle={cardStyle} />
        <div className="cc-subscribe-actions">
          {added
            ? <button type="button" className="cc-btn cc-btn--primary" onClick={() => ref.current.close()}>Back to my script</button>
            : <button type="button" className="cc-btn cc-btn--primary" onClick={() => { ref.current.close(); onSeePlans(); }}>See the plans</button>}
        </div>
      </div>
    </dialog>
  );
}
