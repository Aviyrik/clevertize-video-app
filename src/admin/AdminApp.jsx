import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Ban, Check, Copy, Download, Film, History, LayoutDashboard, LogOut, Mail, MessageCircle, MessageSquare, RefreshCw, Search, Send, Settings as Cog, Share2, ShieldCheck, Ticket, Users } from 'lucide-react';
import BrandMark from '../components/v2/BrandMark.jsx';

// The admin page. Only an admin's browser ever loads this file (AdminGate.jsx): everyone else gets "Page not found".
// The server decides who is an admin, on every request (engine/admin.js).

const TOKEN = 'clevertize_token';
const readToken = () => { try { return localStorage.getItem(TOKEN) || ''; } catch { return ''; } };

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readToken()}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch {
    throw new Error("We couldn't reach CleverCut. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, code: data.code });
  return data;
}

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');
const num = (n) => Number(n || 0).toLocaleString('en-IN');

const css = `
.adm { min-height: 100vh; background: var(--cc-bg); color: var(--cc-text-1); font-family: var(--cc-font-text); font-size: 13px; }
.adm h1, .adm h2 { font-family: var(--cc-font-display); font-weight: 600; margin: 0; }
.adm h1 { font-size: 24px; } .adm h2 { font-size: 15px; }
.adm-top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 24px; border-bottom: 1px solid var(--cc-line-1); background: var(--cc-surface); }
.adm-tabs { display: flex; gap: 4px; overflow-x: auto; padding: 10px 24px; border-bottom: 1px solid var(--cc-line-1); }
.adm-tab { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; height: 34px; padding: 0 14px; border: 0; border-radius: 999px; background: transparent; color: var(--cc-text-2); font: inherit; font-weight: 500; cursor: pointer; }
.adm-tab[aria-selected=true], .adm-tab[aria-pressed=true] { background: var(--cc-active); color: var(--cc-text-1); }
.adm-main { max-width: 1240px; margin: 0 auto; padding: 28px 24px 60px; display: flex; flex-direction: column; gap: 22px; }
.adm-card { background: var(--cc-raised); border: 1px solid var(--cc-line-1); border-radius: var(--cc-radius-md); padding: 16px 18px; }
.adm-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr)); gap: 12px; }
.adm-num { font-family: var(--cc-font-display); font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; margin: 6px 0 4px; }
.adm-dim { color: var(--cc-text-3); font-size: 12px; line-height: 1.5; }
.adm-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.adm-field { height: 36px; padding: 0 12px; min-width: 0; font: inherit; color: var(--cc-text-1); background: var(--cc-surface); border: 1px solid var(--cc-line-2); border-radius: var(--cc-radius-sm); color-scheme: dark; }
.adm-label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--cc-text-2); }
.adm-table { overflow-x: auto; padding: 0; }
.adm-table table { width: 100%; border-collapse: collapse; }
.adm-table th { text-align: left; font-size: 12px; font-weight: 500; color: var(--cc-text-3); padding: 12px 14px; white-space: nowrap; border-bottom: 1px solid var(--cc-line-2); }
.adm-table td { padding: 11px 14px; border-bottom: 1px solid var(--cc-line-1); vertical-align: middle; font-variant-numeric: tabular-nums; }
.adm-table tr:last-child td { border-bottom: 0; }
.adm-table .n { text-align: right; }
.adm-tag { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; white-space: nowrap; color: var(--cc-text-2); }
.adm-tag.ok { color: var(--cc-success); } .adm-tag.warn { color: var(--cc-warning); } .adm-tag.bad { color: var(--cc-danger); }
.adm-bars { display: flex; align-items: flex-end; gap: 6px; height: 120px; margin-top: 16px; }
.adm-bars > div { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 6px; height: 100%; min-width: 0; }
.adm-bars i { display: block; width: 100%; max-width: 34px; border-radius: 4px 4px 0 0; background: var(--cc-text-2); min-height: 2px; }
.adm-back { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 20; }
.adm-dialog { width: 100%; max-width: 420px; background: var(--cc-surface); border: 1px solid var(--cc-line-2); border-radius: var(--cc-radius-lg); padding: 22px; display: flex; flex-direction: column; gap: 14px; box-shadow: var(--cc-shadow-modal); }
.adm-switch { display: inline-flex; align-items: center; gap: 8px; background: none; border: 0; padding: 4px; font: inherit; color: var(--cc-text-2); cursor: pointer; }
.adm-switch i { width: 34px; height: 20px; border-radius: 999px; background: var(--cc-active); position: relative; }
.adm-switch i::after { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--cc-text-2); }
.adm-switch[aria-checked=true] i { background: var(--cc-success); } .adm-switch[aria-checked=true] i::after { left: 17px; background: var(--cc-bg); }
.adm-switch span { width: 22px; text-align: left; } .adm-switch:disabled { opacity: .5; cursor: wait; }
.adm-mono { font-family: var(--cc-font-mono); }
@media (max-width: 640px) { .adm-top, .adm-tabs { padding-left: 16px; padding-right: 16px; } .adm-main { padding: 20px 16px 48px; } .adm-field { font-size: 16px; } }
`;

function Message({ error, ok }) {
  if (!error && !ok) return null;
  const Icon = error ? AlertTriangle : Check;
  return <div role={error ? 'alert' : 'status'} className={`adm-tag ${error ? 'bad' : 'ok'}`} style={{ fontSize: 13, whiteSpace: 'normal' }}><Icon size={14} aria-hidden="true" /><span>{error || ok}</span></div>;
}

const STATES = { ready: ['ok', Check, 'Ready'], making: ['', RefreshCw, 'Being made'], failed: ['bad', AlertTriangle, 'Failed'], stuck: ['warn', AlertTriangle, 'Stuck over an hour'] };
function State({ state }) {
  const [tone, Icon, label] = STATES[state] || STATES.making;
  return <span className={`adm-tag ${tone}`}><Icon size={13} aria-hidden="true" />{label}</span>;
}

function Choice({ value, onChange, options, label }) {
  return (
    <select className="adm-field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
}

function Dialog({ title, onClose, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="adm-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="adm-dialog" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{children}</div>
    </div>
  );
}

/** Load a list from the admin API: { data, error, loading, reload }. */
function useLoad(path) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await api(path);
      setState({ data, error: '', loading: false });
    } catch (e) {
      setState((s) => ({ ...s, error: e.message, loading: false }));
    }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

function Head({ title, note, loading, onReload, children, hideReload }) {
  return (
    <div className="adm-row" style={{ justifyContent: 'space-between' }}>
      <div><h1>{title}</h1>{note && <div className="adm-dim" style={{ marginTop: 4 }}>{note}</div>}</div>
      <div className="adm-row">
        {children}
        {!hideReload && <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={onReload} disabled={loading}><RefreshCw size={13} aria-hidden="true" /><span>{loading ? 'Loading…' : 'Refresh'}</span></button>}
      </div>
    </div>
  );
}

const PROBLEMS = { credits: 'is out of credits', quota: 'has reached its usage limit', auth: 'refused our key', config: 'is not set up on the server', rate_limit: 'says we are sending too much', overloaded: 'is overloaded', timeout: 'is not answering in time', network: 'can’t be reached', malformed: 'sent an answer we couldn’t read', provider_error: 'has crashed', render_failed: 'could not make a video' };
const vendorName = (a) => a.name; // named by the server only: this file is in the public code

/** What is wrong with the services behind the app, in plain words. Users only ever see "something broke on our side". */
function ServiceProblems() {
  const { data, error, reload } = useLoad('/alerts');
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState('');
  if (!data) return error ? <Message error={`Service problems could not be loaded. ${error}`} /> : null;
  const open = data.alerts.filter((a) => !a.fixedAt);
  const past = data.alerts.filter((a) => a.fixedAt).slice(0, 5);
  const fix = async (a) => {
    setBusy(a.id); setFailed('');
    try { await api(`/alerts/${encodeURIComponent(a.id)}/fixed`, { method: 'POST' }); await reload(); } catch (e) { setFailed(e.message); }
    setBusy('');
  };
  return (
    <>
      {open.map((a) => (
        <div key={a.id} role="alert" className="adm-card" style={{ borderColor: 'var(--cc-danger)' }}>
          <div className="adm-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div style={{ maxWidth: 720 }}>
              <h2 className="adm-row" style={{ gap: 8 }}><AlertTriangle size={16} aria-hidden="true" style={{ color: 'var(--cc-danger)' }} />{vendorName(a)} {PROBLEMS[a.kind] || 'has a problem'}</h2>
              <p style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5 }}>{a.whatToDo}</p>
              <div className="adm-dim" style={{ marginTop: 8 }}>{a.service}. Happened {num(a.times)} {a.times === 1 ? 'time' : 'times'}, last {when(a.lastAt)}. {a.users.length ? `Users affected: ${a.users.join(', ')}` : ''}</div>
              {a.message && <div className="adm-dim adm-mono" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>{a.message}</div>}
            </div>
            <div className="adm-row">
              <a className="cc-btn cc-btn--primary cc-btn--sm" href={a.link} target="_blank" rel="noreferrer">Open {vendorName(a)}</a>
              <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" disabled={busy === a.id} onClick={() => fix(a)}>{busy === a.id ? 'Saving…' : 'Mark as fixed'}</button>
            </div>
          </div>
        </div>
      ))}
      <Message error={failed} />
      {past.length > 0 && (
        <details className="adm-card"><summary style={{ cursor: 'pointer', fontSize: 14 }}>Service problems that are over</summary>
          {past.map((a) => <div key={a.id} className="adm-dim" style={{ marginTop: 10 }}>{vendorName(a)} {PROBLEMS[a.kind] || 'had a problem'}. {when(a.firstAt)} to {when(a.fixedAt)}, {num(a.times)} {a.times === 1 ? 'time' : 'times'}. Closed: {a.fixedBy}</div>)}
        </details>
      )}
    </>
  );
}

