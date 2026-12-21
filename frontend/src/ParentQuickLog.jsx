// Parent quick log screen (moved here from App.jsx; App.jsx now opens Child Mode). Calls POST /api/v1/children/{childId}/activity-logs
import { useRef, useState } from 'react';
import { newId } from './child/uuid.js'; // crypto.randomUUID() is missing over plain http on a LAN address (#11 item 4)
import './child/child.css'; // same colours and font as Child Mode (styles.css uses its variables)

const DEMO_CHILD_ID = '11111111-1111-4111-8111-111111111111';
const DEMO_USERS = [
  { label: 'Parent (linked to the child)', token: 'demo-parent-token' },
  { label: 'Therapist (not allowed to log)', token: 'demo-therapist-token' },
  { label: 'Other parent (not linked)', token: 'demo-other-parent-token' },
  { label: 'Not signed in', token: '' },
];
const OCCURRENCE = [['happened', 'We did it'], ['tried_and_stopped', 'Tried, then stopped'], ['not_today', 'Not today'], ['no_opportunity', 'No opportunity']];
const PARTICIPATION = [['independent', 'On their own'], ['with_help', 'With help'], ['not_observed', "Didn't see"], ['child_declined', 'Child declined']];
const COMFORT = [['comfortable', 'Comfortable'], ['mixed', 'Mixed'], ['distressed', 'Distressed'], ['not_sure', 'Not sure']];
const CONTEXT = [['typical_day', 'Typical day'], ['tired', 'Tired'], ['routine_change', 'Change in routine'], ['noisy_environment', 'Noisy place'], ['other', 'Other']];

// Same rule as the backend: if nothing happened, participation can't be independent / with_help.
const NOTHING_HAPPENED = ['not_today', 'no_opportunity'];
const NEEDS_ACTIVITY = ['independent', 'with_help'];

function Choice({ legend, options, value, onChange, disabledValues = [] }) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="choices">
        {options.map(([val, label]) => (
          <button key={val} type="button" className={'choice' + (value === val ? ' selected' : '')}
            aria-pressed={value === val} disabled={disabledValues.includes(val)}
            onClick={() => onChange(value === val ? null : val)}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function ParentQuickLog() {
  const [token, setToken] = useState(DEMO_USERS[0].token);
  const [occurrence, setOccurrence] = useState(null);
  const [participation, setParticipation] = useState(null);
  const [comfort, setComfort] = useState(null);
  const [context, setContext] = useState([]);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // client_id rule: a retry of the SAME form keeps the same id (the server saves it once).
  // If the form was changed since the last try, it is a different log, so it gets a new id.
  const clientId = useRef(newId());
  const lastTry = useRef(null); // the form content of the last try that has no confirmed answer yet

  function pickOccurrence(value) {
    setOccurrence(value);
    if (NOTHING_HAPPENED.includes(value) && NEEDS_ACTIVITY.includes(participation)) setParticipation(null);
  }

  async function submit(e) {
    e.preventDefault();
    if (!occurrence) return;
    setBusy(true);
    const fields = {
      occurrence, participation, comfort, context,
      not_today_reason: occurrence === 'not_today' && reason.trim() ? reason.trim() : null,
      note: note.trim() || null,
    };
    const content = JSON.stringify(fields);
    if (lastTry.current !== null && lastTry.current !== content) clientId.current = newId(); // edited after a try
    lastTry.current = content;
    const body = { ...fields, client_id: clientId.current };
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/v1/children/${DEMO_CHILD_ID}/activity-logs`, { method: 'POST', headers, body: JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      // 409 duplicate_client_id = this exact log was saved before (the answer to an earlier try was lost)
      const saved = res.status === 201 || (res.status === 409 && data?.code === 'duplicate_client_id');
      setResult({ status: res.status, data, saved });
      if (saved) {
        clientId.current = newId();
        lastTry.current = null;
        setOccurrence(null); setParticipation(null); setComfort(null); setContext([]); setReason(''); setNote('');
      }
    } catch {
      setResult({ status: 0, data: { code: 'network_error', message: 'Could not reach the server. Is the backend running?' } });
    } finally {
      setBusy(false);
    }
  }

  const blocked = NOTHING_HAPPENED.includes(occurrence) ? NEEDS_ACTIVITY : [];

  return (
    <main className="page">
      <header className="brand">
        {/* The logo file is public/logo.png. Replace that file with your logo (same name). */}
        <img src="/logo.png" alt="G-NOVA logo" className="brand-logo" />
        <div>
          <h1>G-NOVA Home</h1>
          <p className="subtitle">Parent quick log. Demo with synthetic data only.</p>
        </div>
        {/* back to the main screen (Child Mode). Going in needs no PIN; only leaving Child Mode does */}
        <a href="#/" className="back-link">&larr; Back to Child Mode</a>
      </header>
      <form onSubmit={submit} className="card">
        <label className="field">
          <span className="label">Demo user</span>
          <select value={token} onChange={(e) => setToken(e.target.value)}>
            {DEMO_USERS.map((u) => <option key={u.label} value={u.token}>{u.label}</option>)}
          </select>
        </label>

        <Choice legend="What happened?" options={OCCURRENCE} value={occurrence} onChange={pickOccurrence} />
        {occurrence === 'not_today' && (
          <label className="field">
            <span className="label">Reason (optional)</span>
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="For example: rushed morning" />
            <span className="hint">"Not today" is a valid answer. Nothing is marked as failed.</span>
          </label>
        )}
        <Choice legend="Child participation" options={PARTICIPATION} value={participation} onChange={setParticipation} disabledValues={blocked} />
        <Choice legend="Comfort" options={COMFORT} value={comfort} onChange={setComfort} />

        <fieldset className="field">
          <legend>Context</legend>
          <div className="choices">
            {CONTEXT.map(([val, label]) => (
              <button key={val} type="button" className={'choice' + (context.includes(val) ? ' selected' : '')}
                aria-pressed={context.includes(val)}
                onClick={() => setContext((c) => (c.includes(val) ? c.filter((x) => x !== val) : [...c, val]))}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span className="label">One optional sentence</span>
          <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)}
            placeholder="What helped, what was difficult, or what the child communicated" />
        </label>

        <button type="submit" className="submit" disabled={!occurrence || busy}>{busy ? 'Saving...' : 'Save log'}</button>

        {result && (
          <div className={'result ' + (result.saved ? 'ok' : 'error')} role="status">
            <strong>
              {result.status === 201 ? 'Saved' : result.saved ? 'Already saved' : `Error ${result.status || ''}`}
              {result.data?.code ? ` (${result.data.code})` : ''}
            </strong>
            {result.saved && result.status === 409 && <p>This log reached the server on an earlier try, so it is saved once.</p>}
            {!result.saved && <p>{result.data?.message}</p>}
            <pre>{JSON.stringify(result.data, null, 2)}</pre>
          </div>
        )}
      </form>
    </main>
  );
}
