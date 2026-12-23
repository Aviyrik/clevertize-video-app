import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Check, RefreshCw, Ticket } from 'lucide-react';

const count = (n) => `${n} ${n === 1 ? 'credit' : 'credits'}`;

/**
 * Account settings: the user's credits, and a box for a promo code. Shows nothing while credits are off.
 * onLoad() → GET /api/credits; onRedeem(code) → { credits, balance }, or throws an Error whose message is for the user.
 */
export default function CreditsSection({ isOpen, onLoad, onRedeem, headingStyle, cardStyle, title = 'Credits' }) {
  const id = useId(); // the page and Account settings can both be open
  const [summary, setSummary] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    if (!isOpen || !onLoadRef.current) return undefined;
    let current = true;
    setError('');
    setSuccess('');
    onLoadRef.current().then((s) => { if (current) setSummary(s); }).catch(() => { if (current) setSummary(null); });
    return () => { current = false; };
  }, [isOpen]);

  if (!summary || !summary.enabled) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    setError('');
    setSuccess('');
    if (!code.trim()) {
      setError('Enter your code first.');
      return;
    }
    setIsSaving(true);
    try {
      const r = await onRedeem(code.trim());
      setSummary((s) => ({ ...s, balance: r.balance }));
      setSuccess(`${count(r.credits)} added.`);
      setCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-heading`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 id={`${id}-heading`} style={headingStyle}>{title}</h3>
      <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div data-testid="credit-balance" style={{ fontSize: title === 'Credits' ? 13 : 20, fontWeight: 600, color: 'var(--cc-text-1)' }}>
            {summary.unlimited ? 'No limit' : `${count(summary.balance)} left`}
          </div>
          <div style={{ fontSize: 12, color: 'var(--cc-text-3)', marginTop: 2 }}>
            {summary.unlimited ? 'Your team account makes videos without using credits.' : 'Credits are used when you make a video. Scripts and edits are free.'}
          </div>
        </div>
        {!summary.unlimited && (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor={`${id}-code`} style={{ fontSize: 12, color: 'var(--cc-text-2)' }}>Have an invite code?</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                id={`${id}-code`}
                data-testid="invite-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={40}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="Enter your code"
                aria-invalid={Boolean(error)}
                aria-describedby={`${id}-message`}
                disabled={isSaving}
                style={{
                  flex: '1 1 160px',
                  minWidth: 0,
                  padding: '8px 12px',
                  fontSize: 13,
                  fontFamily: 'var(--cc-font-text)',
                  color: 'var(--cc-text-1)',
                  backgroundColor: 'var(--cc-surface)',
                  border: `1px solid ${error ? 'var(--cc-danger)' : 'var(--cc-line-2)'}`,
                  borderRadius: 'var(--cc-radius-sm)',
                }}
              />
              <button type="submit" className="cc-btn cc-btn--secondary cc-btn--sm" disabled={isSaving}>
                {isSaving ? <RefreshCw size={12} className="icon-spinner" aria-hidden="true" /> : <Ticket size={13} aria-hidden="true" />}
                <span>{isSaving ? 'Adding…' : 'Add code'}</span>
              </button>
            </div>
            <div
              id={`${id}-message`}
              data-testid="invite-code-message"
              aria-live="polite"
              style={{ display: error || success ? 'flex' : 'none', alignItems: 'center', gap: 6, fontSize: 12, color: error ? 'var(--cc-danger)' : 'var(--cc-success)' }}
            >
              {error ? <AlertTriangle size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
              <span>{error || success}</span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
