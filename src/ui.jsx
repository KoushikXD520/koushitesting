import { useSyncExternalStore } from 'react';

export const sections = {
  dashboard: 'Overview',
  investigations: 'Investigations',
  recordings: 'Recordings',
  editor: 'News Editor',
  history: 'Reporting History',
  profile: 'Personal Profile'
};

const symbols = {
  dashboard: '▦', investigations: '▱', recordings: '◉', editor: '▤', history: '◴', profile: '♙', mic: '♩',
  plus: '+', arrow: '↗', forward: '→', shield: '◈', note: '✎', alert: '△', search: '⌕', file: '▤', waveform: '⌁'
};
export const statusLabels = {
  attributed: 'Attributed', unverified: 'Unverified', partly_supported: 'Partly supported', verified: 'Verified by reporter',
  active: 'Active', closed: 'Closed', draft: 'Draft', approved: 'Approved', open: 'Needs review', explained: 'Possible explanation',
  resolved: 'Resolved', saved: 'Audio saved', transcribed: 'Transcript ready', transcript: 'Imported', processing: 'Processing',
  failed: 'Retry available'
};

export function formatTime(seconds) {
  return Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : 'Untimed';
}

export function formatDate(value) {
  return value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
}

export function Icon({ name, extra = '' }) {
  return <span className={`icon icon-${name}${extra ? ` ${extra}` : ''}`} aria-hidden="true">{symbols[name]}</span>;
}

