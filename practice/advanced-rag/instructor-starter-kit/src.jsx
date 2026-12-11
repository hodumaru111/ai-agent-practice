import CrudPanel from './CrudPanel.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

// Turns a fetch outcome into one of: network failure, HTTP response with JSON body, HTTP response without JSON body.
async function callQuery(question, live, token) {
  let response;
  try {
    response = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(live ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ question, live }),
    });
  } catch {
    return { kind: 'network', status: null, body: null };
  }
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return {
    kind: body !== null && typeof body === 'object' ? 'json' : 'non-json',
    status: response.status,
    ok: response.ok,
    traceId: response.headers.get('X-Trace-Id'),
    body,
  };
}

function statusLine(result) {
  if (result.kind === 'network') return '네트워크 오류 — 서버에 연결하지 못했습니다 (HTTP 응답 없음)';
  const label = result.ok ? '성공' : '오류';
  const suffix = result.kind === 'non-json' ? ' · JSON이 아닌 응답 (프록시/플랫폼 오류 가능)' : '';
  return `HTTP ${result.status} · ${label}${suffix}`;
}

async function asJson(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { kind: body !== null ? 'json' : 'non-json', status: response.status, ok: response.ok, body };
}

// Gate C: one PDF per request. Mock mode sends the PDF in the request body; supabase mode (C-3) asks the API for a
// one-time upload ticket, uploads the PDF straight to the private Storage bucket through the signed URL (the PDF never
// passes through the API function), then asks the API to verify and process it. The ticket secret and signed URL stay
// in this function's memory only and are never displayed.
async function registerPdf(file, token) {
  const auth = { Authorization: 'Bearer ' + token };
  try {
    const policy = await asJson(await fetch('/api/documents/policy'));
    if (policy.body?.upload !== 'signed-url') {
      return await asJson(await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', 'X-Filename': encodeURIComponent(file.name), ...auth },
        body: file,
      }));
    }
    const ticket = await asJson(await fetch('/api/documents/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ filename: file.name, size: file.size }),
    }));
    if (ticket.status !== 201) return ticket;
    const put = await fetch(ticket.body.upload_url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file });
    if (!put.ok) return { kind: 'storage', status: put.status, ok: false, body: { status: 'UPLOAD_FAILED', reason: 'STORAGE_HTTP_' + put.status } };
    return await asJson(await fetch(`/api/documents/uploads/${encodeURIComponent(ticket.body.upload_id)}/complete`, {
      method: 'POST',
      headers: { 'X-Upload-Secret': ticket.body.upload_secret, ...auth },
    }));
  } catch {
    return { kind: 'network', status: null, body: null };
  }
}

// ---- presentation helpers (no effect on API behavior) ----

