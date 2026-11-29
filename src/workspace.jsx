import {
  Action, Badge, CaseChooser, Empty, Icon, NoCase, Panel, RowLink, Status, TabBar, formatDate, formatTime, statusLabels
} from './ui.jsx';

const claimLabels = { interview: 'Interview statement', observation: 'Reporter observation', document: 'Document' };

function ClaimCard({ item, compact = false, highlight = false }) {
  if (!item) return <p className="subtle">Linked source unavailable.</p>;
  const location = [item.context.location, item.context.period, item.notes].filter(Boolean).join(' · ');
  return <article className={`claim${compact ? ' claim-inset' : ''}${highlight ? ' focused' : ''}`} data-claim={item.id}>
    <div className="claim-meta"><strong>{item.source}</strong><span>{item.role || claimLabels[item.origin]}</span><Status value={item.verification} /></div>
    <blockquote>“{item.quotation}”</blockquote>
    {item.correction && <p className="correction"><strong>Reporter correction</strong> {item.content}</p>}
    {item.translation && <p className="subtle"><strong>Translation</strong> {item.translation}</p>}
    {location && <p className="subtle">{location}</p>}
    <div className="claim-links">
      {item.recording_id ? <Action action={item.has_audio ? 'play-claim' : 'open-recording'} variant="text" icon="recordings"
        id={item.has_audio ? item.id : `${item.investigation_id}:${item.recording_id}`}>
        {item.recording_title || 'Recording'} · {formatTime(item.start)}
      </Action> : <span className="subtle">{claimLabels[item.origin]}</span>}
      {!compact && <Action action="claim-review" id={item.id} variant="text">Review claim</Action>}
    </div>
  </article>;
}

function DiscrepancyCard({ item, claims }) {
  const findClaim = id => claims.find(claim => claim.id === id);
  return <article className="discrepancy">
    <div className="discrepancy-head">
      <div><Badge tone="warm">{item.classification}</Badge><h3>{item.reason}</h3></div><Status value={item.status} />
    </div>
    <div className="comparison"><ClaimCard item={findClaim(item.left_id)} compact /><ClaimCard item={findClaim(item.right_id)} compact /></div>
    {item.explanation_ids.length > 0 && <details>
      <summary>Evidence for the possible explanation</summary>
      <div className="comparison">{item.explanation_ids.map(id => <ClaimCard key={id} item={findClaim(id)} compact />)}</div>
    </details>}
    <div className="question-inline">
      <Icon name="alert" />
      <p>{item.question}{item.resolution && <small>{item.resolution}</small>}</p>
      {item.status !== 'resolved' && <Action action="discrepancy-review" id={item.id}>Record decision</Action>}
    </div>
  </article>;
}

function CaseList({ dashboard }) {
  const rows = dashboard?.investigations || [];
  return <Panel title="All investigations">
    {rows.length ? rows.map(item => <RowLink key={item.id} icon="investigations" title={item.title}
      detail={item.description || `${item.claims} claims`} action="open-case" id={item.id}><Status value={item.status} /></RowLink>) :
      <Empty icon="investigations" title="Start your first investigation" detail="Create an investigation to start collecting interviews and evidence.">
        <Action action="create" icon="plus" variant="primary">New investigation</Action>
      </Empty>}
  </Panel>;
}

