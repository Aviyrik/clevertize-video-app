import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { rupees } from '../../data/plans.js';

/**
 * What opens when someone presses Subscribe, on the website and in the app.
 * Payments are not connected yet, so it says so. When Razorpay is, open its checkout here in place of this message:
 * `plan` is the plan from data/plans.js and `yearly` is how they chose to pay.
 */
export default function SubscribeModal({ plan, yearly = false, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (plan && d && !d.open) d.showModal();
  }, [plan]);
  if (!plan) return null;
  return (
    <dialog
      ref={ref}
      className="cc-subscribe"
      aria-labelledby="subscribe-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
    >
      <div>
        <button type="button" className="cc-subscribe-x" aria-label="Close" onClick={() => ref.current.close()}><X size={18} /></button>
        <h2 id="subscribe-title">Subscriptions are coming soon</h2>
        <p>You picked {plan.name}: {plan.credits} videos a month for {rupees(yearly ? plan.yearly : plan.monthly)} a month{yearly ? ', paid yearly' : ''}. We’re not taking payments yet, so nothing has been charged.</p>
        {children}
      </div>
    </dialog>
  );
}