// Pointer-following specular highlight for buttons and glass surfaces.
function useSpecularHighlight() {
  useEffect(() => {
    const onMove = (e) => {
      const el = e.target instanceof Element ? e.target.closest('.btn, .glass') : null;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      el.style.setProperty('--my', `${e.clientY - rect.top}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function Switch({ checked, onChange, children, hint }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" className="switch-input" checked={checked} onChange={onChange} />
      <span>
        {children}
        {hint && <span className="switch-hint"> · {hint}</span>}
      </span>
    </label>
  );
}

function PanelHead({ kicker, title, children }) {
  return (
    <header className="panel-head">
      <p className="panel-kicker">{kicker}</p>
      <h2 className="panel-title">{title}</h2>
      {children && <p className="panel-desc">{children}</p>}
    </header>
  );
}

function DocumentRegistration() {
  const [file, setFile] = useState(null);
  const [token, setToken] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      setResult(await registerPdf(file, token));
    } finally {
      setBusy(false);
    }
  }

  const docStatus = result?.body?.status;
  return (
    <section id="pdf" className="panel glass">
      <PanelHead kicker="Documents" title="PDF 등록 (온라인 소량)">
        요청당 PDF 1개. 크기·쪽수 한도를 넘거나 OCR이 필요하면 LOCAL_REQUIRED(로컬 처리 대상)로 안내합니다.
      </PanelHead>
      <form onSubmit={submit} className="stack">
        <div>
          <label className="field-label" htmlFor="pdf-file">PDF 파일</label>
          <input id="pdf-file" className="field file-field" type="file" accept="application/pdf,.pdf"
                 onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="row">
          <input type="password" className="field field-inline" aria-label="PoC token" placeholder="PoC token"
                 value={token} onChange={(e) => setToken(e.target.value)} />
          <button className="btn btn-primary" disabled={busy || !file}>
            {busy && <Spinner />}{busy ? '처리 중' : '등록'}
          </button>
        </div>
      </form>
      {result && (
        <div className="result">
          <p id="doc-status" role="status" data-doc-status={docStatus ?? ''} data-http-status={result.status ?? ''}
             className={`pill ${result.ok && docStatus === 'DONE' ? 'pill-ok' : 'pill-err'}`}>
            {result.kind === 'network' ? '네트워크 오류' : `HTTP ${result.status} · ${docStatus ?? '오류'}`}
            {result.body?.reason ? ` · ${result.body.reason}` : ''}
          </p>
          {result.body !== null && (
            <pre id="doc-body" className="code code-block">{JSON.stringify(result.body, null, 2)}</pre>
          )}
        </div>
      )}
    </section>
  );
}

// ---- Gate D: integrated agent (separate endpoints /api/agent/*; /api/query above is unchanged) ----
async function agentHeaders(live, token, user) {
  if (!live) return { 'X-Agent-User': user || 'instructor' };
  const s = await asJson(await fetch('/api/agent/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ user: user || 'instructor' }),
  }));
  if (!s.ok) throw new Error(`session HTTP ${s.status}`);
  return { 'X-Agent-Session': s.body.session, Authorization: `Bearer ${token}` };
}

async function streamAgent(question, live, headers, onEvent) {
  const r = await fetch('/api/agent/runs/stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ question, live }),
  });
  if (!r.ok || !r.body) return { status: r.status, body: await r.text() };
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const kind = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (kind && data) onEvent(kind, JSON.parse(data));
    }
  }
  return { status: r.status };
}

function AgentPanel() {
  const [question, setQuestion] = useState('');
  const [live, setLive] = useState(false);
  const [token, setToken] = useState('');
  const [user, setUser] = useState('instructor');
  const [nodes, setNodes] = useState([]);
  const [threadId, setThreadId] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hdrs, setHdrs] = useState(null);

  async function run(e) {
    e.preventDefault();
    setBusy(true); setNodes([]); setResult(null); setError(''); setThreadId('');
    try {
      const h = await agentHeaders(live, token, user);
      setHdrs(h);
      const r = await streamAgent(question, live, h, (kind, data) => {
        if (kind === 'start') setThreadId(data.thread_id);
        else if (kind === 'node') setNodes((n) => [...n, data]);
        else if (kind === 'result') setResult(data);
        else setError(`${kind}: ${JSON.stringify(data)}`);
      });
      if (r.status !== 200) setError(`HTTP ${r.status}`);
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy(false);
    }
  }

  async function action(kind) {
    if (!threadId || !hdrs) return;
    const q = live ? '?live=true' : '';
    const r = await asJson(await fetch(`/api/agent/runs/${encodeURIComponent(threadId)}${kind === 'status' ? '' : `/${kind}`}${q}`,
      { method: kind === 'status' ? 'GET' : 'POST', headers: hdrs }));
    if (kind === 'status' || !r.ok) setError(`${kind}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
    else setResult(r.body);
  }

  const synthetic = (result?.materials ?? []).some((m) => m.material === 'synthetic');
  const unclassified = (result?.materials ?? []).some((m) => m.material === 'unclassified');
  return (
    <section id="agent" className="panel glass">
      <PanelHead kicker="Agent" title="Agent 모드 (LangGraph · 근거 검증 · 체크포인트)">
        복합 질문은 하위 질문으로 나뉘어 검색 서브에이전트가 병렬 실행됩니다. 근거 검증을 통과하지 못하면 답변을 보류합니다.
      </PanelHead>
      <form onSubmit={run} className="stack">
        <textarea id="agent-question" className="field" required maxLength={1000} aria-label="Agent 질문"
                  placeholder="예: 안전대 점검 항목과 올바른 착용 방법을 알려주세요"
                  value={question} onChange={(e) => setQuestion(e.target.value)} />
        <div className="row">
          <Switch checked={live} onChange={(e) => setLive(e.target.checked)}>LIVE (승인된 환경만)</Switch>
          <input className="field field-inline" aria-label="사용자" placeholder="사용자" value={user}
                 onChange={(e) => setUser(e.target.value)} />
          {live && (
            <input type="password" className="field field-inline" aria-label="PoC token" placeholder="PoC token"
                   value={token} onChange={(e) => setToken(e.target.value)} />
          )}
        </div>
        <div className="row">
          <button id="agent-run" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner />}{busy ? '실행 중' : 'Agent 실행'}
          </button>
          <button type="button" className="btn btn-glass" disabled={!threadId} onClick={() => action('status')}>상태</button>
          <button type="button" className="btn btn-glass" disabled={!threadId || !busy} onClick={() => action('cancel')}>취소</button>
          <button type="button" className="btn btn-glass" disabled={!threadId || busy} onClick={() => action('resume')}>재개</button>
        </div>
      </form>
      {(threadId || nodes.length > 0 || error || result) && (
        <div className="result">
          {threadId && <p className="meta">thread_id={threadId}</p>}
          {nodes.length > 0 && (
            <ol id="agent-nodes" className="timeline">
              {nodes.map((n, i) => (
                <li key={i} style={{ '--i': i }}>
                  {n.node}{n.status ? <span className="timeline-status">{` · ${n.status}`}</span> : ''}
                </li>
              ))}
            </ol>
          )}
          {error && <p role="alert" className="notice notice-err">{error}</p>}
          {result && (
            <>
              <p id="agent-status" role="status" data-status={result.status} data-decision={result.decision ?? ''}
                 className={`pill ${result.status === 'DONE' ? 'pill-ok' : 'pill-err'}`}>
                {result.status} · {result.decision ?? '-'}{result.reason ? ` · ${result.reason}` : ''}
                {result.qtype ? ` · ${result.qtype} (서브에이전트 ${result.subagents?.length ?? 0})` : ''}
              </p>
              {synthetic && (
                <p id="agent-material-notice" role="note" className="notice notice-warm">
                  합성 교육 자료를 근거로 한 답변입니다. 실제 법령이나 산업안전 기준이 아닙니다.
                </p>
              )}
              {unclassified && (
                <p role="note" className="notice notice-cool">분류되지 않은 자료가 포함되어 있습니다. 실제 기준으로 간주하지 마십시오.</p>
              )}
              {result.answer && <p id="agent-answer" className="answer">{result.answer}</p>}
              {(result.unanswered ?? []).length > 0 && (
                <p className="empty">근거가 없어 답하지 못한 부분: {result.unanswered.join(', ')}</p>
              )}
              <details className="raw"><summary>근거·검증·사용량</summary>
                <pre id="agent-body" className="code">
                  {JSON.stringify({ sources: result.sources, verification: result.verification, usage: result.usage,
                                    subagents: result.subagents, context: result.context }, null, 2)}
                </pre>
              </details>
            </>
          )}
        </div>
      )}
    </section>
  );
}

// Collapsible Tools section. Panels stay mounted so their state survives toggling; a frosted glass veil
// moves together with the height (down while folding, up while unfolding) and the content comes into focus.
// All motion is CSS (see .tools in styles.css); `inert` keeps the hidden panels out of focus and the a11y tree.
// When opened low on the screen, the page glides up so the unfolding panels are actually in view.
const FOLD = { open: 360, close: 280, ease: 'cubic-bezier(0.4, 0, 0.2, 1)' };
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function ToolsDrawer() {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const bodyRef = useRef(null);
  const toggleRef = useRef(null);
  const scrollRaf = useRef(0);

  const cancelScroll = () => {
    if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = 0;
  };
  // a wheel, touch or key press during the reveal scroll wins over it
  useEffect(() => {
    const events = ['wheel', 'touchstart', 'keydown'];
    events.forEach((e) => window.addEventListener(e, cancelScroll, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, cancelScroll));
  }, []);

  // After an open: only if the top 96px of the panel are still below the screen, scroll the minimum distance (180ms).
  const revealIfHidden = () => {
    const body = bodyRef.current;
    if (!body) return;
    const hidden = body.getBoundingClientRect().top + 96 - window.innerHeight;
    if (hidden <= 0) return;
    if (prefersReducedMotion()) { window.scrollBy(0, hidden); return; }
    const from = window.scrollY;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min((now - t0) / 180, 1);
      window.scrollTo(0, from + hidden * (1 - Math.pow(1 - p, 3)));
      scrollRaf.current = p < 1 ? requestAnimationFrame(step) : 0;
    };
    cancelScroll();
    scrollRaf.current = requestAnimationFrame(step);
  };

  const settle = () => {
    const body = bodyRef.current;
    body.style.transition = '';
    if (openRef.current) {
      body.style.height = 'auto';            // follows content and width changes from now on
      body.dataset.settled = 'open';
      revealIfHidden();
    } else {
      body.dataset.settled = 'closed';
    }
  };

  const toggle = () => {
    const body = bodyRef.current;
    const next = !openRef.current;
    if (!next && body.contains(document.activeElement)) toggleRef.current.focus();
    openRef.current = next;
    setOpen(next);
    cancelScroll();
    // start from the height on screen right now, so a click mid-move reverses smoothly instead of jumping
    const from = body.getBoundingClientRect().height;
    // layout height of the surface (offsetHeight ignores the hinge tilt; scrollHeight would measure the tilted,
    // perspective-shortened box and the panel would jump when it switches to auto)
    const to = next ? body.firstElementChild.offsetHeight : 0;
    delete body.dataset.settled;
    if (prefersReducedMotion() || from === to) {
      body.style.height = `${to}px`;
      settle();
      return;
    }
    body.style.transition = 'none';
    body.style.height = `${from}px`;
    void body.offsetHeight;                  // commit the start height before transitioning
    body.style.transition = `height ${next ? FOLD.open : FOLD.close}ms ${FOLD.ease}`;
    body.style.height = `${to}px`;
  };

  const onTransitionEnd = (e) => {
    if (e.target === bodyRef.current && e.propertyName === 'height') settle();
  };

  return (
    <section className="tools" data-open={open}>
      <button ref={toggleRef} type="button" className="btn btn-glass tools-toggle" aria-expanded={open}
              aria-controls="tools-panel" onClick={toggle}>
        Tools · Agent · PDF · DB
        <svg className="tools-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.75"
                strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id="tools-panel" ref={bodyRef} className="tools-body" inert={!open} aria-hidden={!open}
           data-settled="closed" onTransitionEnd={onTransitionEnd}>
        <div className="tools-surface">
          <div className="tools-content">
            <AgentPanel />
            <DocumentRegistration />
            <CrudPanel />
          </div>
        </div>
      </div>
    </section>
  );
}

function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <span className="blob blob-1" />
      <span className="blob blob-2" />
      <span className="blob blob-3" />
      <span className="blob blob-4" />
      <span className="grain" />
    </div>
  );
}