function Overview({ goTo }) {
  const { data, error, loading, reload } = useLoad('/overview');
  const [setup, setSetup] = useState({ busy: false, error: '' });
  const runSetup = async () => {
    setSetup({ busy: true, error: '' });
    try { await api('/setup', { method: 'POST' }); setSetup({ busy: false, error: '' }); reload(); } catch (e) { setSetup({ busy: false, error: e.message }); }
  };
  if (!data) return <><Head title="Overview" loading={loading} onReload={reload} /><Message error={error} /></>;
  const { accounts, videos, cost, settings, days } = data;
  const top = Math.max(1, ...days.map((d) => d.videos));
  const tile = (label, value, note, tab) => (
    <div className="adm-card" key={label}>
      <div className="adm-dim">{label}</div><div className="adm-num">{value}</div><div className="adm-dim">{note}</div>
      {tab && <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" style={{ marginTop: 8, marginLeft: -14 }} onClick={() => goTo(...tab)}>{tab[0] === 'settings' ? 'Change' : 'See them'}</button>}
    </div>
  );
  return (
    <>
      <Head title="Overview" loading={loading} onReload={reload} />
      <Message error={error} />
      <ServiceProblems />
      {settings.paused && <div className="adm-card adm-tag warn" style={{ whiteSpace: 'normal' }}><AlertTriangle size={14} aria-hidden="true" />Videos are paused for everyone. Start them again under Settings.</div>}
      {!settings.setupDone && (
        <div className="adm-card adm-row" style={{ justifyContent: 'space-between', borderColor: 'var(--cc-warning)' }}>
          <div style={{ maxWidth: 640 }}><h2>The database is not ready yet</h2><div className="adm-dim" style={{ marginTop: 4 }}>This normally happens by itself when the app starts. Credits, invites and settings wait for it.</div><Message error={setup.error} /></div>
          <button type="button" className="cc-btn cc-btn--primary cc-btn--sm" onClick={runSetup} disabled={setup.busy}>{setup.busy ? 'Trying…' : 'Try now'}</button>
        </div>
      )}
      <div className="adm-grid">
        {tile('Accounts', num(accounts.total), `${num(accounts.thisWeek)} new in 7 days, ${num(accounts.verified)} verified`)}
        {tile('Signed in now', num(accounts.signedIn), 'Accounts with an open sign-in on any device')}
        {tile('Videos today', num(videos.today), `${num(videos.thisWeek)} in 7 days, ${num(videos.total)} in all`)}
        {tile('Estimated cost, 7 days', `₹${num(cost.thisWeek)}`, `At ₹${num(cost.perVideo)} a video. ₹${num(cost.total)} in all`)}
        {tile('Credits people still have', num(data.creditsLeft), settings.creditsOn ? 'Credits are on' : 'Credits are switched off', ['settings'])}
        {tile('Accounts with issues', num(accounts.withIssues), `${num(videos.failedThisWeek)} failed videos in 7 days, ${num(videos.stuck)} stuck`, accounts.withIssues ? ['accounts', 'issues'] : null)}
        {tile('Blocked accounts', num(accounts.blocked), 'They can’t sign in', accounts.blocked ? ['accounts', 'blocked'] : null)}
        {tile('Daily limit', settings.dailyLimit === null ? 'None' : num(settings.dailyLimit), `Videos per account per day, ${settings.totalDailyLimit === null ? 'no limit' : num(settings.totalDailyLimit)} for the whole app. New accounts start with ${num(settings.freeCredits)} free ${settings.freeCredits === 1 ? 'credit' : 'credits'}`, ['settings'])}
      </div>
      <div className="adm-card">
        <h2>Videos per day</h2>
        <div className="adm-bars">
          {days.map((d) => (
            <div key={d.day} title={`${day(d.day)}: ${d.videos}`}>
              <span className="adm-dim">{d.videos || ''}</span><i style={{ height: `${(d.videos / top) * 70}%`, opacity: d.videos ? 1 : 0.3 }} />
              <span className="adm-dim">{new Date(d.day).toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
            </div>
          ))}
        </div>
        <div className="adm-dim" style={{ marginTop: 8 }}>Last 14 days, India time. Failed videos are left out.</div>
      </div>
    </>
  );
}

function AccountCodes({ account, onClose, onChanged }) {
  const [state, setState] = useState({ busy: '', error: '' });
  const flip = async (c) => {
    setState({ busy: c.code, error: '' });
    try {
      await api(`/accounts/${encodeURIComponent(account.id)}/codes/${encodeURIComponent(c.code)}`, { method: 'POST', body: { on: c.off } });
      await onChanged();
      setState({ busy: '', error: '' });
    } catch (e) { setState({ busy: '', error: e.message }); }
  };
  return (
    <Dialog title="Invite codes on this account" onClose={onClose}>
      <div className="adm-dim" style={{ fontSize: 13 }}>{account.email} has {account.credits} {account.credits === 1 ? 'credit' : 'credits'}. Switching a code off takes back what is left of its credits. Switching it on gives them back.</div>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {account.codes.map((c, i) => (
          <div key={c.code} className="adm-row" style={{ justifyContent: 'space-between', padding: '10px 0', borderTop: i ? '1px solid var(--cc-line-1)' : 'none' }}>
            <div><div className="adm-mono">{c.code}</div><div className="adm-dim">{c.credits} {c.credits === 1 ? 'credit' : 'credits'}, added {day(c.at)}</div></div>
            <button type="button" role="switch" aria-checked={!c.off} aria-label={`${c.code} on this account`} className="adm-switch" disabled={Boolean(state.busy)} onClick={() => flip(c)}><i /><span>{c.off ? 'Off' : 'On'}</span></button>
          </div>
        ))}
      </div>
      <Message error={state.error} />
      <div className="adm-row" style={{ justifyContent: 'flex-end' }}><button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={onClose}>Done</button></div>
    </Dialog>
  );
}

function Accounts({ startFilter }) {
  const { data, error, loading, reload } = useLoad('/accounts');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(startFilter || 'all');
  const [shown, setShown] = useState(100);
  const [open, setOpen] = useState(null); // { type: 'block' | 'credits', account }
  const [form, setForm] = useState({ value: '', note: '', busy: false, error: '' });
  const [ok, setOk] = useState('');
  const close = useCallback(() => setOpen(null), []);
  const start = (type, account) => { setForm({ value: type === 'credits' ? '1' : '', note: '', busy: false, error: '' }); setOk(''); setOpen({ type, account }); };
  const list = useMemo(() => {
    const tests = { all: () => true, issues: (a) => a.hasIssue, blocked: (a) => a.blocked, signedin: (a) => a.lastSignIn, unverified: (a) => !a.emailVerified, active: (a) => a.videos > 0 };
    const words = q.trim().toLowerCase();
    return ((data && data.accounts) || []).filter((a) => tests[filter](a) && (!words || `${a.email} ${a.name}`.toLowerCase().includes(words)));
  }, [data, q, filter]);
  const act = async (path, body, done) => {
    setForm((f) => ({ ...f, busy: true, error: '' }));
    try { await api(path, { method: 'POST', body }); setOpen(null); setOk(done); reload(); } catch (e) { setForm((f) => ({ ...f, busy: false, error: e.message })); }
  };
  const submit = (e) => {
    e.preventDefault();
    const { type, account } = open;
    if (type === 'block') act(`/accounts/${encodeURIComponent(account.id)}/block`, { reason: form.note }, `${account.email} is blocked and signed out.`);
    else if (type === 'unblock') act(`/accounts/${encodeURIComponent(account.id)}/unblock`, {}, `${account.email} can sign in again.`);
    else act(`/accounts/${encodeURIComponent(account.id)}/credits`, { amount: Number(form.value), note: form.note }, `${form.value} added to ${account.email}.`);
  };
  return (
    <>
      <Head title="Accounts" note={data ? `${num(list.length)} of ${num(data.accounts.length)}` : ''} loading={loading} onReload={reload} />
      <div className="adm-row">
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 360 }}>
          <Search size={14} aria-hidden="true" style={{ position: 'absolute', left: 12, top: 11, color: 'var(--cc-text-3)' }} />
          <input className="adm-field" style={{ width: '100%', paddingLeft: 34, boxSizing: 'border-box' }} type="search" placeholder="Name or email" aria-label="Search accounts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Choice label="Show" value={filter} onChange={setFilter} options={[['all', 'All accounts'], ['issues', 'With issues'], ['signedin', 'Signed in now'], ['active', 'Made a video'], ['unverified', 'Email not verified'], ['blocked', 'Blocked']]} />
      </div>
      <Message error={error} ok={ok} />
      {data && (
        <div className="adm-card adm-table">
          <table>
            <thead><tr><th>Account</th><th>Joined</th><th>Last sign-in</th><th className="n">Businesses</th><th className="n">Projects</th><th className="n">Videos</th><th className="n">Failed</th><th className="n">Credits</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.slice(0, shown).map((a) => (
                <tr key={a.id}>
                  <td><div style={{ fontWeight: 500 }}>{a.name || a.email}</div>{a.name && <div className="adm-dim">{a.email}</div>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{day(a.createdAt)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{a.lastSignIn ? when(a.lastSignIn) : 'Signed out'}</td>
                  <td className="n">{a.businesses}</td><td className="n">{a.projects}</td><td className="n">{a.videos}</td><td className="n">{a.failed}</td><td className="n">{a.credits}</td>
                  <td>
                    {a.blocked ? <span className="adm-tag bad" title={a.blocked.why}><Ban size={13} aria-hidden="true" />Blocked</span>
                      : a.stuck ? <span className="adm-tag warn"><AlertTriangle size={13} aria-hidden="true" />{a.stuck} stuck</span>
                        : a.failedThisWeek ? <span className="adm-tag warn"><AlertTriangle size={13} aria-hidden="true" />{a.failedThisWeek} failed this week</span>
                          : !a.emailVerified ? <span className="adm-tag">Email not verified</span>
                            : <span className="adm-tag ok"><Check size={13} aria-hidden="true" />{a.isAdmin ? 'Admin' : 'Fine'}</span>}
                  </td>
                  <td>
                    <div className="adm-row" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      {a.codes.length > 0 && <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => start('codes', a)}>{a.codes.length} {a.codes.length === 1 ? 'code' : 'codes'}</button>}
                      <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => start('credits', a)}>Give credits</button>
                      {a.blocked ? <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => start('unblock', a)}>Unblock</button>
                        : <button type="button" className="cc-btn cc-btn--danger cc-btn--sm" disabled={a.isAdmin} onClick={() => start('block', a)}>Block</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={10} className="adm-dim">No accounts match.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {list.length > shown && <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" style={{ alignSelf: 'center' }} onClick={() => setShown(shown + 100)}>Show more</button>}
      {open && open.type === 'codes' && <AccountCodes account={(data.accounts.find((a) => a.id === open.account.id)) || open.account} onClose={close} onChanged={reload} />}
      {open && open.type !== 'codes' && (
        <Dialog title={open.type === 'credits' ? 'Give credits' : open.type === 'block' ? 'Block this account?' : 'Unblock this account?'} onClose={close}>
          <form onSubmit={submit} style={{ display: 'contents' }}>
            <div className="adm-dim" style={{ fontSize: 13 }}>
              {open.type === 'block' ? `${open.account.email} will be signed out everywhere and can't sign in until you unblock them. Their projects are kept.`
                : open.type === 'unblock' ? `${open.account.email} will be able to sign in again.` : `For ${open.account.email}, who has ${open.account.credits} now.`}
            </div>
            {open.type === 'credits' && <label className="adm-label">Credits<input className="adm-field" type="number" min="1" max="1000" required autoFocus value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></label>}
            {open.type !== 'unblock' && <label className="adm-label">{open.type === 'block' ? 'Reason (only admins see it)' : 'Note (the user sees it in their history)'}<input className="adm-field" maxLength={200} autoFocus={open.type === 'block'} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>}
            <Message error={form.error} />
            <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={close}>Cancel</button>
              <button type="submit" className={`cc-btn cc-btn--sm ${open.type === 'block' ? 'cc-btn--danger' : 'cc-btn--primary'}`} disabled={form.busy}>{form.busy ? 'Saving…' : open.type === 'credits' ? 'Give credits' : open.type === 'block' ? 'Block' : 'Unblock'}</button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

const DEFAULT_MESSAGE = `Hi {name},

We're testing CleverCut, a tool that turns a short brief into a video ad for your business. We'd love you to try it and tell us what you think.`;
const fill = (message, name) => message.replace(/\{name\}/g, name || 'there');
const inviteText = (i, message) => `${fill(message, i.name)}\n\n${i.link}\n\nYour invite code: ${i.code}`;
// 98765 43210 → 919876543210: WhatsApp needs the country code; ten digits are taken as Indian
const phoneOf = (v) => { const d = String(v).replace(/\D/g, '').replace(/^0+/, ''); return d.length === 10 ? `91${d}` : d.length > 10 && d.length <= 15 ? d : ''; };

function Invite() {
  const { data: overview } = useLoad('/overview');
  const [channel, setChannel] = useState('whatsapp');
  const [form, setForm] = useState({ name: '', phone: '', emails: '', credits: '1', expires: '', message: DEFAULT_MESSAGE });
  const [status, setStatus] = useState({ busy: false, error: '', ok: '' });
  const [made, setMade] = useState([]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const settings = overview && overview.settings;
  const emails = form.emails.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(.*?)<([^>]+)>$/);
    return m ? { name: m[1].replace(/"/g, '').trim(), to: m[2].trim() } : { name: '', to: line };
  });
  const invite = async (body) => {
    const { invites } = await api('/invites', { method: 'POST', body: { credits: Number(form.credits), expires: form.expires, message: form.message, ...body } });
    setMade((old) => [...invites.map((i) => ({ ...i, message: form.message })), ...old]);
    return invites;
  };
  const copy = async (value, what) => {
    try { await navigator.clipboard.writeText(value); setStatus({ busy: false, error: '', ok: `${what} copied.` }); } catch { setStatus({ busy: false, error: 'Copying is blocked in this browser. Select the text and copy it by hand.', ok: '' }); }
  };
  const submit = async (e) => {
    e.preventDefault();
    const phone = channel === 'whatsapp' ? phoneOf(form.phone) : '';
    if (channel === 'whatsapp' && form.phone.trim() && !phone) { setStatus({ busy: false, error: 'Check the phone number. Add the country code if it is outside India.', ok: '' }); return; }
    // opened now, while the click still counts, or the browser blocks it as a pop-up
    const tab = channel === 'whatsapp' ? window.open('', '_blank') : null;
    setStatus({ busy: true, error: '', ok: '' });
    try {
      if (channel === 'email') {
        const invites = await invite({ channel: 'email', people: emails });
        const failed = invites.filter((i) => !i.sent).length;
        setStatus({ busy: false, ok: failed ? '' : `${invites.length} ${invites.length === 1 ? 'invite' : 'invites'} sent.`, error: failed ? `${failed} of ${invites.length} could not be emailed. Their codes are below: send those another way.` : '' });
        if (!failed) setForm((f) => ({ ...f, emails: '' }));
      } else {
        const [i] = await invite({ channel: 'link', people: [{ name: form.name, to: phone ? `+${phone}` : '' }] });
        if (channel === 'whatsapp') {
          const url = `https://wa.me/${phone}?text=${encodeURIComponent(inviteText(i, form.message))}`;
          if (tab) { tab.opener = null; tab.location.href = url; }
          setStatus({ busy: false, error: '', ok: tab ? 'WhatsApp is open with the message. Press send there.' : 'Your browser blocked the new tab. Use the WhatsApp button below.' });
        } else if (navigator.share) {
          await navigator.share({ text: inviteText(i, form.message) }).catch(() => {});
          setStatus({ busy: false, error: '', ok: 'Invite ready. You can also copy it below.' });
        } else await copy(inviteText(i, form.message), 'Invite');
        setForm((f) => ({ ...f, name: '', phone: '' }));
      }
    } catch (err) { if (tab) tab.close(); setStatus({ busy: false, error: err.message, ok: '' }); }
  };
  return (
    <>
      <Head title="Invite people" note="Everyone gets their own code. Their link adds the credits when they sign up." loading={false} onReload={() => setMade([])} hideReload />
      {settings && !settings.setupDone ? <div className="adm-card">The database is not ready yet. See the Overview.</div> : (
        <>
          {settings && !settings.creditsOn && <div className="adm-card adm-tag warn" style={{ whiteSpace: 'normal' }}><AlertTriangle size={14} aria-hidden="true" />Credits are switched off, so invite codes can’t be used yet. Turn them on under Settings before you invite people.</div>}
          <form className="adm-card" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="adm-row" role="group" aria-label="Send by">
              {[['whatsapp', 'WhatsApp', MessageCircle], ['email', 'Email', Mail], ['link', 'Link', Share2]].map(([id, label, Icon]) => (
                <button key={id} type="button" className="adm-tab" aria-pressed={channel === id} onClick={() => { setChannel(id); setStatus({ busy: false, error: '', ok: '' }); }}><Icon size={15} aria-hidden="true" />{label}</button>
              ))}
            </div>
            <div className="adm-grid" style={{ alignItems: 'end' }}>
              {channel !== 'email' && <label className="adm-label">Name (optional)<input className="adm-field" maxLength={80} value={form.name} onChange={set('name')} /></label>}
              {channel === 'whatsapp' && <label className="adm-label">Phone (optional)<input className="adm-field" type="tel" placeholder="Or pick the chat in WhatsApp" value={form.phone} onChange={set('phone')} /></label>}
              <label className="adm-label">Free credits each<input className="adm-field" type="number" min="1" max="1000" required value={form.credits} onChange={set('credits')} /></label>
              <label className="adm-label">Last day to use it (optional)<input className="adm-field" type="date" value={form.expires} onChange={set('expires')} /></label>
            </div>
            {channel === 'email' && <label className="adm-label">Email addresses, one per line (up to 50)<textarea className="adm-field" rows={4} required placeholder={'asha@example.com\nRavi Kumar <ravi@example.com>'} value={form.emails} onChange={set('emails')} style={{ height: 'auto', padding: 12, resize: 'vertical' }} /></label>}
            <label className="adm-label">Message ({'{name}'} becomes their name; the link and code are added for you)<textarea className="adm-field" rows={5} maxLength={1500} required value={form.message} onChange={set('message')} style={{ height: 'auto', padding: 12, resize: 'vertical', lineHeight: 1.5 }} /></label>
            <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm" disabled={status.busy || (channel === 'email' && !emails.length)}>
                <Send size={13} aria-hidden="true" /><span>{status.busy ? 'Working…' : channel === 'whatsapp' ? 'Open WhatsApp' : channel === 'link' ? 'Make invite' : `Send ${emails.length || ''} ${emails.length === 1 ? 'invite' : 'invites'}`}</span>
              </button>
            </div>
          </form>
          <Message error={status.error} ok={status.ok} />
          {made.length > 0 && (
            <div className="adm-card adm-table"><table>
              <thead><tr><th>For</th><th>Code</th><th>Status</th><th /></tr></thead>
              <tbody>
                {made.map((i) => (
                  <tr key={i.code}>
                    <td>{i.name || i.to || 'Anyone'}{i.name && i.to && <div className="adm-dim">{i.to}</div>}</td><td className="adm-mono" style={{ whiteSpace: 'nowrap' }}>{i.code}</td>
                    <td>{i.sent ? <span className="adm-tag ok"><Check size={13} aria-hidden="true" />Emailed</span> : <span className="adm-tag">Ready to share</span>}</td>
                    <td><div className="adm-row" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      <a className="cc-btn cc-btn--secondary cc-btn--sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${phoneOf(i.to)}?text=${encodeURIComponent(inviteText(i, i.message))}`}>WhatsApp</a>
                      <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => copy(inviteText(i, i.message), 'Invite')}>Copy</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          <div className="adm-dim">See who has joined, or stop an unused invite, under Invite codes.</div>
        </>
      )}
    </>
  );
}

function Videos() {
  const { data, error, loading, reload } = useLoad('/videos');
  const [filter, setFilter] = useState('all');
  const list = ((data && data.videos) || []).filter((v) => filter === 'all' || v.state === filter);
  return (
    <>
      <Head title="Videos" note={data ? `${num(list.length)} shown, from the latest 500` : ''} loading={loading} onReload={reload}>
        <Choice label="Show" value={filter} onChange={setFilter} options={[['all', 'All videos'], ['ready', 'Ready'], ['making', 'Being made'], ['failed', 'Failed'], ['stuck', 'Stuck']]} />
      </Head>
      <Message error={error} />
      {data && (
        <div className="adm-card adm-table"><table>
          <thead><tr><th>Started</th><th>Account</th><th>Status</th><th>Render ID</th></tr></thead>
          <tbody>
            {list.map((v) => <tr key={v.runId}><td style={{ whiteSpace: 'nowrap' }}>{when(v.createdAt)}</td><td>{v.email || 'Deleted account'}</td><td><State state={v.state} /></td><td className="adm-mono adm-dim">{v.runId}</td></tr>)}
            {!list.length && <tr><td colSpan={4} className="adm-dim">No videos here.</td></tr>}
          </tbody>
        </table></div>
      )}
    </>
  );
}

const codeState = (c) => (!c.active ? 'stopped' : c.used >= c.maxUses ? 'used' : c.expiresAt && new Date(c.expiresAt) <= new Date() ? 'expired' : 'open');
const CODE_STATES = { open: ['ok', 'Can be used'], used: ['', 'Used up'], stopped: ['bad', 'Stopped'], expired: ['warn', 'Expired'] };

function Codes() {
  const { data, error, loading, reload } = useLoad('/codes');
  const [form, setForm] = useState({ howMany: '100', credits: '1', maxUses: '1', expires: '', note: 'Soft launch' });
  const [status, setStatus] = useState({ busy: false, error: '', ok: '' });
  const [filter, setFilter] = useState('open');
  const codes = (data && data.codes) || [];
  const list = codes.filter((c) => filter === 'all' || codeState(c) === filter);
  const most = Number(form.howMany) * Number(form.credits) * Number(form.maxUses);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const make = async (e) => {
    e.preventDefault();
    setStatus({ busy: true, error: '', ok: '' });
    try {
      const { codes: made } = await api('/codes', { method: 'POST', body: { ...form, howMany: Number(form.howMany), credits: Number(form.credits), maxUses: Number(form.maxUses) } });
      setStatus({ busy: false, error: '', ok: `${made.length} ${made.length === 1 ? 'code' : 'codes'} made.` });
      setFilter('open');
      reload();
    } catch (err) { setStatus({ busy: false, error: err.message, ok: '' }); }
  };
  const toggle = async (c) => {
    setStatus({ busy: true, error: '', ok: '' });
    try { await api(`/codes/${encodeURIComponent(c.code)}/active`, { method: 'POST', body: { active: !c.active } }); setStatus({ busy: false, error: '', ok: `${c.code} is ${c.active ? 'stopped' : 'active again'}.` }); reload(); } catch (err) { setStatus({ busy: false, error: err.message, ok: '' }); }
  };
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setStatus({ busy: false, error: '', ok: `${what} copied.` }); } catch { setStatus({ busy: false, error: 'Copying is blocked in this browser. Use Download instead.', ok: '' }); }
  };
  const download = () => {
    // a leading ' keeps a spreadsheet from running a note as a formula
    const cell = (v) => `"${String(v == null ? '' : v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = [['Code', 'Credits', 'Used', 'Uses allowed', 'Status', 'Ends', 'Note', 'Sent to', 'Used by'], ...list.map((c) => [c.code, c.credits, c.used, c.maxUses, CODE_STATES[codeState(c)][1], c.expiresAt ? day(c.expiresAt) : '', c.note, c.sentTo, c.usedBy.map((u) => u.email).join(', ')])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
    a.download = 'clevercut-invite-codes.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <>
      <Head title="Invite codes" note="Anyone with a code can use it, so share them one by one." loading={loading} onReload={reload} />
      {data && data.setupNeeded ? <div className="adm-card">The database is not ready yet. See the Overview.</div> : (
        <>
          <form className="adm-card" onSubmit={make} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2>Make codes</h2>
            <div className="adm-grid" style={{ alignItems: 'end' }}>
              <label className="adm-label">How many codes<input className="adm-field" type="number" min="1" max="1000" required value={form.howMany} onChange={set('howMany')} /></label>
              <label className="adm-label">Credits per code<input className="adm-field" type="number" min="1" max="1000" required value={form.credits} onChange={set('credits')} /></label>
              <label className="adm-label">People per code<input className="adm-field" type="number" min="1" max="100000" required value={form.maxUses} onChange={set('maxUses')} /></label>
              <label className="adm-label">Last day (optional)<input className="adm-field" type="date" value={form.expires} onChange={set('expires')} /></label>
              <label className="adm-label">Note<input className="adm-field" maxLength={200} value={form.note} onChange={set('note')} /></label>
            </div>
            <div className="adm-row" style={{ justifyContent: 'space-between' }}>
              <span className="adm-dim">{most > 0 ? `If every code is used: ${num(most)} ${most === 1 ? 'credit' : 'credits'}.` : ''}</span>
              <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm" disabled={status.busy}>{status.busy ? 'Working…' : 'Make codes'}</button>
            </div>
          </form>
          <Message error={error || status.error} ok={status.ok} />
          <div className="adm-row" style={{ justifyContent: 'space-between' }}>
            <div className="adm-row"><Choice label="Show" value={filter} onChange={setFilter} options={[['open', 'Can be used'], ['used', 'Used up'], ['stopped', 'Stopped'], ['expired', 'Expired'], ['all', 'All codes']]} /><span className="adm-dim">{num(list.length)} of {num(codes.length)}</span></div>
            <div className="adm-row">
              <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" disabled={!list.length} onClick={() => copy(list.map((c) => c.code).join('\n'), `${list.length} codes`)}><Copy size={13} aria-hidden="true" /><span>Copy these</span></button>
              <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" disabled={!list.length} onClick={download}><Download size={13} aria-hidden="true" /><span>Download</span></button>
            </div>
          </div>
          {data && (
            <div className="adm-card adm-table"><table>
              <thead><tr><th>Code</th><th className="n">Credits</th><th className="n">Used</th><th>Status</th><th>Last day</th><th>Note</th><th>Sent to</th><th>Used by</th><th /></tr></thead>
              <tbody>
                {list.map((c) => {
                  const [tone, label] = CODE_STATES[codeState(c)];
                  return (
                    <tr key={c.code}>
                      <td><button type="button" className="adm-mono" title="Copy this code" onClick={() => copy(c.code, c.code)} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', fontFamily: 'var(--cc-font-mono)', cursor: 'copy', whiteSpace: 'nowrap' }}>{c.code}</button></td>
                      <td className="n">{c.credits}</td><td className="n">{c.used} of {num(c.maxUses)}</td><td><span className={`adm-tag ${tone}`}>{label}</span></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{day(c.expiresAt)}</td><td>{c.note}</td><td className="adm-dim">{c.sentTo}</td>
                      <td className="adm-dim" title={c.usedBy.map((u) => u.email).join(', ')}>{c.usedBy.slice(0, 2).map((u) => u.email || 'Deleted account').join(', ')}{c.usedBy.length > 2 ? ` and ${c.usedBy.length - 2} more` : ''}</td>
                      <td style={{ textAlign: 'right' }}><button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" disabled={status.busy} onClick={() => toggle(c)}>{c.active ? 'Stop' : 'Activate'}</button></td>
                    </tr>
                  );
                })}
                {!list.length && <tr><td colSpan={9} className="adm-dim">{codes.length ? 'No codes here.' : 'No codes yet. Make some above.'}</td></tr>}
              </tbody>
            </table></div>
          )}
        </>
      )}
    </>
  );
}

function Feedback() {
  const { data, error, loading, reload } = useLoad('/feedback');
  return (
    <>
      <Head title="Feedback" note="The latest 100 messages sent from the app." loading={loading} onReload={reload} />
      <Message error={error} />
      {data && data.feedback.map((f) => (
        <div className="adm-card" key={f.id}>
          <div className="adm-row adm-dim" style={{ justifyContent: 'space-between' }}><span>{f.email} · {f.category}</span><span>{when(f.createdAt)}</span></div>
          <div style={{ marginTop: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.5 }}>{f.message}</div>
        </div>
      ))}
      {data && !data.feedback.length && <div className="adm-dim">No feedback yet.</div>}
    </>
  );
}

function Switch({ on, onChange, label, note, disabled }) {
  return (
    <div className="adm-row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
      <div><div style={{ fontWeight: 500 }}>{label}</div><div className="adm-dim">{note}</div></div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="adm-switch" disabled={disabled} onClick={() => onChange(!on)}><i /><span>{on ? 'On' : 'Off'}</span></button>
    </div>
  );
}

function SettingsPage() {
  const { data, error, loading, reload } = useLoad('/settings');
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState({ busy: false, error: '', ok: '' });
  const toForm = (s) => ({ ...s, prices: { ...s.prices }, unlimitedEmails: s.unlimitedEmails.join('\n') });
  useEffect(() => { if (data) setForm(toForm(data.settings)); }, [data]);
  const locked = !data || !data.canChange || data.setupNeeded || status.busy;
  const change = (part) => { setForm((f) => ({ ...f, ...part })); setStatus({ busy: false, error: '', ok: '' }); };
  const dirty = Boolean(form && data && JSON.stringify(form) !== JSON.stringify(toForm(data.settings)));
  const save = async (e) => {
    e.preventDefault();
    setStatus({ busy: true, error: '', ok: '' });
    try {
      await api('/settings', { method: 'POST', body: { ...form, unlimitedEmails: form.unlimitedEmails.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) } });
      setStatus({ busy: false, error: '', ok: 'Saved. It works from now on.' });
      reload();
    } catch (err) { setStatus({ busy: false, error: err.message, ok: '' }); }
  };
  const field = (key, label, min, max, none) => <label className="adm-label">{label}<input className="adm-field" type="number" required={!none} placeholder={none ? 'No limit' : undefined} min={min} max={max} disabled={locked} value={form[key] ?? ''} onChange={(e) => change({ [key]: e.target.value })} /></label>;
  return (
    <>
      <Head title="Settings" note="Changes work straight away. No need to open Render." loading={loading} onReload={reload} />
      {data && data.setupNeeded && <div className="adm-card">The database is not ready yet. See the Overview.</div>}
      {data && !data.canChange && <div className="adm-dim">Only a main admin can change these.</div>}
      <Message error={error} />
      {form && (
        <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 760 }}>
          <div className="adm-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2>Videos</h2>
            <Switch label="Pause all videos" note="Nobody can start a new video, your team included. Videos already being made will finish." on={form.videosPaused} disabled={locked} onChange={(v) => change({ videosPaused: v })} />
            <div className="adm-grid">{field('dailyLimit', 'Videos per person per day', 0, 1000, true)}{field('totalDailyLimit', 'Videos per day for the whole app', 0, 100000, true)}{field('costPerVideo', 'What one video costs you (₹)', 1, 100000)}</div>
            <div className="adm-dim">Leave a limit empty for no limit. {String(form.totalDailyLimit ?? '').trim() ? `At most ₹${num(Number(form.totalDailyLimit) * Number(form.costPerVideo))} a day, plus anything people on the no-limit list make.` : 'There is no cap on what videos can cost in a day.'} Days start at midnight, India time. The cost is only for estimates.</div>
          </div>
          <div className="adm-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2>Credits</h2>
            <Switch label="Use credits" note="On: people need credits to make videos, and invite codes work." on={form.creditsOn} disabled={locked} onChange={(v) => change({ creditsOn: v })} />
            <div className="adm-grid">
              {field('freeCredits', 'Free credits for new accounts', 0, 1000)}
              {[15, 20, 30].map((s) => <label className="adm-label" key={s}>Credits for {s} seconds<input className="adm-field" type="number" required min={1} max={100} disabled={locked} value={form.prices[s]} onChange={(e) => change({ prices: { ...form.prices, [s]: e.target.value } })} /></label>)}
            </div>
          </div>
          <div className="adm-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2>People with no limit</h2>
            <label className="adm-label">One email per line. Use @company.com for everyone at a company.<textarea className="adm-field" rows={3} disabled={locked} value={form.unlimitedEmails} onChange={(e) => change({ unlimitedEmails: e.target.value })} style={{ height: 'auto', padding: 12, resize: 'vertical' }} /></label>
            <div className="adm-dim">They need no credits and skip the daily limits.</div>
          </div>
          <Message error={status.error} ok={status.ok} />
          {data.canChange && <div className="adm-row"><button type="submit" className="cc-btn cc-btn--primary" disabled={locked || !dirty}>{status.busy ? 'Saving…' : 'Save changes'}</button>{dirty && <button type="button" className="cc-btn cc-btn--ghost" onClick={() => change(toForm(data.settings))}>Undo</button>}</div>}
        </form>
      )}
    </>
  );
}

const ADMIN_STATES = { ready: ['ok', 'Can sign in'], unverified: ['warn', 'Email not verified yet'], no_account: ['', 'No CleverCut account yet'] };
function Admins() {
  const { data, error, loading, reload } = useLoad('/admins');
  const [email, setEmail] = useState('');
  const [removing, setRemoving] = useState('');
  const [status, setStatus] = useState({ busy: false, error: '', ok: '' });
  const close = useCallback(() => setRemoving(''), []);
  const send = async (path, who, done) => {
    setStatus({ busy: true, error: '', ok: '' });
    try { await api(path, { method: 'POST', body: { email: who } }); setStatus({ busy: false, error: '', ok: done }); setEmail(''); reload(); } catch (e) { setStatus({ busy: false, error: e.message, ok: '' }); }
    setRemoving('');
  };
  return (
    <>
      <Head title="Admins" note="People who can open this page. They sign in with their own CleverCut account." loading={loading} onReload={reload} />
      {data && data.setupNeeded && <div className="adm-card">The database is not ready yet. See the Overview.</div>}
      {data && data.canChange && !data.setupNeeded && (
        <form className="adm-card" onSubmit={(e) => { e.preventDefault(); send('/admins', email.trim(), `${email.trim()} is now an admin.`); }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="adm-row" style={{ alignItems: 'end' }}>
            <label className="adm-label" style={{ flex: '1 1 240px', maxWidth: 420 }}>Email<input className="adm-field" type="email" required maxLength={200} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm" disabled={status.busy}>{status.busy ? 'Saving…' : 'Give admin access'}</button>
          </div>
          <div className="adm-dim">They will see every account and can block people, give credits and send invites. They can’t change the settings or who is an admin.</div>
        </form>
      )}
      {data && !data.canChange && <div className="adm-dim">Only a main admin can change this list.</div>}
      <Message error={error || status.error} ok={status.ok} />
      {data && (
        <div className="adm-card adm-table"><table>
          <thead><tr><th>Email</th><th>Access</th><th>Status</th><th>Added by</th><th>Added</th><th /></tr></thead>
          <tbody>
            {data.admins.map((a) => (
              <tr key={a.email}>
                <td style={{ fontWeight: 500 }}>{a.email}</td><td>{a.main ? 'Main admin' : 'Admin'}</td><td><span className={`adm-tag ${ADMIN_STATES[a.state][0]}`}>{ADMIN_STATES[a.state][1]}</span></td>
                <td className="adm-dim">{a.main ? 'Server settings' : a.addedBy}</td><td style={{ whiteSpace: 'nowrap' }}>{day(a.at)}</td>
                <td style={{ textAlign: 'right' }}>{data.canChange && !a.main && <button type="button" className="cc-btn cc-btn--danger cc-btn--sm" disabled={status.busy} onClick={() => setRemoving(a.email)}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {removing && (
        <Dialog title="Remove admin access?" onClose={close}>
          <div className="adm-dim" style={{ fontSize: 13 }}>{removing} will not be able to open this page any more. Their CleverCut account stays.</div>
          <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={close}>Cancel</button>
            <button type="button" className="cc-btn cc-btn--danger cc-btn--sm" disabled={status.busy} onClick={() => send('/admins/remove', removing, `${removing} is no longer an admin.`)}>Remove</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Log() {
  const { data, error, loading, reload } = useLoad('/log');
  return (
    <>
      <Head title="Admin log" note="The latest 200 things admins did here." loading={loading} onReload={reload} />
      <Message error={error} />
      {data && (data.setupNeeded ? <div className="adm-card">The database is not ready yet. See the Overview.</div> : (
        <div className="adm-card adm-table"><table>
          <thead><tr><th>When</th><th>Admin</th><th>What</th><th>For</th><th>Details</th></tr></thead>
          <tbody>
            {data.log.map((l, i) => <tr key={`${l.at}-${i}`}><td style={{ whiteSpace: 'nowrap' }}>{when(l.at)}</td><td>{l.by}</td><td style={{ whiteSpace: 'nowrap' }}>{l.action}</td><td>{l.target}</td><td className="adm-dim">{l.detail}</td></tr>)}
            {!data.log.length && <tr><td colSpan={5} className="adm-dim">Nothing yet.</td></tr>}
          </tbody>
        </table></div>
      ))}
    </>
  );
}

const TABS = [['overview', 'Overview', LayoutDashboard], ['accounts', 'Accounts', Users], ['videos', 'Videos', Film], ['invite', 'Invite people', Send], ['codes', 'Invite codes', Ticket], ['feedback', 'Feedback', MessageSquare], ['settings', 'Settings', Cog], ['admins', 'Admins', ShieldCheck], ['log', 'Admin log', History]];

export default function AdminApp() {
  const [access, setAccess] = useState('checking'); // checking | in | error
  const [email, setEmail] = useState('');
  const [tab, setTab] = useState(['overview', null]);
  const check = useCallback(async () => {
    setAccess('checking');
    try {
      setEmail((await api('/overview')).admin.email);
      setAccess('in');
    } catch (e) {
      if (e.status === 401 || e.code === 'NOT_ADMIN') window.location.replace('/');
      else setAccess('error');
    }
  }, []);
  useEffect(() => { document.title = 'CleverCut admin'; check(); }, [check]);
  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${readToken()}` } }).catch(() => {});
    try { localStorage.removeItem(TOKEN); localStorage.removeItem('clevertize_user'); } catch {}
    window.location.replace('/');
  };
  let page;
  if (access === 'checking') page = <div className="adm" style={{ padding: 40 }}><span className="adm-dim">Loading…</span></div>;
  else if (access === 'error') page = <div className="adm" style={{ padding: 40 }}><Message error="The admin page couldn't load. Please try again." /><button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" style={{ marginTop: 14 }} onClick={check}>Try again</button></div>;
  else {
    const View = { overview: Overview, accounts: Accounts, videos: Videos, invite: Invite, codes: Codes, feedback: Feedback, settings: SettingsPage, admins: Admins, log: Log }[tab[0]];
    page = (
      <div className="adm">
        <header className="adm-top">
          <BrandMark size={28} /><strong style={{ fontSize: 15 }}>CleverCut admin</strong><span style={{ flex: 1 }} />
          <span className="adm-dim">{email}</span>
          <a className="cc-btn cc-btn--ghost cc-btn--sm" href="/">Open the app</a>
          <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={signOut}><LogOut size={13} aria-hidden="true" /><span>Sign out</span></button>
        </header>
        <div className="adm-tabs" role="tablist" aria-label="Admin sections">
          {TABS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" className="adm-tab" aria-selected={tab[0] === id} onClick={() => setTab([id, null])}><Icon size={15} aria-hidden="true" />{label}</button>)}
        </div>
        <main className="adm-main"><View key={tab.join('-')} goTo={(id, filter) => setTab([id, filter])} startFilter={tab[1]} /></main>
      </div>
    );
  }
  return <><style>{css}</style>{page}</>;
}
