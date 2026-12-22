import React from 'react';
import CreditsSection from './CreditsSection.jsx';

const cardStyle = {
  padding: 20,
  borderRadius: 'var(--cc-radius-md)',
  backgroundColor: 'var(--cc-raised)',
  border: '1px solid var(--cc-line-1)',
};
const headingStyle = { margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--cc-text-1)' };
const noteStyle = { margin: 0, fontSize: 13, color: 'var(--cc-text-3)', lineHeight: 1.5 };

// Placeholder packs: payments are not connected yet, so there are no prices and nothing here can be bought.
// When they are: put the price on each pack and make the button start the checkout.
export const CREDIT_PACKS = [
  { id: 'starter', name: 'Starter', credits: 5, text: 'Try a few ideas for one product.' },
  { id: 'regular', name: 'Regular', credits: 10, text: 'A steady flow of ads for one shop.' },
  { id: 'studio', name: 'Studio', credits: 25, text: 'For agencies and several brands.' },
];

const ENTRY_NAMES = { signup: 'Free credits', purchase: 'Credits bought', grant: 'Added by CleverCut', promo: 'Invite code', code_off: 'Invite code switched off', code_on: 'Invite code switched on', hold: 'Video', refund: 'Credit returned' };
const dateOf = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** The Credits page: balance and invite code, packs (coming soon) and history. `summary` is GET /api/credits. */
export default function CreditsView({ summary, onReload, onRedeem }) {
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
        <p style={noteStyle}>Your balance, invite codes and credit history.</p>
      </div>

      <CreditsSection title="Your balance" isOpen onLoad={onReload} onRedeem={onRedeem} headingStyle={headingStyle} cardStyle={cardStyle} />

      {!summary.unlimited && (
        <section aria-labelledby="credit-packs-heading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 id="credit-packs-heading" style={headingStyle}>Credit packs</h2>
            <p style={{ ...noteStyle, marginTop: 4 }}>You can buy credits after our soft launch. Until then, use an invite code to get more.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 14 }}>
            {CREDIT_PACKS.map((p) => (
              <div key={p.id} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--cc-text-2)' }}>{p.name}</div>
                <div style={{ fontSize: 22, fontWeight: 600, color: 'var(--cc-text-1)', fontFamily: 'var(--cc-font-display)' }}>{p.credits} credits</div>
                <p style={{ ...noteStyle, flex: 1 }}>{p.text}</p>
                <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" disabled aria-label={`${p.name} pack: coming soon`}>
                  Coming soon
                </button>
              </div>
            ))}
          </div>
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