export function Badge({ children, tone = '' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Status({ value }) {
  const tone = ['open', 'explained', 'failed'].includes(value) ? 'warm' :
    ['verified', 'approved', 'active', 'resolved', 'transcribed'].includes(value) ? 'green' : '';
  return <Badge tone={tone}>{statusLabels[value] || value}</Badge>;
}

export function Action({ children, action, id, variant = 'secondary', icon }) {
  return <button type="button" className={`button ${variant}`} data-action={action} data-id={id || undefined}>
    {icon && <Icon name={icon} />}{children}
  </button>;
}

export function Panel({ title, actions, children, detail }) {
  return <section className="panel">
    <div className="panel-header">
      <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
      {actions}
    </div>
    {children}
  </section>;
}

export function Empty({ icon, title, detail, children }) {
  return <div className="empty"><Icon name={icon} extra="empty-icon" /><h3>{title}</h3><p>{detail}</p>{children}</div>;
}

export function NoCase({ title }) {
  return <Empty icon="investigations" title={title} detail="Open an investigation to continue.">
    <Action action="nav" id="investigations">View investigations</Action>
  </Empty>;
}

export function TabBar({ tabs, active }) {
  return <div className="tabs" aria-label="Workspace views">
    {tabs.map(([id, label]) => <button type="button" key={id} data-action="tab" data-id={id}
      aria-current={id === active ? 'page' : undefined}>{label}</button>)}
  </div>;
}

export function RowLink({ icon, title, detail, action, id, children }) {
  return <button type="button" className="row-link" data-action={action} data-id={id}>
    <span className="row-icon"><Icon name={icon} /></span>
    <span className="row-copy"><strong>{title}</strong>{detail && <small>{detail}</small>}</span>
    {children}<Icon name="forward" extra="row-arrow" />
  </button>;
}

export function Sidebar({ config, profile, section }) {
  return <aside id="sidebar" className="sidebar">
    <button type="button" className="brand" data-action="nav" data-id="dashboard">
      <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <span><strong>{config.appName}</strong><small>REPORTING WORKSPACE</small></span>
    </button>
    <div className="rail-body">
      <div className="rail-label">WORKSPACE</div>
      <nav aria-label="Workspace">
        {Object.entries(sections).map(([id, label]) => <button type="button" key={id} aria-label={label}
          className={`rail-link${section === id ? ' selected' : ''}`}
          aria-current={section === id ? 'page' : undefined} data-action="nav" data-id={id}>
          <Icon name={id} /><span>{label}</span>{section === id && <i />}
        </button>)}
      </nav>
    </div>
    <div className="rail-bottom">
      <div className="local-marker"><Icon name="shield" /><span><strong>Local workspace</strong><small>Prototype · single journalist</small></span></div>
      <button type="button" className="rail-user" data-action="nav" data-id="profile">
        <span className="avatar">{profile?.name?.[0] || 'L'}</span>
        <span><strong>{profile?.name || 'Local journalist'}</strong><small>Personal profile</small></span>
        <span className="user-arrow">›</span>
      </button>
    </div>
  </aside>;
}

export function Topbar({ config, section }) {
  const providers = config.providers;
  return <header id="topbar" className="topbar">
    <div className="breadcrumb">
      <Icon name="dashboard" />
      <button type="button" className="plain" data-action="nav" data-id="dashboard">Workspace</button>
      {section !== 'dashboard' && <><span className="crumb-separator">/</span><strong>{sections[section]}</strong></>}
    </div>
    <div className="top-actions">
      <span className="capability"><i />{providers.commands && providers.interview && providers.reasoning ? 'Providers configured' : 'Limited mode'}</span>
      <Action action="create" icon="plus" variant="primary">New investigation</Action>
    </div>
  </header>;
}

export function Heading({ section, ws }) {
  if (section === 'dashboard') return <div id="workspace" className="page-heading">
    <div className="eyebrow">NEWSROOM OVERVIEW</div>
    <h1>Your reporting desk<span>.</span></h1>
    <p>Follow the evidence, compare accounts, and turn reporting into a sourced draft.</p>
  </div>;
  const descriptions = {
    investigations: ws?.investigation.description || 'Keep sources, evidence and open questions together.',
    recordings: 'Listen to original audio and review speaker-labelled transcripts.',
    editor: 'Draft from evidence, track revisions and review before export.',
    history: 'Find past investigations, interviews and approved work.',
    profile: 'Manage learned preferences and voice privacy.'
  };
  const title = section === 'investigations' ? ws?.investigation.title || sections[section] : sections[section];
  const category = ws && ['investigations', 'recordings', 'editor'].includes(section)
    ? section === 'investigations' ? 'INVESTIGATION WORKSPACE' : ws.investigation.title
    : 'REPORTING WORKSPACE';
  return <div id="workspace" className="page-heading compact">
    <div className="eyebrow">{category}</div><h1>{title}</h1><p>{descriptions[section]}</p>
  </div>;
}

function VoiceBars({ live, meter }) {
  const amplitude = useSyncExternalStore(meter.subscribe, meter.getSnapshot);
  const level = Math.min(9, Math.round(amplitude * 9));
  return <div className={`voice-wave${live ? ' is-live' : ''}`}>
    {Array.from({ length: 31 }, (_, index) => <i key={index} className="bar" data-activity={level} />)}
  </div>;
}

function VoiceActions({ interview, privacy, voice }) {
  if (interview) return <>
    <Action action="rec-toggle" variant="voice-secondary">{voice.status === 'Paused' ? 'Resume' : 'Pause'}</Action>
    <Action action="rec-stop" variant="voice-action">Stop &amp; save</Action>
    <Action action="private" variant="voice-secondary" icon="shield">Mute now</Action>
  </>;
  const start = privacy || !voice.enabled;
  return <>
    <Action action={start ? 'start-voice' : 'private'} variant="voice-action" icon={start ? 'mic' : 'shield'}>
      {privacy ? 'Reactivate voice' : voice.enabled ? 'Mute microphone' : 'Start voice session'}
    </Action>
    {!privacy && !voice.enabled && <Action action="private" variant="voice-secondary" icon="shield">Mute</Action>}
  </>;
}

function VoiceReadout({ voice }) {
  if (voice.confirmation) return <>
    <strong>{voice.reply}</strong>{' '}
    <Action action="confirm" variant="voice-action small">Confirm</Action>
    <Action action="cancel-confirm" variant="voice-secondary small">Cancel</Action>
  </>;
  if (voice.error) return <span className="voice-error">{voice.error}</span>;
  if (voice.reply || voice.transcript) return <span>
    {voice.transcript && <span className="transcript-line">{voice.transcript}</span>}
    {voice.reply && <strong>{voice.reply}</strong>}
  </span>;
  return <span>Try <strong>“Create an investigation about…”</strong></span>;
}

export function VoicePanel({ voice, section, meter }) {
  const interview = voice.mode === 'interview';
  const privacy = voice.mode === 'private';
  const label = privacy ? 'Private Mode' : interview ? 'Interview Mode' : 'Assistant Mode';
  const live = ['Listening', 'Hearing speech', 'Recording'].includes(voice.status) && (voice.enabled || interview);
  let detail = 'Speak to open an investigation, review evidence or edit a draft.';
  if (privacy) detail = 'Microphone capture is off. Reactivate voice when you are ready.';
  if (interview) detail = voice.wake ? 'To give a recording command, begin with “Hey Reporter”.' :
    'Original audio is captured. Use the recording controls below.';
  return <section id="voice-controls" aria-label="Voice workspace">
    <div className={`voice-card ${section === 'dashboard' ? 'voice-feature' : 'voice-compact'}${privacy ? ' voice-private' : ''}`}>
      <div className="voice-grid">
        <div className="voice-text">
          <div className="voice-meta"><Icon name={privacy ? 'shield' : 'waveform'} /><strong>VOICE WORKSPACE</strong><span className="voice-mode">{label}</span></div>
          <h2>{privacy ? 'Microphone off.' : interview ? 'Interview in progress.' : 'Your voice leads the way.'}</h2><p>{detail}</p>
          <div className="voice-buttons"><VoiceActions interview={interview} privacy={privacy} voice={voice} /></div>
        </div>
        <div className="voice-art" aria-hidden="true">
          <VoiceBars live={live} meter={meter} />
          <span className={`voice-signal${live ? ' live' : ''}`}><i />{voice.status}
            {interview && voice.elapsed ? ` · ${formatTime(voice.elapsed)}` : ''}</span>
        </div>
      </div>
      <div className="voice-lower">
        <form className="command-form" data-form="command">
          <label className="sr-only" htmlFor="command">Type a command</label>
          <Icon name="forward" />
          <input id="command" name="text" autoComplete="off" placeholder={interview ? 'Type a recording command' : 'Or type a command…'}
            maxLength={4000} required />
          <button type="submit" className="command-send" title="Send command" aria-label="Send command">↵</button>
        </form>
        <div className="voice-readout" aria-live="polite"><VoiceReadout voice={voice} /></div>
      </div>
    </div>
  </section>;
}

export function CaseChooser({ dashboard, caseId, onCaseChange }) {
  if (!dashboard?.investigations?.length) return null;
  return <label className="case-chooser">Investigation
    <select data-select="case" value={caseId} onChange={event => onCaseChange(event.target.value)}>
      <option value="">Choose an investigation</option>
      {dashboard.investigations.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>
  </label>;
}

const metrics = [
  ['investigations', 'Active investigations', 'investigations', 'investigations'],
  ['recordings', 'Audio recordings', 'recordings', 'recordings'],
  ['alert', 'Unresolved discrepancies', 'investigations:discrepancies', 'discrepancies'],
  ['editor', 'Article drafts', 'editor', 'drafts']
];

export function Dashboard({ dashboard, loadError }) {
  if (!dashboard) return <div className="panel loading" role="status">{loadError || 'Loading the workspace…'}</div>;
  const { counts, investigations, questions, recordings, articles } = dashboard;
  const rows = investigations.filter(item => item.status === 'active').slice(0, 4);
  return <>
    <div className="metrics">
      {metrics.map(([icon, label, target, key]) => <button className="metric" type="button" key={key} data-action="nav" data-id={target}>
        <div className="metric-top"><span><Icon name={icon} /></span><Icon name="arrow" extra="metric-arrow" /></div>
        <strong>{counts[key]}</strong><small>{label}</small>
      </button>)}
    </div>
    <div className="dashboard-grid">
      <Panel title="Active investigations" actions={<Action action="nav" id="investigations" variant="text" icon="forward">View all</Action>}>
        {rows.length ? rows.map(item => <RowLink key={item.id} icon="investigations" title={item.title}
          detail={`${item.recordings} source records · ${item.claims} claims`} action="open-case" id={item.id}><Status value={item.status} /></RowLink>) :
          <Empty icon="investigations" title="No investigations yet" detail="Create a case to bring interviews, claims and open questions together.">
            <Action action="create" icon="plus">Create investigation</Action>
          </Empty>}
      </Panel>
      <Panel title="Follow-up questions">
        {questions.length ? questions.slice(0, 3).map(item => <RowLink key={item.id} icon="alert" title={item.question}
          detail={item.investigation_title} action="open-question" id={`${item.investigation_id}:${item.id}`} />) :
          <div className="radar-empty"><Icon name="alert" /><strong>No open questions yet</strong><p>Follow-up questions appear as you add evidence.</p></div>}
      </Panel>
    </div>
    <div className="dashboard-grid minor-grid">
      <Panel title="Recent recordings">
        {recordings.length ? recordings.slice(0, 3).map(item => <RowLink key={item.id} icon="recordings" title={item.title}
          detail={item.investigation_title} action="open-recording" id={`${item.investigation_id}:${item.id}`} />) :
          <p className="list-empty">Saved audio and transcripts will appear here.</p>}
      </Panel>
      <Panel title="Recent articles">
        {articles.length ? articles.slice(0, 3).map(item => <RowLink key={item.id} icon="editor" title={item.headline}
          detail={statusLabels[item.status]} action="open-editor" id={item.investigation_id} />) :
          <p className="list-empty">Evidence-linked drafts will appear here.</p>}
      </Panel>
    </div>
  </>;
}
