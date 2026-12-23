import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

const OUTAGE_CODES = ['SERVICE_UNAVAILABLE', 'SERVICE_ERROR'];

/**
 * When the script writer or the video maker behind CleverCut is down, every screen gets the same message. This listens
 * to CleverCut's own answers (never changing them) and shows it once per problem. The words come from the server
 * (engine/publicErrors.js), which never names the service or says why; the admins are told that part.
 */
export default function OutageModal() {
  const ref = useRef(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const original = window.fetch;
    const watched = async (...args) => {
      const res = await original(...args);
      const url = String(args[0]?.url || args[0] || '');
      if (url.startsWith('/api/') && (res.headers.get('content-type') || '').includes('json')) {
        res.clone().json().then((data) => {
          if (data && data.error && OUTAGE_CODES.includes(data.code) && (!res.ok || data.failed)) setMessage(data.error);
        }).catch(() => {});
      }
      return res;
    };
    window.fetch = watched;
    return () => { if (window.fetch === watched) window.fetch = original; };
  }, []);
  useEffect(() => { if (message && ref.current && !ref.current.open) ref.current.showModal(); }, [message]);
  if (!message) return null;
  return (
    <dialog ref={ref} className="cc-subscribe" data-testid="outage-modal" aria-labelledby="outage-title" onClose={() => setMessage('')}>
      <div>
        <button type="button" className="cc-subscribe-x" aria-label="Close" onClick={() => ref.current.close()}><X size={18} /></button>
        <h2 id="outage-title">Sorry, something broke on our side</h2>
        <p>{message}</p>
        <div className="cc-subscribe-actions"><button type="button" className="cc-btn cc-btn--primary" onClick={() => ref.current.close()}>Okay</button></div>
      </div>
    </dialog>
  );
}
