import React, { useState } from 'react';

export default function CrudPanel() {

  const [token, setToken] = useState('');
  const [content, setContent] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {

    e.preventDefault();

    if (!token.trim() || !content.trim() || busy) return;

    setBusy(true);
    setResult(null);

    try {

      const response = await fetch('/api/crud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          content: content
        })
      });

      const body = await response.json().catch(() => null);

      setResult({
        ok: response.ok,
        status: response.status,
        body: body
      });

      if (response.status === 201) {
        setContent('');
      }

    } catch {

      setResult({
        ok: false,
        status: null,
        body: {
          detail: 'Network connection failed'
        }
      });

    } finally {

      setBusy(false);

    }
  }

  return (
    <section id="db" className="panel glass">

      <header className="panel-head">
        <p className="panel-kicker">Database</p>
        <h2 className="panel-title">Supabase INSERT Test</h2>
        <p className="panel-desc">Insert data into your personal database schema.</p>
      </header>

      <form onSubmit={submit} className="stack">

        <div>
          <label className="field-label" htmlFor="crud-token">CRUD API Token</label>
          <input
            id="crud-token"
            className="field"
            type="password"
            autoComplete="off"
            required
            placeholder="Enter your CRUD token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </div>

        <div>
          <label className="field-label" htmlFor="crud-content">Content</label>
          <textarea
            id="crud-content"
            className="field"
            required
            maxLength={1000}
            rows={4}
            placeholder="Enter test data"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>

        <div className="row">
          <button
            className="btn btn-primary"
            disabled={busy || !token.trim() || !content.trim()}
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Processing...' : 'INSERT'}
          </button>
        </div>

      </form>

      {result && (
        <section className="result">

          <p
            role="status"
            className={`pill ${result.ok ? 'pill-ok' : 'pill-err'}`}
          >
            {result.ok ? 'INSERT PASS' : 'INSERT FAIL'}
            {' - HTTP '}
            {result.status ?? 'Network Error'}
          </p>

          <pre className="code code-block">
            {JSON.stringify(result.body, null, 2)}
          </pre>

        </section>
      )}

    </section>
  );
}
