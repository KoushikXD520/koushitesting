const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, match => escapeMap[match]);
export const sections = { dashboard: 'Overview', investigations: 'Investigations', recordings: 'Recordings', editor: 'News Editor',
  history: 'Reporting History', profile: 'Personal Profile' };
const symbols = { dashboard: '▦', investigations: '▱', recordings: '◉', editor: '▤', history: '◴', profile: '♙',
  mic: '♩', plus: '+', arrow: '↗', forward: '→', shield: '◈', note: '✎', alert: '△', search: '⌕', file: '▤', waveform: '⌁', close: '×' };
export const icon = (name, extra = '') => `<span class="icon icon-${name} ${extra}" aria-hidden="true">${symbols[name] ?? ''}</span>`;
export const badge = (value, style = '') => `<span class="badge ${style}">${esc(value)}</span>`;
export const action = (label, type, data = '', style = 'secondary', glyph = '') => `<button type="button" class="button ${style}" data-action="${type}"${data ? ` data-id="${esc(data)}"` : ''}>${glyph ? icon(glyph) : ''}${esc(label)}</button>`;
const time = value => typeof value === 'number' && Number.isFinite(value) ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}` : 'Untimed';
const date = value => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
const statusLabels = { attributed: 'Attributed', unverified: 'Unverified', partly_supported: 'Partly supported', verified: 'Verified by reporter',
  active: 'Active', closed: 'Closed', draft: 'Draft', approved: 'Approved', open: 'Needs review', explained: 'Possible explanation', resolved: 'Resolved',
  saved: 'Audio saved', transcribed: 'Transcript ready', transcript: 'Imported', processing: 'Processing', failed: 'Retry available' };
const status = (value) => badge(statusLabels[value] || value, ['open', 'explained', 'failed'].includes(value) ? 'warm' :
  ['verified', 'approved', 'active', 'resolved', 'transcribed'].includes(value) ? 'green' : '');
const empty = (symbol, title, detail, controls = '') => `<div class="empty">${icon(symbol, 'empty-icon')}<h3>${esc(title)}</h3><p>${esc(detail)}</p>${controls}</div>`;
const header = (title, right = '') => `<div class="panel-header"><h2>${esc(title)}</h2>${right}</div>`;
const panel = (title, html, right = '') => `<section class="panel">${header(title, right)}${html}</section>`;
const noCase = (title) => empty('investigations', title, 'Open an investigation to continue.', action('View investigations', 'nav', 'investigations'));
const tabBar = (list, active) => `<div class="tabs" aria-label="Workspace views">${list.map(([value, title]) =>
  `<button type="button" data-action="tab" data-id="${value}" ${value === active ? 'aria-current="page"' : ''}>${esc(title)}</button>`).join('')}</div>`;
const rowLink = (symbol, title, detail, type, id, side = '') => `<button type="button" class="row-link" data-action="${type}" data-id="${esc(id)}">
  <span class="row-icon">${icon(symbol)}</span><span class="row-copy"><strong>${esc(title)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span>${side}${icon('forward', 'row-arrow')}</button>`;

export function sidebar(s) {
  return `<button class="brand" data-action="nav" data-id="dashboard"><span class="brand-mark"><i></i><i></i><i></i><i></i><i></i></span><span><strong>${esc(s.config.appName)}</strong><small>REPORTING WORKSPACE</small></span></button>
    <div class="rail-body"><div class="rail-label">WORKSPACE</div><nav aria-label="Workspace">${Object.entries(sections).map(([id, text]) =>
      `<button type="button" aria-label="${text}" class="rail-link ${s.section === id ? 'selected' : ''}" ${s.section === id ? 'aria-current="page"' : ''} data-action="nav" data-id="${id}">
       ${icon(id)}<span>${text}</span>${s.section === id ? '<i></i>' : ''}</button>`).join('')}</nav></div>
    <div class="rail-bottom"><div class="local-marker">${icon('shield')}<span><strong>Local workspace</strong><small>Prototype · single journalist</small></span></div>
      <button class="rail-user" type="button" data-action="nav" data-id="profile"><span class="avatar">${esc(s.profile?.name?.[0] || 'L')}</span><span><strong>${esc(s.profile?.name || 'Local journalist')}</strong><small>Personal profile</small></span><span class="user-arrow">›</span></button></div>`;
}

export function topbar(s) {
  const root = s.section === 'dashboard' ? '' : `<span class="crumb-separator">/</span><strong>${sections[s.section]}</strong>`;
  return `<div class="breadcrumb">${icon('dashboard')}<button class="plain" data-action="nav" data-id="dashboard">Workspace</button>${root}</div>
    <div class="top-actions"><span class="capability"><i></i>${s.config.providers.commands && s.config.providers.interview && s.config.providers.reasoning ? 'Providers configured' : 'Limited mode'}</span>
    ${action('New investigation', 'create', '', 'primary', 'plus')}</div>`;
}

export function heading(s) {
  if (s.section === 'dashboard') return `<div class="page-heading"><div class="eyebrow">NEWSROOM OVERVIEW</div><h1>Your reporting desk<span>.</span></h1><p>Follow the evidence, compare accounts, and turn reporting into a sourced draft.</p></div>`;
  const [title, detail] = {
    investigations: [s.ws?.investigation.title || 'Investigations', s.ws?.investigation.description || 'Keep sources, evidence and open questions together.'],
    recordings: ['Recordings', 'Listen to original audio and review speaker-labelled transcripts.'],
    editor: ['News Editor', 'Draft from evidence, track revisions and review before export.'],
    history: ['Reporting History', 'Find past investigations, interviews and approved work.'],
    profile: ['Personal Profile', 'Manage learned preferences and voice privacy.']
  }[s.section];
  return `<div class="page-heading compact"><div class="eyebrow">${s.ws && ['investigations', 'recordings', 'editor'].includes(s.section) ? esc(s.section === 'investigations' ? 'INVESTIGATION WORKSPACE' : s.ws.investigation.title) : 'REPORTING WORKSPACE'}</div>
    <h1>${esc(title)}</h1><p>${esc(detail)}</p></div>`;
}

const waveformValues = [8, 15, 24, 12, 31, 18, 43, 30, 56, 39, 72, 48, 27, 51, 35, 66, 82, 50, 26, 37, 62, 42, 23, 52, 30, 18, 29, 12, 24, 13, 7];

export function voicePanel(s) {
  const v = s.voice;
  const interview = v.mode === 'interview';
  const privacy = v.mode === 'private';
  const label = privacy ? 'Private Mode' : interview ? 'Interview Mode' : 'Assistant Mode';
  const live = ['Listening', 'Hearing speech', 'Recording'].includes(v.status) && (v.enabled || interview);
  let detail = 'Speak to open an investigation, review evidence or edit a draft.';
  if (privacy) detail = 'Microphone capture is off. Reactivate voice when you are ready.';
  if (interview) detail = v.wake ? 'To give a recording command, begin with “Hey Reporter”.' : 'Original audio is captured. Use the recording controls below.';
  const controls = interview ? `${action(v.status === 'Paused' ? 'Resume' : 'Pause', 'rec-toggle', '', 'voice-secondary')}
    ${action('Stop & save', 'rec-stop', '', 'voice-action')} ${action('Mute now', 'private', '', 'voice-secondary', 'shield')}` :
    `${action(privacy ? 'Reactivate voice' : v.enabled ? 'Mute microphone' : 'Start voice session', privacy || !v.enabled ? 'start-voice' : 'private', '',
      'voice-action', privacy || !v.enabled ? 'mic' : 'shield')}
      ${!privacy && !v.enabled ? action('Mute', 'private', '', 'voice-secondary', 'shield') : ''}`;
  return `<div class="voice-card ${s.section === 'dashboard' ? 'voice-feature' : 'voice-compact'} ${privacy ? 'voice-private' : ''}">
    <div class="voice-grid"><div class="voice-text"><div class="voice-meta">${icon(privacy ? 'shield' : 'waveform')}<strong>VOICE WORKSPACE</strong><span class="voice-mode">${esc(label)}</span></div>
    <h2>${privacy ? 'Microphone off.' : interview ? 'Interview in progress.' : 'Your voice leads the way.'}</h2><p>${esc(detail)}</p>
    <div class="voice-buttons">${controls}</div></div>
    <div class="voice-art" aria-hidden="true"><div class="voice-wave ${live ? 'is-live' : ''}">${waveformValues.map((height, index) =>
      `<i class="bar bar-${index % 6}" data-level="${height}"></i>`).join('')}</div><span class="voice-signal ${live ? 'live' : ''}"><i></i>${esc(v.status)}${interview && v.elapsed ? ` · ${time(v.elapsed)}` : ''}</span></div></div>
    <div class="voice-lower"><form class="command-form" data-form="command"><label class="sr-only" for="command">Type a command</label>
      ${icon('forward')}<input id="command" name="text" autocomplete="off" placeholder="${privacy ? 'Type a command…' : interview ? 'Type a recording command' : 'Or type a command…'}" maxlength="4000" required>
      <button class="command-send" title="Send command" aria-label="Send command">↵</button></form>
      <div class="voice-readout" aria-live="polite">${v.confirmation ? `<strong>${esc(v.reply)}</strong> ${action('Confirm', 'confirm', '', 'voice-action small')}${action('Cancel', 'cancel-confirm', '', 'voice-secondary small')}` :
    v.error ? `<span class="voice-error">${esc(v.error)}</span>` : v.reply || v.transcript ? `<span>${v.transcript ? `<span class="transcript-line">${esc(v.transcript)}</span>` : ''}${v.reply ? `<strong>${esc(v.reply)}</strong>` : ''}</span>` :
      `<span>Try <strong>“Create an investigation about…”</strong></span>`}</div></div></div>`;
}

function caseChooser(s) {
  if (!s.dashboard?.investigations?.length) return '';
  return `<label class="case-chooser">Investigation<select data-select="case"><option value="">Choose an investigation</option>${
    s.dashboard.investigations.map(item => `<option value="${esc(item.id)}" ${item.id === s.caseId ? 'selected' : ''}>${esc(item.title)}</option>`).join('')}</select></label>`;
}

function dashboard(s) {
  const data = s.dashboard;
  if (!data) return `<div class="panel loading" role="status">${esc(s.loadError || 'Loading the workspace…')}</div>`;
  const metrics = [
    ['investigations', 'Active investigations', 'investigations', null], ['recordings', 'Audio recordings', 'recordings', null],
    ['alert', 'Unresolved discrepancies', 'investigations', 'discrepancies'], ['editor', 'Article drafts', 'editor', null]
  ];
  const counts = [data.counts.investigations, data.counts.recordings, data.counts.discrepancies, data.counts.drafts];
  const rows = data.investigations.filter(item => item.status === 'active').slice(0, 4);
  const watch = panel('Follow-up questions', data.questions.length ? data.questions.slice(0, 3).map(item =>
    rowLink('alert', item.question, item.investigation_title, 'open-question', `${item.investigation_id}:${item.id}`)).join('') :
    `<div class="radar-empty">${icon('alert')}<strong>No open questions yet</strong><p>Follow-up questions appear as you add evidence.</p></div>`);
  return `<div class="metrics">${metrics.map(([symbol, label, target, tab], index) =>
    `<button class="metric" data-action="nav" data-id="${target}${tab ? `:${tab}` : ''}"><div class="metric-top"><span>${icon(symbol)}</span>${icon('arrow', 'metric-arrow')}</div><strong>${counts[index]}</strong><small>${label}</small></button>`).join('')}</div>
    <div class="dashboard-grid">${panel('Active investigations', rows.length ? rows.map(item =>
      rowLink('investigations', item.title, `${item.recordings} source records · ${item.claims} claims`, 'open-case', item.id, status(item.status))).join('') :
      empty('investigations', 'No investigations yet', 'Create a case to bring interviews, claims and open questions together.', action('Create investigation', 'create', '', 'secondary', 'plus')),
      action('View all', 'nav', 'investigations', 'text', 'forward'))}${watch}</div>
    <div class="dashboard-grid minor-grid">
    ${panel('Recent recordings', data.recordings.length ? data.recordings.slice(0, 3).map(item => rowLink('recordings', item.title, item.investigation_title, 'open-recording', `${item.investigation_id}:${item.id}`)).join('') :
      '<p class="list-empty">Saved audio and transcripts will appear here.</p>')}
    ${panel('Recent articles', data.articles.length ? data.articles.slice(0, 3).map(item => rowLink('editor', item.headline, statusLabels[item.status], 'open-editor', item.investigation_id)).join('') :
      '<p class="list-empty">Evidence-linked drafts will appear here.</p>')}</div>`;
}

function claimCard(item, compact = false, highlight = false) {
  if (!item) return '<p class="subtle">Linked source unavailable.</p>';
  const place = [item.context.location, item.context.period].filter(Boolean).join(' · ');
  const labels = { interview: 'Interview statement', observation: 'Reporter observation', document: 'Document' };
  return `<article class="claim ${compact ? 'claim-inset' : ''} ${highlight ? 'focused' : ''}" data-claim="${esc(item.id)}">
    <div class="claim-meta"><strong>${esc(item.source)}</strong><span>${esc(item.role || labels[item.origin])}</span>${status(item.verification)}</div>
    <blockquote>“${esc(item.quotation)}”</blockquote>${item.correction ? `<p class="correction"><strong>Reporter correction</strong> ${esc(item.content)}</p>` : ''}
    ${item.translation ? `<p class="subtle"><strong>Translation</strong> ${esc(item.translation)}</p>` : ''}
    ${place || item.notes ? `<p class="subtle">${esc([place, item.notes].filter(Boolean).join(' · '))}</p>` : ''}
    <div class="claim-links">${item.recording_id ? action(`${item.recording_title || 'Recording'} · ${time(item.start)}`, item.has_audio ? 'play-claim' : 'open-recording',
      item.has_audio ? item.id : `${item.investigation_id}:${item.recording_id}`, 'text', 'recordings') : `<span class="subtle">${esc(labels[item.origin])}</span>`}
    ${!compact ? action('Review claim', 'claim-review', item.id, 'text') : ''}</div></article>`;
}

function discrepancyCard(item, ws) {
  const find = id => ws.claims.find(claim => claim.id === id);
  return `<article class="discrepancy"><div class="discrepancy-head"><div>${badge(item.classification, 'warm')}<h3>${esc(item.reason)}</h3></div>${status(item.status)}</div>
    <div class="comparison">${claimCard(find(item.left_id), true)}${claimCard(find(item.right_id), true)}</div>
    ${item.explanation_ids.length ? `<details><summary>Evidence for the possible explanation</summary><div class="comparison">${item.explanation_ids.map(id => claimCard(find(id), true)).join('')}</div></details>` : ''}
    <div class="question-inline">${icon('alert')}<p>${esc(item.question)}${item.resolution ? `<small>${esc(item.resolution)}</small>` : ''}</p>
      ${item.status !== 'resolved' ? action('Record decision', 'discrepancy-review', item.id, 'secondary') : ''}</div></article>`;
}

function investigationContent(s) {
  if (!s.ws) {
    const rows = s.dashboard?.investigations || [];
    return panel('All investigations', rows.length ? rows.map(item => rowLink('investigations', item.title, item.description || `${item.claims} claims`,
      'open-case', item.id, status(item.status))).join('') : empty('investigations', 'Start your first investigation',
      'Create an investigation to start collecting interviews and evidence.', action('New investigation', 'create', '', 'primary', 'plus')));
  }
  const { ws } = s;
  const tabs = [['case', 'Overview'], ['claims', `Claims (${ws.claims.length})`], ...(s.tab === 'unverified' ? [['unverified', 'Unverified']] : []), ['discrepancies', `Discrepancies (${ws.discrepancies.length})`],
    ['questions', `Questions (${ws.questions.filter(q => !q.answer).length})`], ['people', `Interviewees (${ws.people.length})`], ['documents', 'Documents']];
  let body;
  if (s.tab === 'claims' || s.tab === 'unverified') {
    const items = s.tab === 'unverified' ? ws.claims.filter(item => item.verification !== 'verified') : ws.claims;
    const prior = ws.superseded?.find(item => item.id === s.claimId);
    body = `${prior ? `<p class="notice warn">This source is superseded by a transcript correction.</p>${claimCard(prior, true, true)}` : ''}
      ${s.tab === 'unverified' ? '<p class="notice">Claims awaiting independent verification.</p>' : ''}
      ${items.length ? items.map(item => claimCard(item, false, item.id === s.claimId)).join('') :
      empty('file', s.tab === 'unverified' ? 'No unverified claims' : 'No claims extracted', 'Import a labelled transcript or add a document or observation.', action('Add evidence', 'document'))}`;
  }
  else if (s.tab === 'discrepancies') body = ws.discrepancies.length ? ws.discrepancies.map(item => discrepancyCard(item, ws)).join('') :
    empty('alert', 'No discrepancies identified', 'Differences will appear when comparable claims need review.');
  else if (s.tab === 'questions') body = `<div class="questions">${ws.questions.length ? ws.questions.map(item =>
    `<article class="question-card ${item.id === s.questionId ? 'focused' : ''}">${icon(item.answer ? 'file' : 'alert')}<div><h3>${esc(item.question)}</h3>
      <p>${item.answer ? esc(item.answer) : item.priority <= 2 ? 'High priority · needs investigation' : 'Open follow-up'}</p></div>
      ${action(item.answer ? 'Update answer' : 'Answer', 'question-answer', item.id, 'secondary')}</article>`).join('') :
    empty('alert', 'No follow-up questions', 'Add evidence to generate questions.')}
    ${s.config.providers.reasoning && s.profile?.cloud_reasoning ? action('Ask for another line of inquiry', 'context-question') : ''}
    ${s.contextQuestion ? `<article class="claim"><h3>${esc(s.contextQuestion.question)}</h3><p>${esc(s.contextQuestion.possibility)}</p><div class="evidence-links">${s.contextQuestion.ids.map(id => action('View evidence', 'show-claim', id, 'text')).join('')}</div></article>` : ''}</div>`;
  else if (s.tab === 'people') body = ws.people.length ? ws.people.map(item => {
    const claims = ws.claims.filter(c => c.speaker_id === item.id);
    const ids = new Set(claims.map(c => c.id));
    const disputes = ws.discrepancies.filter(c => ids.has(c.left_id) || ids.has(c.right_id));
    const questions = ws.questions.filter(q => !q.answer && q.related_ids.some(id => ids.has(id)));
    return `<article class="person ${s.profileId === item.id ? 'focused' : ''}"><div class="person-heading"><span class="avatar">${esc((item.name || item.label)[0])}</span><div><h3>${esc(item.name || item.label)}</h3>
        <p>${esc([item.label, item.role, item.organization, item.relationship].filter(Boolean).join(' · '))}</p></div>
        ${item.confidential ? badge('Confidential', 'warm') : ''}${action('Edit profile', 'person-edit', item.id)}</div>
      ${item.notes ? `<p class="observation"><strong>Reporter observation</strong> ${esc(item.notes)}</p>` : ''}
      <div class="person-links">${action('Open interview', 'open-recording', `${item.investigation_id}:${item.recording_id}`, 'text')}
      <span>${claims.length} claims · ${disputes.length} discrepancies · ${questions.length} open questions</span></div>
      ${s.profileId === item.id && claims.length ? `<div class="person-evidence">${claims.map(claim => action(claim.content.slice(0, 90), 'show-claim', claim.id, 'text')).join('')}</div>` : ''}</article>`;
  }).join('') : empty('profile', 'No interviewees yet', 'Speaker profiles appear when you import or transcribe an interview.');
  else if (s.tab === 'documents') body = ws.documents.length ? ws.documents.map(item => `<article class="claim"><div class="claim-meta"><strong>${esc(item.title)}</strong>
    ${badge(item.kind === 'document' ? 'Document' : 'Reporter observation')}<span>${date(item.created_at)}</span></div><p class="source-body">${esc(item.body)}</p></article>`).join('') :
    empty('file', 'No documents or observations', 'Paste source text to extract claims and compare it with interviews.', action('Add evidence', 'document'));
  else body = `<div class="case-overview"><div><div class="summary-strip"><span>${status(ws.investigation.status)} Created ${date(ws.investigation.created_at)}</span>
    <span>${ws.people.length} interviewees</span><span>${ws.claims.length} claims</span><span>${ws.recordings.length} source records</span></div>
    ${panel('Evidence timeline', ws.recordings.length || ws.documents.length ? [...ws.recordings.map(item => ({ ...item, itemType: 'recording' })),
      ...ws.documents.map(item => ({ ...item, itemType: 'document' }))].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(item => item.itemType === 'recording' ?
      rowLink('recordings', item.title, date(item.created_at), 'open-recording', `${ws.investigation.id}:${item.id}`, status(item.status)) :
      rowLink('file', item.title, date(item.created_at), 'tab', 'documents')).join('') : empty('file', 'No evidence yet',
        'Add an interview, a labelled transcript or source text.'))}</div>
    ${panel('Next question', ws.questions.some(q => !q.answer) ? ws.questions.filter(q => !q.answer).slice(0, 2).map(item =>
      rowLink('alert', item.question, '', 'open-question', `${ws.investigation.id}:${item.id}`)).join('') :
      '<p class="list-empty">Follow-up questions appear as you add evidence.</p>')}</div>`;
  return `<div class="workspace-actions">${caseChooser(s)}<div class="button-row">${action('Record interview', 'record', '', 'primary', 'recordings')}
    ${action('Import transcript', 'import', '', 'secondary')}${action('Add evidence', 'document', '', 'secondary', 'plus')}${action('Case settings', 'case-edit')}</div></div>
    ${tabBar(tabs, tabs.some(t => t[0] === s.tab) ? s.tab : 'case')}<div class="tab-body">${body}</div>`;
}

function recordingsContent(s) {
  if (!s.ws) return `<div class="workspace-actions">${caseChooser(s)}</div>${panel('Source recordings', noCase('No investigation selected'))}`;
  const r = s.recording?.recording;
  const media = r?.has_audio ? `<audio controls preload="metadata" id="audio-player" src="/api/recordings/${esc(r.id)}/audio"></audio>` : '';
  const segments = s.recording?.segments || [];
  const recoveries = s.recoveries.length ? `<div class="notice warn"><strong>Recordings waiting on this device</strong>${s.recoveries.map(item =>
    `<div class="recovery-row"><span>${esc(item.title)}</span>${action('Save to workspace', 'retry-audio', item.id, 'secondary')}${action('Discard', 'discard-audio', item.id, 'text')}</div>`).join('')}</div>` : '';
  const details = r ? `<section class="panel">
    <div class="panel-header"><div><h2>${esc(r.title)}</h2><p>${date(r.created_at)}${r.duration ? ` · ${time(r.duration)}` : ''}</p></div>${status(s.processing ? 'processing' : r.status)}</div>
    <div class="recording-detail">${media}${r.error ? `<p class="notice warn">${esc(r.error)}</p>` : ''}
    ${r.has_audio && !segments.length ? `<div class="notice"><strong>${s.config.providers.interview ? 'Diarization runs after recording' : 'Automatic diarization unavailable'}</strong>
      <span>${s.config.providers.interview ? 'Confirm permission to send this audio to Deepgram, or import a labelled transcript.' : 'Import a labelled transcript and add timestamps where available.'}</span></div>` : ''}
    <div class="button-row">${r.has_audio && s.config.providers.interview && !segments.length && !s.processing ? action('Transcribe & separate speakers', 'transcribe', r.id, 'primary') : ''}
    ${action(segments.length ? 'Append labelled transcript' : 'Import labelled transcript', 'import', r.id)}</div>
    <h3 class="section-title">Transcript${segments.length ? ` · ${segments.length} segments` : ''}</h3>
    ${segments.length ? segments.map(item => `<article class="segment"><div class="segment-meta">${r.has_audio && item.start !== null ?
      action(time(item.start), 'play-segment', item.id, 'timestamp') : badge(time(item.start))}<strong>${esc(item.name || item.label)}</strong>
      ${badge(item.language === 'und' ? 'Language unknown' : item.language.toUpperCase())}${item.review ? badge('Needs review', 'warm') : ''}${action('Correct', 'correct', item.id, 'text')}</div>
      <p class="source-body">${esc(item.original)}</p>${item.correction ? `<p class="correction"><strong>Correction</strong> ${esc(item.correction)}</p>` : ''}
      ${item.translation ? `<p class="subtle"><strong>Translation</strong> ${esc(item.translation)}</p>` : ''}</article>`).join('') :
      '<p class="subtle">A transcript has not been added.</p>'}</div></section>` :
    panel('Recording details', empty('recordings', 'Select a recording', 'Choose a recording to play its audio or review its transcript.'));
  return `<div class="workspace-actions">${caseChooser(s)}<div class="button-row">${action('Record interview', 'record', '', 'primary', 'recordings')}
      ${action('Upload audio', 'upload', '', 'secondary')}${action('Import transcript', 'import', '', 'secondary')}</div></div>${recoveries}
    ${s.ws.questions.some(item => !item.answer) ? `<div class="notice next-recording-question"><strong>Next investigative question</strong>${
      action(s.ws.questions.find(item => !item.answer).question, 'open-question',
      `${s.caseId}:${s.ws.questions.find(item => !item.answer).id}`, 'text')}</div>` : ''}
    <div class="recordings-grid">${panel('Sources', s.ws.recordings.length ? s.ws.recordings.map(item =>
      rowLink(item.has_audio ? 'recordings' : 'file', item.title, date(item.created_at), 'select-recording', item.id, status(item.status))).join('') :
      '<p class="list-empty">Your recordings and transcripts will appear here.</p>')}${details}</div>`;
}

function reviewView(s) {
  const { review, article } = s.ws;
  return `<div class="review-grid">
    ${panel('Evidence coverage', `<div class="panel-pad">${review.unsupported.length ? `<p class="notice warn">Missing or superseded evidence in paragraphs ${esc(review.unsupported.join(', '))}. Update these links before approval.</p>` :
      '<p class="notice good">Every paragraph links to active evidence.</p>'}
    <p>${review.unverified.length} unverified or attributed claims · ${review.omitted.length} omitted claims · ${review.confidential} confidential source references.</p>
    <div class="evidence-links">${[...review.unverified, ...review.omitted].slice(0, 20).map(claim => action(claim.source, 'show-claim', claim.id, 'tag')).join('')}</div></div>`)}
    ${panel('Open reporting items', `<div class="panel-pad"><p>${review.discrepancies.length} unresolved discrepancies · ${review.questions.length} follow-up questions.</p>
      ${review.questions.slice(0, 5).map(q => `<p>${esc(q.question)}</p>`).join('')}
      ${review.discrepancies.length ? action('Review discrepancies', 'navigate-other-tab', 'discrepancies') : ''}</div>`)}
    </div><div class="approval-panel"><div><h3>Human editorial approval</h3><p>Review source attribution and remaining uncertainty before approving revision ${article.current_version}.</p></div>
    ${article.status === 'approved' ? `${badge('Approved', 'green')}${action('Markdown', 'export', 'md', 'secondary')}${action('Plain text', 'export', 'txt', 'secondary')}` :
      action('Approve revision', 'approve', '', 'primary')}</div>`;
}

function editorContent(s) {
  if (!s.ws) return `<div class="workspace-actions">${caseChooser(s)}</div>${panel('Article', noCase('Choose an investigation to draft'))}`;
  const { article, claims } = s.ws;
  if (!article) return `<div class="workspace-actions">${caseChooser(s)}</div>${panel('Article', empty('editor', 'No draft yet', 'Generate a structured draft from the investigation’s claims.',
    s.ws.claims.length ? action('Generate draft', 'draft', '', 'primary', 'note') : action('Add evidence', 'document')))}`;
  const tabs = [['draft', 'Article'], ['revisions', `Revisions (${article.versions.length})`], ['review', 'Verification']];
  let body;
  if (s.tab === 'review') body = reviewView(s);
  else if (s.tab === 'revisions') body = panel('Revision history', article.versions.map(item => `<div class="revision"><div><strong>Revision ${item.version} · ${esc(item.headline)}</strong>
    <p>${esc(item.instruction)} · ${date(item.created_at)}</p></div>${item.version === article.current_version ? badge('Current', 'green') : action('Restore', 'restore', String(item.version))}</div>`).join(''));
  else body = `<article class="paper"><div class="paper-head"><div><div class="eyebrow">EDITORIAL DRAFT · REVISION ${article.current_version}</div><h2>${esc(article.headline)}</h2></div>
    ${action('Edit headline', 'headline', '', 'text')}</div>
    ${article.blocks.map(item => `<section class="article-block ${s.focusBlock === item.position + 1 ? 'focused' : ''}"><div class="block-meta">
    <span>Paragraph ${item.position + 1} · ${esc(item.kind)}</span>${action('Edit', 'block-edit', String(item.position + 1), 'text')}</div>
    <p>${esc(item.content)}</p><div class="evidence-links">${item.evidence.map((id, index) => {
      const claim = claims.find(c => c.id === id);
      return action(claim ? `Source ${index + 1} · ${claim.source}` : 'Superseded source', 'show-claim', id, 'tag', 'file');
    }).join('')}</div></section>`).join('')}</article>`;
  return `<div class="workspace-actions">${caseChooser(s)}<div class="button-row">${status(article.status)}
    ${action('Undo', 'undo', '', 'secondary')}${action('Regenerate', 'regenerate', '', 'secondary')}${action('Verification', 'tab', 'review', 'primary', 'shield')}</div></div>
    ${tabBar(tabs, tabs.some(t => t[0] === s.tab) ? s.tab : 'draft')}<div class="tab-body">${body}</div>`;
}

function historyContent(s) {
  const history = s.history || { investigations: [], recordings: [] };
  return `<form class="history-search" data-form="search"><label for="search">${icon('search')}<span class="sr-only">Search reporting history</span></label>
    <input id="search" name="query" value="${esc(s.query)}" placeholder="Search cases, articles or sources" maxlength="200"><button class="button primary">Search</button></form>
    <div class="dashboard-grid">${panel('Investigations and articles', history.investigations.length ? history.investigations.map(item =>
      rowLink(item.article_status === 'approved' ? 'editor' : 'investigations', item.title, item.headline || date(item.updated_at),
        item.article_status === 'approved' ? 'open-editor' : 'open-case', item.id, status(item.article_status || item.status))).join('') :
      '<p class="list-empty">No matching investigations or articles.</p>')}
    ${panel('Interviews and transcripts', history.recordings.length ? history.recordings.map(item =>
      rowLink('recordings', item.title, item.investigation_title, 'open-recording', `${item.investigation_id}:${item.id}`)).join('') :
      '<p class="list-empty">No matching interviews.</p>')}</div>`;
}

function profileContent(s) {
  const p = s.profile;
  if (!p) return '<p class="subtle">Loading profile…</p>';
  return `<div class="dashboard-grid">${panel('Reporter settings', `<form class="panel-pad stack" data-form="profile">
    <label>Display name<input name="name" maxlength="100" required value="${esc(p.name)}"></label>
    <label>Voice language<select name="language">${[['en-IN', 'English (India)'], ['hi-IN', 'Hindi'], ['te-IN', 'Telugu'], ['multi', 'Mixed (Wispr Flow)']].map(([id, label]) =>
      `<option value="${id}" ${p.language === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="personalization" ${p.personalization ? 'checked' : ''}><span>Learn style preferences from my approved articles.</span></label>
    <label class="check"><input type="checkbox" name="cloud_reasoning" ${p.cloud_reasoning ? 'checked' : ''}><span>Allow scoped non-confidential content to go to the configured reasoning provider.</span></label>
    <button class="button primary">Save settings</button></form>`)}
    <div class="stack">${panel('Provider availability', `<div class="panel-pad capability-list">${[
      ['Wispr Flow commands', s.config.providers.commands], ['Browser speech recognition', s.browser],
      ['Deepgram transcription + diarization', s.config.providers.interview], ['Editorial reasoning', s.config.providers.reasoning]
    ].map(([label, up]) => `<p><span>${label}</span>${badge(up ? 'Available' : 'Unavailable', up ? 'green' : '')}</p>`).join('')}
    <p class="subtle">Provider status shows local configuration. Live service errors appear during the relevant action.</p></div>`)}
    ${panel('Learned preferences', `<div class="panel-pad"><div class="stack">${p.preferences.length ? p.preferences.map(item =>
      `<p><strong>${esc(item.key.startsWith('term:') ? item.value : 'Short headlines')}</strong> · ${esc(item.key.startsWith('term:') ? 'Local term' :
        `${item.value ? 'Enabled' : 'Collecting evidence'} · ${item.observations} approved reports`)}${item.approved ? ' · Explicit preference' : ''}</p>`).join('') :
      '<p class="subtle">Style signals appear after eligible articles are approved.</p>'}<div class="button-row">${action('Set preferences', 'preferences')}${action('Reset', 'reset-memory', '', 'text')}</div></div></div>`)}
    ${panel('Privacy', `<div class="panel-pad"><p>Local prototype. Use sample or authorized reporting material. Keep this workspace on localhost.</p>${action('Enter Private Mode', 'private', '', 'secondary', 'shield')}</div>`)}</div></div>`;
}

export function content(s) {
  return ({ dashboard, investigations: investigationContent, recordings: recordingsContent, editor: editorContent,
    history: historyContent, profile: profileContent }[s.section] || dashboard)(s);
}
