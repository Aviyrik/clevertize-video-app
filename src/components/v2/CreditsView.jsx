import React, { useState } from 'react';
import CreditsSection from './CreditsSection.jsx';
import SubscribeModal from './SubscribeModal.jsx';
import { PLANS, rupees } from '../../data/plans.js';

const cardStyle = {
  padding: 20,
  borderRadius: 'var(--cc-radius-md)',
  backgroundColor: 'var(--cc-raised)',
  border: '1px solid var(--cc-line-1)',
};
const headingStyle = { margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--cc-text-1)' };
const noteStyle = { margin: 0, fontSize: 13, color: 'var(--cc-text-3)', lineHeight: 1.5 };

// Plans and prices are in data/plans.js. Payments are not connected yet: Subscribe opens SubscribeModal, which says so.

const ENTRY_NAMES = { signup: 'Free credits', purchase: 'Credits bought', grant: 'Added by CleverCut', promo: 'Invite code', code_off: 'Invite code switched off', code_on: 'Invite code switched on', hold: 'Video', refund: 'Credit returned' };
const dateOf = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** The Credits page: balance and invite code, plans and history. `summary` is GET /api/credits. */
export default function CreditsView({ summary, onReload, onRedeem }) {
  const [chosen, setChosen] = useState(null);
  if (!summary || !summary.enabled) {
    return (
      <div style={{ maxWidth: 1010, margin: '0 auto', width: '100%', padding: '36px 24px 60px' }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 600, color: 'var(--cc-text-1)', fontFamily: 'var(--cc-font-display)' }}>Credits</h1>
        <p style={noteStyle}>{summary ? 'Credits are not in use right now.' : 'Loading your credits…'}</p>
      </div>
    );
  }
  const history = summary.history || [];
  return (
    <div style={{ maxWidth: 1010, margin: '0 auto', width: '100%', padding: '36px 24px 60px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div>
        <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 600, color: 'var(--cc-text-1)', fontFamily: 'var(--cc-font-display)' }}>Credits</h1>
        <p style={noteStyle}>One credit makes one video. Add an invite code or choose a plan to get credits.</p>
      </div>

      <CreditsSection title="Your balance" isOpen onLoad={onReload} onRedeem={onRedeem} headingStyle={headingStyle} cardStyle={cardStyle} />

      {!summary.unlimited && (
        <section aria-labelledby="plans-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 id="plans-heading" style={headingStyle}>Plans</h2>
            <p style={{ ...noteStyle, marginTop: 4 }}>Every plan has every feature. Choose by how many videos you need in a month. Prices don’t include GST.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 14 }}>
            {PLANS.filter((p) => p.monthly).map((p) => (
              <div key={p.id} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--cc-text-2)' }}>{p.name}</div>
                <div style={{ fontSize: 22, fontWeight: 600, color: 'var(--cc-text-1)', fontFamily: 'var(--cc-font-display)' }}>{rupees(p.monthly)} <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--cc-text-3)' }}>a month</span></div>
                <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--cc-text-1)' }}>{p.credits} videos a month</div>
                <p style={{ ...noteStyle, flex: 1 }}>{p.for}</p>
                <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" aria-label={`Subscribe to ${p.name}`} onClick={() => setChosen(p)}>
                  Subscribe
                </button>
              </div>
            ))}
          </div>
          <SubscribeModal plan={chosen} onClose={() => setChosen(null)}>
            <p>If you have an invite code, you can add it above and start now.</p>
          </SubscribeModal>
        </section>
      )}

      {!summary.unlimited && (
        <section aria-labelledby="credit-history-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="credit-history-heading" style={headingStyle}>History</h2>
          {history.length === 0 ? (
            <p style={noteStyle}>Nothing here yet.</p>
          ) : (
            <ul style={{ ...cardStyle, padding: '4px 20px', margin: 0, listStyle: 'none' }}>
              {history.map((h, i) => (
                <li key={`${h.createdAt}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: i ? '1px solid var(--cc-line-1)' : 'none' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, color: 'var(--cc-text-1)' }}>{ENTRY_NAMES[h.kind] || 'Credits'}</div>
                    <div style={{ fontSize: 12, color: 'var(--cc-text-3)', marginTop: 2, overflowWrap: 'anywhere' }}>
                      {dateOf(h.createdAt)}{h.note && h.kind !== 'signup' ? ` · ${h.note}` : ''}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: h.amount > 0 ? 'var(--cc-success)' : 'var(--cc-text-2)' }}>
                    {h.amount > 0 ? `+${h.amount}` : `−${Math.abs(h.amount)}`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