function App() {
  const [question, setQuestion] = useState('');
  const [live, setLive] = useState(false);
  const [token, setToken] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useSpecularHighlight();

  async function ask(e) {
    e.preventDefault();
    setBusy(true);
    try {
      setResult(await callQuery(question, live, token));
    } finally {
      setBusy(false);
    }
  }

  const sources = Array.isArray(result?.body?.sources) ? result.body.sources : [];

  return (
    <>
      <Backdrop />
      <main className="page">
        <header className="intro">
          <p className="eyebrow glass"><span className="eyebrow-dot" aria-hidden="true" />산업안전 RAG · 교육용 파일럿</p>
          <h1 className="title">My Safety AI Assistant</h1>
          <p className="subtitle">교육용 파일럿 · 현장 안전 판단을 대체하지 않습니다.</p>
        </header>

        <section id="ask" className="panel glass">
          <form onSubmit={ask} className="stack">
            <textarea className="field" required maxLength={1000} aria-label="질문"
                      placeholder="예: 안전대 착용 전 점검사항은?"
                      value={question} onChange={(e) => setQuestion(e.target.value)} />
            <div className="row row-between">
              <Switch checked={live} onChange={(e) => setLive(e.target.checked)}>LIVE (승인된 환경만)</Switch>
              {live && (
                <input type="password" className="field field-inline" aria-label="PoC token" placeholder="PoC token"
                       value={token} onChange={(e) => setToken(e.target.value)} />
              )}
              <button className="btn btn-primary" disabled={busy}>
                {busy && <Spinner />}{busy ? '실행 중' : '질문'}
              </button>
            </div>
          </form>
          {result && (
            <section className="result">
              <p id="status" role="status" data-kind={result.kind} data-http-status={result.status ?? ''}
                 className={`pill ${result.ok ? 'pill-ok' : 'pill-err'}`}>
                {statusLine(result)}
                {result.traceId ? ` · trace_id=${result.traceId}` : ''}
              </p>
              {(result.body?.materials ?? []).filter((m) => m.material === 'synthetic').length > 0 && (
                <p id="material-notice" role="note" className="notice notice-warm">
                  합성 교육 자료를 근거로 한 답변입니다. 실제 법령이나 산업안전 기준이 아닙니다.
                  {[...new Set(result.body.materials.filter((m) => m.notice).map((m) => m.notice))].map((n) => (
                    <span key={n} className="notice-sub">문서 고지: {n}</span>
                  ))}
                </p>
              )}
              {typeof result.body?.answer === 'string' && result.body.answer && (
                <p className="answer">{result.body.answer}</p>
              )}
              <section aria-label="검색 후보 근거">
                <h2 className="subhead">검색 후보 근거</h2>
                {sources.length > 0 ? (
                  <ul className="chips">
                    {sources.map((source, index) => (
                      <li key={source.id ?? index} className="chip" style={{ '--i': index }}>
                        {source.source ?? '출처 미확인'}
                        <span className="chip-page">페이지 {source.page ?? '미확인'}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty">표시할 검색 후보가 없습니다.</p>
                )}
              </section>
              {result.body !== null && (
                <details className="raw">
                  <summary>원본 응답 JSON</summary>
                  <pre id="body" className="code">{JSON.stringify(result.body, null, 2)}</pre>
                </details>
              )}
            </section>
          )}
        </section>

        <ToolsDrawer />
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