function CaseOverview({ ws }) {
  const timeline = [
    ...ws.recordings.map(item => ({ ...item, kind: 'recording' })),
    ...ws.documents
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const questions = ws.questions.filter(q => !q.answer);
  return <div className="case-overview">
    <div>
      <div className="summary-strip">
        <span><Status value={ws.investigation.status} /> Created {formatDate(ws.investigation.created_at)}</span>
        <span>{ws.people.length} interviewees</span><span>{ws.claims.length} claims</span><span>{ws.recordings.length} source records</span>
      </div>
      <Panel title="Evidence timeline">
        {timeline.length ? timeline.map(item => item.kind === 'recording' ?
          <RowLink key={item.id} icon="recordings" title={item.title} detail={formatDate(item.created_at)} action="open-recording"
            id={`${ws.investigation.id}:${item.id}`}><Status value={item.status} /></RowLink> :
          <RowLink key={item.id} icon="file" title={item.title} detail={formatDate(item.created_at)} action="tab" id="documents" />) :
          <Empty icon="file" title="No evidence yet" detail="Add an interview, a labelled transcript or source text." />}
      </Panel>
    </div>
    <Panel title="Next question">
      {questions.length ? questions.slice(0, 2).map(item => <RowLink key={item.id} icon="alert" title={item.question} action="open-question"
        id={`${ws.investigation.id}:${item.id}`} />) : <p className="list-empty">Follow-up questions appear as you add evidence.</p>}
    </Panel>
  </div>;
}

function ClaimsView({ ws, tab, claimId }) {
  const unresolved = tab === 'unverified';
  const items = unresolved ? ws.claims.filter(item => item.verification !== 'verified') : ws.claims;
  const prior = ws.superseded?.find(item => item.id === claimId);
  return <>
    {prior && <><p className="notice warn">This source is superseded by a transcript correction.</p><ClaimCard item={prior} compact highlight /></>}
    {unresolved && <p className="notice">Claims awaiting independent verification.</p>}
    {items.length ? items.map(item => <ClaimCard key={item.id} item={item} highlight={item.id === claimId} />) :
      <Empty icon="file" title={unresolved ? 'No unverified claims' : 'No claims extracted'}
        detail="Import a labelled transcript or add a document or observation."><Action action="document">Add evidence</Action></Empty>}
  </>;
}

function QuestionsView({ s }) {
  const { ws, questionId, contextQuestion } = s;
  return <div className="questions">
    {ws.questions.length ? ws.questions.map(item => <article key={item.id} className={`question-card${item.id === questionId ? ' focused' : ''}`}>
      <Icon name={item.answer ? 'file' : 'alert'} />
      <div><h3>{item.question}</h3><p>{item.answer || (item.priority <= 2 ? 'High priority · needs investigation' : 'Open follow-up')}</p></div>
      <Action action="question-answer" id={item.id}>{item.answer ? 'Update answer' : 'Answer'}</Action>
    </article>) : <Empty icon="alert" title="No follow-up questions" detail="Add evidence to generate questions." />}
    {s.config.providers.reasoning && Boolean(s.profile?.cloud_reasoning) && <Action action="context-question">Ask for another line of inquiry</Action>}
    {contextQuestion && <article className="claim"><h3>{contextQuestion.question}</h3><p>{contextQuestion.possibility}</p>
      <div className="evidence-links">{contextQuestion.ids.map(id => <Action key={id} action="show-claim" id={id} variant="text">View evidence</Action>)}</div>
    </article>}
  </div>;
}

function PeopleView({ ws, profileId }) {
  if (!ws.people.length) return <Empty icon="profile" title="No interviewees yet"
    detail="Speaker profiles appear when you import or transcribe an interview." />;
  return ws.people.map(item => {
    const claims = ws.claims.filter(c => c.speaker_id === item.id);
    const ids = new Set(claims.map(c => c.id));
    const disputes = ws.discrepancies.filter(c => ids.has(c.left_id) || ids.has(c.right_id));
    const questions = ws.questions.filter(q => !q.answer && q.related_ids.some(id => ids.has(id)));
    return <article key={item.id} className={`person${profileId === item.id ? ' focused' : ''}`}>
      <div className="person-heading">
        <span className="avatar">{(item.name || item.label)[0]}</span>
        <div><h3>{item.name || item.label}</h3><p>{[item.label, item.role, item.organization, item.relationship].filter(Boolean).join(' · ')}</p></div>
        {Boolean(item.confidential) && <Badge tone="warm">Confidential</Badge>}
        <Action action="person-edit" id={item.id}>Edit profile</Action>
      </div>
      {item.notes && <p className="observation"><strong>Reporter observation</strong> {item.notes}</p>}
      <div className="person-links">
        <Action action="open-recording" id={`${item.investigation_id}:${item.recording_id}`} variant="text">Open interview</Action>
        <span>{claims.length} claims · {disputes.length} discrepancies · {questions.length} open questions</span>
      </div>
      {profileId === item.id && claims.length > 0 && <div className="person-evidence">
        {claims.map(claim => <Action key={claim.id} action="show-claim" id={claim.id} variant="text">{claim.content.slice(0, 90)}</Action>)}
      </div>}
    </article>;
  });
}

function DocumentsView({ documents }) {
  return documents.length ? documents.map(item => <article className="claim" key={item.id}>
    <div className="claim-meta"><strong>{item.title}</strong>
      <Badge>{item.kind === 'document' ? 'Document' : 'Reporter observation'}</Badge><span>{formatDate(item.created_at)}</span>
    </div>
    <p className="source-body">{item.body}</p>
  </article>) : <Empty icon="file" title="No documents or observations" detail="Paste source text to extract claims and compare it with interviews.">
    <Action action="document">Add evidence</Action>
  </Empty>;
}

export function Investigation({ s, onCaseChange }) {
  const { ws, tab } = s;
  if (!ws) return <CaseList dashboard={s.dashboard} />;
  const tabs = [
    ['case', 'Overview'], ['claims', `Claims (${ws.claims.length})`],
    ...(tab === 'unverified' ? [['unverified', 'Unverified']] : []),
    ['discrepancies', `Discrepancies (${ws.discrepancies.length})`],
    ['questions', `Questions (${ws.questions.filter(q => !q.answer).length})`],
    ['people', `Interviewees (${ws.people.length})`], ['documents', 'Documents']
  ];
  const active = tabs.some(([id]) => id === tab) ? tab : 'case';
  let body;
  switch (active) {
    case 'claims':
    case 'unverified':
      body = <ClaimsView ws={ws} tab={active} claimId={s.claimId} />;
      break;
    case 'discrepancies':
      body = ws.discrepancies.length ? ws.discrepancies.map(item => <DiscrepancyCard key={item.id} item={item} claims={ws.claims} />) :
        <Empty icon="alert" title="No discrepancies identified" detail="Differences will appear when comparable claims need review." />;
      break;
    case 'questions':
      body = <QuestionsView s={s} />;
      break;
    case 'people':
      body = <PeopleView ws={ws} profileId={s.profileId} />;
      break;
    case 'documents':
      body = <DocumentsView documents={ws.documents} />;
      break;
    default:
      body = <CaseOverview ws={ws} />;
  }
  return <>
    <div className="workspace-actions">
      <CaseChooser dashboard={s.dashboard} caseId={s.caseId} onCaseChange={onCaseChange} />
      <div className="button-row">
        <Action action="record" variant="primary" icon="recordings">Record interview</Action>
        <Action action="import">Import transcript</Action>
        <Action action="document" icon="plus">Add evidence</Action>
        <Action action="case-edit">Case settings</Action>
      </div>
    </div>
    <TabBar tabs={tabs} active={active} />
    <div className="tab-body">{body}</div>
  </>;
}

function PendingRecordings({ recoveries }) {
  if (!recoveries.length) return null;
  return <div className="notice warn">
    <strong>Recordings waiting on this device</strong>
    {recoveries.map(item => <div key={item.id} className="recovery-row"><span>{item.title}</span>
      <Action action="retry-audio" id={item.id}>Save to workspace</Action>
      <Action action="discard-audio" id={item.id} variant="text">Discard</Action>
    </div>)}
  </div>;
}

function TranscriptSegment({ item, hasAudio }) {
  return <article className="segment">
    <div className="segment-meta">
      {hasAudio && item.start !== null ? <Action action="play-segment" id={item.id} variant="timestamp">{formatTime(item.start)}</Action> :
        <Badge>{formatTime(item.start)}</Badge>}
      <strong>{item.name || item.label}</strong>
      <Badge>{item.language === 'und' ? 'Language unknown' : item.language.toUpperCase()}</Badge>
      {Boolean(item.review) && <Badge tone="warm">Needs review</Badge>}
      <Action action="correct" id={item.id} variant="text">Correct</Action>
    </div>
    <p className="source-body">{item.original}</p>
    {item.correction && <p className="correction"><strong>Correction</strong> {item.correction}</p>}
    {item.translation && <p className="subtle"><strong>Translation</strong> {item.translation}</p>}
  </article>;
}

function RecordingDetail({ entry, processing, provider }) {
  const recording = entry?.recording;
  if (!recording) return <Panel title="Recording details">
    <Empty icon="recordings" title="Select a recording" detail="Choose a recording to play its audio or review its transcript." />
  </Panel>;
  const segments = entry.segments;
  return <Panel title={recording.title} detail={`${formatDate(recording.created_at)}${recording.duration ? ` · ${formatTime(recording.duration)}` : ''}`}
    actions={<Status value={processing ? 'processing' : recording.status} />}>
    <div className="recording-detail">
      {recording.has_audio && <audio key={recording.id} controls preload="metadata" id="audio-player" src={`/api/recordings/${recording.id}/audio`} />}
      {recording.error && <p className="notice warn">{recording.error}</p>}
      {recording.has_audio && !segments.length && <div className="notice">
        <strong>{provider ? 'Diarization runs after recording' : 'Automatic diarization unavailable'}</strong>
        <span>{provider ? 'Confirm permission to send this audio to Deepgram, or import a labelled transcript.' :
          'Import a labelled transcript and add timestamps where available.'}</span>
      </div>}
      <div className="button-row">
        {recording.has_audio && provider && !segments.length && !processing &&
          <Action action="transcribe" id={recording.id} variant="primary">Transcribe &amp; separate speakers</Action>}
        <Action action="import" id={recording.id}>{segments.length ? 'Append labelled transcript' : 'Import labelled transcript'}</Action>
      </div>
      <h3 className="section-title">Transcript{segments.length > 0 && ` · ${segments.length} segments`}</h3>
      {segments.length ? segments.map(item => <TranscriptSegment key={item.id} item={item} hasAudio={recording.has_audio} />) :
        <p className="subtle">A transcript has not been added.</p>}
    </div>
  </Panel>;
}

export function Recordings({ s, onCaseChange }) {
  const chooser = <CaseChooser dashboard={s.dashboard} caseId={s.caseId} onCaseChange={onCaseChange} />;
  if (!s.ws) return <><div className="workspace-actions">{chooser}</div>
    <PendingRecordings recoveries={s.recoveries} /><Panel title="Source recordings"><NoCase title="No investigation selected" /></Panel></>;
  const next = s.ws.questions.find(item => !item.answer);
  return <>
    <div className="workspace-actions">{chooser}
      <div className="button-row">
        <Action action="record" variant="primary" icon="recordings">Record interview</Action>
        <Action action="upload">Upload audio</Action><Action action="import">Import transcript</Action>
      </div>
    </div>
    <PendingRecordings recoveries={s.recoveries} />
    {next && <div className="notice next-recording-question">
      <strong>Next investigative question</strong><Action action="open-question" id={`${s.caseId}:${next.id}`} variant="text">{next.question}</Action>
    </div>}
    <div className="recordings-grid">
      <Panel title="Sources">{s.ws.recordings.length ? s.ws.recordings.map(item => <RowLink key={item.id}
        icon={item.has_audio ? 'recordings' : 'file'} title={item.title} detail={formatDate(item.created_at)}
        action="select-recording" id={item.id}><Status value={item.status} /></RowLink>) :
        <p className="list-empty">Your recordings and transcripts will appear here.</p>}</Panel>
      <RecordingDetail entry={s.recording} processing={s.processing} provider={s.config.providers.interview} />
    </div>
  </>;
}

function Verification({ review, article }) {
  return <>
    <div className="review-grid">
      <Panel title="Evidence coverage"><div className="panel-pad">
        {review.unsupported.length ? <p className="notice warn">Missing or superseded evidence in paragraphs {review.unsupported.join(', ')}. Update these links before approval.</p> :
          <p className="notice good">Every paragraph links to active evidence.</p>}
        <p>{review.unverified.length} unverified or attributed claims · {review.omitted.length} omitted claims · {review.confidential} confidential source references.</p>
        <div className="evidence-links">{[...review.unverified, ...review.omitted].slice(0, 20).map(claim =>
          <Action key={claim.id} action="show-claim" id={claim.id} variant="tag">{claim.source}</Action>)}</div>
      </div></Panel>
      <Panel title="Open reporting items"><div className="panel-pad">
        <p>{review.discrepancies.length} unresolved discrepancies · {review.questions.length} follow-up questions.</p>
        {review.questions.slice(0, 5).map(q => <p key={q.id}>{q.question}</p>)}
        {review.discrepancies.length > 0 && <Action action="navigate-other-tab" id="discrepancies">Review discrepancies</Action>}
      </div></Panel>
    </div>
    <div className="approval-panel">
      <div><h3>Human editorial approval</h3><p>Review source attribution and remaining uncertainty before approving revision {article.current_version}.</p></div>
      {article.status === 'approved' ? <>
        <Badge tone="green">Approved</Badge><Action action="export" id="md">Markdown</Action><Action action="export" id="txt">Plain text</Action>
      </> : <Action action="approve" variant="primary">Approve revision</Action>}
    </div>
  </>;
}

function ArticleDraft({ article, claims, focusBlock }) {
  return <article className="paper">
    <div className="paper-head">
      <div><div className="eyebrow">EDITORIAL DRAFT · REVISION {article.current_version}</div><h2>{article.headline}</h2></div>
      <Action action="headline" variant="text">Edit headline</Action>
    </div>
    {article.blocks.map(item => <section key={item.position} className={`article-block${focusBlock === item.position + 1 ? ' focused' : ''}`}>
      <div className="block-meta"><span>Paragraph {item.position + 1} · {item.kind}</span>
        <Action action="block-edit" id={String(item.position + 1)} variant="text">Edit</Action></div>
      <p>{item.content}</p>
      <div className="evidence-links">{item.evidence.map((id, index) => {
        const claim = claims.find(c => c.id === id);
        return <Action key={id} action="show-claim" id={id} variant="tag" icon="file">
          {claim ? `Source ${index + 1} · ${claim.source}` : 'Superseded source'}
        </Action>;
      })}</div>
    </section>)}
  </article>;
}

function RevisionHistory({ article }) {
  return <Panel title="Revision history">
    {article.versions.map(item => <div key={item.version} className="revision">
      <div><strong>Revision {item.version} · {item.headline}</strong><p>{item.instruction} · {formatDate(item.created_at)}</p></div>
      {item.version === article.current_version ? <Badge tone="green">Current</Badge> :
        <Action action="restore" id={String(item.version)}>Restore</Action>}
    </div>)}
  </Panel>;
}

export function Editor({ s, onCaseChange }) {
  const chooser = <CaseChooser dashboard={s.dashboard} caseId={s.caseId} onCaseChange={onCaseChange} />;
  if (!s.ws) return <><div className="workspace-actions">{chooser}</div><Panel title="Article">
    <NoCase title="Choose an investigation to draft" /></Panel></>;
  const { article, claims, review } = s.ws;
  if (!article) return <>
    <div className="workspace-actions">{chooser}</div>
    <Panel title="Article"><Empty icon="editor" title="No draft yet" detail="Generate a structured draft from the investigation’s claims.">
      {claims.length ? <Action action="draft" variant="primary" icon="note">Generate draft</Action> : <Action action="document">Add evidence</Action>}
    </Empty></Panel>
  </>;
  const tabs = [['draft', 'Article'], ['revisions', `Revisions (${article.versions.length})`], ['review', 'Verification']];
  const active = tabs.some(([id]) => id === s.tab) ? s.tab : 'draft';
  return <>
    <div className="workspace-actions">{chooser}
      <div className="button-row">
        <Status value={article.status} /><Action action="undo">Undo</Action><Action action="regenerate">Regenerate</Action>
        <Action action="tab" id="review" variant="primary" icon="shield">Verification</Action>
      </div>
    </div>
    <TabBar tabs={tabs} active={active} />
    <div className="tab-body">
      {active === 'review' ? <Verification review={review} article={article} /> :
        active === 'revisions' ? <RevisionHistory article={article} /> : <ArticleDraft article={article} claims={claims} focusBlock={s.focusBlock} />}
    </div>
  </>;
}

export function History({ history, query }) {
  const { investigations, recordings } = history || { investigations: [], recordings: [] };
  return <>
    <form className="history-search" data-form="search">
      <label htmlFor="search"><Icon name="search" /><span className="sr-only">Search reporting history</span></label>
      <input key={query} id="search" name="query" defaultValue={query} placeholder="Search cases, articles or sources" maxLength={200} />
      <button type="submit" className="button primary">Search</button>
    </form>
    <div className="dashboard-grid">
      <Panel title="Investigations and articles">
        {investigations.length ? investigations.map(item => {
          const approved = item.article_status === 'approved';
          return <RowLink key={item.id} icon={approved ? 'editor' : 'investigations'} title={item.title}
            detail={item.headline || formatDate(item.updated_at)} action={approved ? 'open-editor' : 'open-case'} id={item.id}>
            <Status value={item.article_status || item.status} />
          </RowLink>;
        }) : <p className="list-empty">No matching investigations or articles.</p>}
      </Panel>
      <Panel title="Interviews and transcripts">
        {recordings.length ? recordings.map(item => <RowLink key={item.id} icon="recordings" title={item.title} detail={item.investigation_title}
          action="open-recording" id={`${item.investigation_id}:${item.id}`} />) : <p className="list-empty">No matching interviews.</p>}
      </Panel>
    </div>
  </>;
}

export function ReporterProfile({ config, profile: p, browser }) {
  if (!p) return <p className="subtle">Loading profile…</p>;
  const capabilities = [
    ['Wispr Flow commands', config.providers.commands], ['Browser speech recognition', browser],
    ['Deepgram transcription + diarization', config.providers.interview], ['Editorial reasoning', config.providers.reasoning]
  ];
  return <div className="dashboard-grid">
    <Panel title="Reporter settings">
      <form className="panel-pad stack" data-form="profile" key={`${p.name}:${p.language}:${p.personalization}:${p.cloud_reasoning}`}>
        <label>Display name<input name="name" maxLength={100} required defaultValue={p.name} /></label>
        <label>Voice language<select name="language" defaultValue={p.language}>
          <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option>
          <option value="te-IN">Telugu</option><option value="multi">Mixed (Wispr Flow)</option>
        </select></label>
        <label className="check"><input type="checkbox" name="personalization" defaultChecked={Boolean(p.personalization)} />
          <span>Learn style preferences from my approved articles.</span></label>
        <label className="check"><input type="checkbox" name="cloud_reasoning" defaultChecked={Boolean(p.cloud_reasoning)} />
          <span>Allow scoped non-confidential content to go to the configured reasoning provider.</span></label>
        <button type="submit" className="button primary">Save settings</button>
      </form>
    </Panel>
    <div className="stack">
      <Panel title="Provider availability"><div className="panel-pad capability-list">
        {capabilities.map(([label, up]) => <p key={label}><span>{label}</span><Badge tone={up ? 'green' : ''}>{up ? 'Available' : 'Unavailable'}</Badge></p>)}
        <p className="subtle">Provider status shows local configuration. Live service errors appear during the relevant action.</p>
      </div></Panel>
      <Panel title="Learned preferences"><div className="panel-pad"><div className="stack">
        {p.preferences.length ? p.preferences.map(item => {
          const term = item.key.startsWith('term:');
          return <p key={item.key}><strong>{term ? item.value : 'Short headlines'}</strong> · {term ? 'Local term' :
            `${item.value ? 'Enabled' : 'Collecting evidence'} · ${item.observations} approved reports`}{Boolean(item.approved) && ' · Explicit preference'}</p>;
        }) : <p className="subtle">Style signals appear after eligible articles are approved.</p>}
        <div className="button-row"><Action action="preferences">Set preferences</Action><Action action="reset-memory" variant="text">Reset</Action></div>
      </div></div></Panel>
      <Panel title="Privacy"><div className="panel-pad">
        <p>Local prototype. Use sample or authorized reporting material. Keep this workspace on localhost.</p>
        <Action action="private" icon="shield">Enter Private Mode</Action>
      </div></Panel>
    </div>
  </div>;
}
