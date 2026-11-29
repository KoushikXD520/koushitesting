import { VoiceController } from './voice.js';
import { forgetAudio, recoverAudio, rememberAudio } from './recovery.js';
import { action, content, esc, heading, sections, sidebar, topbar, voicePanel } from './views.js';

const $ = selector => document.querySelector(selector);
const dialog = $('#dialog');
const voiceHost = $('#voice-controls');
const sessionId = crypto.randomUUID();
const state = {
  config: { appName: 'Fieldnotes', providers: {} }, browser: VoiceController.browserAvailable,
  section: 'dashboard', sectionTabs: {}, tab: '', caseId: localStorage.getItem('fieldnotes-case') || '',
  ws: null, caseForWorkspace: '', profile: null, dashboard: null, recording: null, query: '', history: null,
  recoveries: [], uploads: new Map(), voice: { mode: 'assistant', status: 'Ready', enabled: false }
};
let activeCommand;
let activeTranscription;
let pulse;
let viewVersion = 0;

async function api(path, { method = 'GET', body, blob, signal } = {}) {
  const response = await fetch(path, { method, signal, headers: blob ? { 'Content-Type': blob.type } :
    body === undefined ? {} : { 'Content-Type': 'application/json' }, body: blob ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
const post = (path, body = {}, signal) => api(path, { method: 'POST', body, signal });
const patch = (path, body) => api(path, { method: 'PATCH', body });
const casePath = () => `/api/investigations/${state.caseId}`;
const articlePath = () => `/api/articles/${state.ws?.article?.id}`;
const brief = text => String(text || '').trim();

function toast(message, error = false) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.toggle('error', error);
  element.hidden = false;
  clearTimeout(pulse);
  pulse = setTimeout(() => { element.hidden = true; }, 5300);
}

function renderVoice() {
  const previous = $('#command');
  const focused = previous && document.activeElement === previous;
  const value = previous?.value;
  const selection = focused ? [previous.selectionStart, previous.selectionEnd] : null;
  voiceHost.innerHTML = voicePanel(state);
  const input = $('#command');
  if (value) input.value = value;
  if (focused) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(...selection);
  }
  motion(state.voice.amplitude || 0);
}

function motion(amplitude) {
  const bars = [...voiceHost.querySelectorAll('.bar')];
  const level = Math.min(9, Math.round(amplitude * 9));
  for (const bar of bars) bar.dataset.activity = level;
}

function render() {
  $('#sidebar').innerHTML = sidebar(state);
  $('#topbar').innerHTML = topbar(state);
  $('#workspace').innerHTML = heading(state);
  renderVoice();
  $('#content').innerHTML = content(state);
  document.title = `${sections[state.section]} · ${state.config.appName}`;
}

function applyVoice(change) {
  Object.assign(state.voice, change);
  if (Object.keys(change).length === 1 && 'amplitude' in change) motion(change.amplitude);
  else renderVoice();
}

const voice = new VoiceController(applyVoice, runCommand, recordSaved);

function changeCase(id) {
  if (id === state.caseId) return;
  state.caseId = id;
  state.ws = null;
  state.recording = null;
  state.recordingId = '';
  state.profileId = null;
  state.questionId = null;
  state.claimId = null;
  state.focusBlock = null;
  state.contextQuestion = null;
  state.sectionTabs = {};
  state.tab = '';
  if (id) localStorage.setItem('fieldnotes-case', id);
  else localStorage.removeItem('fieldnotes-case');
}

function setSection(section, tab) {
  if (!sections[section]) return;
  state.section = section;
  state.tab = tab || state.sectionTabs[section] || '';
  if (tab) state.sectionTabs[section] = tab;
}

async function refresh({ programmatic = false } = {}) {
  const version = ++viewVersion;
  const [dashboard, profile] = await Promise.all([api('/api/dashboard'), api('/api/profile')]);
  if (version !== viewVersion) return;
  state.dashboard = dashboard;
  state.profile = profile;
  if (state.caseId && !dashboard.investigations.some(item => item.id === state.caseId)) changeCase('');
  let id = state.caseId;
  if (!id && ['recordings', 'editor'].includes(state.section) && dashboard.investigations.length === 1) {
    changeCase(dashboard.investigations[0].id);
    id = state.caseId;
  }
  const primary = await Promise.all([
    id ? api(`/api/investigations/${id}`) : null,
    state.section === 'history' ? api(`/api/history?q=${encodeURIComponent(state.query)}`) : null
  ]);
  if (version !== viewVersion) return;
  [state.ws, state.history] = primary;
  if (state.section === 'recordings' && state.ws) {
    const rec = state.ws.recordings.find(item => item.id === state.recordingId) || state.ws.recordings[0];
    const result = rec ? await api(`/api/recordings/${rec.id}`) : null;
    if (version !== viewVersion) return;
    state.recordingId = rec?.id || '';
    state.recording = result;
  }
  render();
  if (programmatic && state.claimId && state.section === 'investigations' && state.tab === 'claims') {
    document.querySelector(`[data-claim="${CSS.escape(state.claimId)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

async function navigate(section, tab, id) {
  if (voice.mode === 'interview' && id && id !== state.caseId) {
    toast('Stop and save the active interview before switching investigations.', true);
    return;
  }
  if (id !== undefined) changeCase(id);
  setSection(section, tab);
  await refresh();
}

function privateMode() {
  activeCommand?.abort();
  activeTranscription?.abort();
  for (const controller of state.uploads.values()) controller.abort();
  voice.enterPrivate();
  applyVoice({ reply: 'Private Mode is active.', confirmation: false, transcript: '' });
  if (dialog.open) dialog.close();
}

async function runCommand(text, channel = 'manual') {
  if (!brief(text) || activeCommand) return;
  const controller = new AbortController();
  activeCommand = controller;
  if (voice.mode !== 'interview') applyVoice({ status: 'Processing', transcript: text, reply: '', error: '', confirmation: false });
  try {
    const response = await post('/api/command', { text, channel, sessionId, mode: voice.mode, investigationId: state.caseId,
      recordingId: state.recordingId, profileId: state.profileId, questionId: state.questionId, claimId: state.claimId }, controller.signal);
    if (controller.signal.aborted || response.ignored) return;
    if (response.effect === 'private') {
      privateMode();
      return;
    }
    if (response.investigationId) changeCase(response.investigationId);
    for (const key of ['recordingId', 'profileId', 'questionId', 'claimId', 'focusBlock', 'query']) {
      if (key in response) state[key] = response[key];
    }
    if (response.section) setSection(response.section, response.tab);
    applyVoice({ reply: response.message, confirmation: Boolean(response.confirmation), error: '' });
    if (response.effect === 'start') {
      const name = state.ws?.investigation.title || 'Interview';
      await voice.beginRecording(state.caseId, `Interview · ${name}`.slice(0, 180));
      await refresh();
      return;
    }
    if (response.effect === 'pause') return voice.pauseRecording();
    if (response.effect === 'resume') return voice.resumeRecording();
    if (response.effect === 'stop' || response.effect === 'assistant' && voice.mode === 'interview') return voice.finishRecording();
    if (response.effect === 'export') download(response.articleId, response.format);
    if (response.section) await refresh({ programmatic: true });
    if (response.effect === 'play') return playAudio(response.start, response.end);
    if (!controller.signal.aborted) voice.speak(response.message);
  } catch (error) {
    if (controller.signal.aborted) return;
    applyVoice({ reply: '', error: error.message });
    voice.speak(error.message);
  } finally {
    if (activeCommand === controller) activeCommand = null;
    if (voice.mode === 'private') applyVoice({ status: 'Microphone off' });
  }
}

function download(id, format) {
  const anchor = document.createElement('a');
  anchor.href = `/api/articles/${encodeURIComponent(id)}/export?format=${format === 'txt' ? 'txt' : 'md'}`;
  anchor.download = '';
  anchor.click();
}

function playAudio(start, end) {
  const audio = $('#audio-player');
  if (!audio) return;
  if (voice.enabled && voice.mode === 'assistant') {
    voice.stopRecognition();
    voice.talking = true;
    voice.update('Playing evidence');
    const resume = () => {
      voice.talking = false;
      if (voice.mode === 'assistant') voice.listen();
    };
    audio.addEventListener('pause', resume, { once: true });
    audio.addEventListener('ended', resume, { once: true });
    const removed = new MutationObserver(() => {
      if (!audio.isConnected) { removed.disconnect(); resume(); }
    });
    removed.observe($('#content'), { childList: true, subtree: true });
  }
  const seek = () => { if (typeof start === 'number') audio.currentTime = start; };
  if (audio.readyState) seek();
  else audio.addEventListener('loadedmetadata', seek, { once: true });
  if (typeof end === 'number') {
    const stop = () => {
      if (audio.currentTime >= end) {
        audio.pause();
        audio.removeEventListener('timeupdate', stop);
      }
    };
    audio.addEventListener('timeupdate', stop);
  }
  audio.play().catch(() => {
    if (voice.mode === 'assistant') {
      voice.talking = false;
      voice.listen();
    }
    toast('Use the audio player to start playback.');
  });
}

const textField = (label, name, value = '', max = 180, required = false, placeholder = '') => `<label>${label}
  <input name="${name}" maxlength="${max}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}></label>`;
const area = (label, name, value = '', max = 4000, required = false, placeholder = '') => `<label>${label}
  <textarea name="${name}" maxlength="${max}" rows="5" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
const check = (label, name, checked = false, required = false) => `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''} ${required ? 'required' : ''}><span>${label}</span></label>`;
const select = (label, name, list, current = '') => `<label>${label}<select name="${name}">${list.map(([id, option]) =>
  `<option value="${esc(id)}" ${id === current ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></label>`;
const languages = [['und', 'Unknown or mixed'], ['en', 'English'], ['hi', 'Hindi'], ['te', 'Telugu']];

function openDialog(kind, title, fields, { description = '', label = 'Save', id = '', danger = false } = {}) {
  dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div>
    <button class="close-dialog" type="button" data-action="close-dialog" aria-label="Close">×</button></div>
    <form class="stack" data-form="${kind}" data-id="${esc(id)}">${fields}<p class="form-error" aria-live="assertive"></p>
    <div class="dialog-actions">${action('Cancel', 'close-dialog')}<button class="button ${danger ? 'danger' : 'primary'}">${esc(label)}</button></div></form>`;
  if (!dialog.open) dialog.showModal();
}

function findItem(list, id) {
  const item = list?.find(value => value.id === id);
  if (!item) throw new Error('Choose an item from this investigation.');
  return item;
}

async function uploadRecording(item) {
  const controller = new AbortController();
  if (state.uploads.has(item.id)) return;
  state.uploads.set(item.id, controller);
  const query = new URLSearchParams({ consent: 'yes', title: item.title, duration: item.duration || '', uploadId: item.id });
  try {
    const record = await api(`/api/investigations/${item.investigationId}/audio?${query}`, { method: 'POST', blob: item.blob, signal: controller.signal });
    await forgetAudio(item.id).catch(() => {});
    state.recoveries = state.recoveries.filter(value => value.id !== item.id);
    if (state.caseId === item.investigationId && voice.mode !== 'private') {
      state.recordingId = record.id;
      setSection('recordings');
      await refresh();
    }
    toast('Original audio saved. Add a transcript or start diarization from Recordings.');
    return record;
  } finally {
    state.uploads.delete(item.id);
  }
}

async function recordSaved(item) {
  state.recoveries.push(item);
  try { await rememberAudio(item); }
  catch { toast('Browser storage is unavailable. Keep this tab open until the audio can be saved.', true); }
  if (item.localOnly || voice.mode === 'private') {
    toast('Microphone off. Captured audio is kept on this device for review.');
    if (state.section === 'recordings') $('#content').innerHTML = content(state);
    return;
  }
  try { await uploadRecording(item); }
  catch (error) {
    if (voice.mode !== 'private') toast('Audio remains on this device. Retry from Recordings when ready.', true);
    if (state.section === 'recordings') $('#content').innerHTML = content(state);
  }
  if (voice.mode === 'assistant') {
    voice.update(voice.enabled ? 'Listening' : 'Ready');
    voice.listen();
  }
}

async function handleClick(name, id) {
  if (name === 'start-voice') {
    const wispr = state.config.providers.commands;
    if (!wispr && !state.browser) throw new Error('No speech-recognition service is available. Use the typed command field.');
    const choices = [...(wispr ? [['wispr', 'Wispr Flow (preferred)']] : []), ...(state.browser ? [['browser', 'Browser speech recognition']] : [])];
    return openDialog('voice', 'Start a voice session', select('Command transcription', 'provider', choices, wispr ? 'wispr' : 'browser') +
      check('Allow the selected service to receive speech for voice commands.', 'consent', false, true) +
      (state.browser ? check('Allow browser speech recognition to receive interview speech for the “Hey Reporter” activation phrase. Get permission from all participants first.', 'wake') : ''),
    { description: 'After activation, speak normally and pause between commands. You can mute the microphone at any time.', label: 'Enable voice' });
  }
  if (name === 'private') return privateMode();
  if (name === 'close-dialog') return dialog.close();
  if (name === 'confirm' || name === 'cancel-confirm') return runCommand(name === 'confirm' ? 'confirm' : 'cancel');
  if (name === 'rec-toggle') return voice.status === 'Paused' ? voice.resumeRecording() : voice.pauseRecording();
  if (name === 'rec-stop') return voice.finishRecording();
  if (name === 'nav') {
    const [section, tab] = id.split(':');
    return navigate(section, tab, section === 'investigations' && !tab ? '' : undefined);
  }
  if (name === 'navigate-other-tab') return navigate('investigations', id);
  if (name === 'open-case' || name === 'open-editor') return navigate(name === 'open-case' ? 'investigations' : 'editor', undefined, id);
  if (name === 'tab') return navigate(state.section, id);
  if (name === 'select-recording') {
    state.recordingId = id;
    return refresh();
  }
  if (name === 'open-recording' || name === 'open-question') {
    const [caseId, itemId] = id.split(':');
    if (voice.mode === 'interview' && caseId !== state.caseId) throw new Error('Stop the active interview before switching investigations.');
    changeCase(caseId);
    if (name === 'open-recording') state.recordingId = itemId;
    else state.questionId = itemId;
    return navigate(name === 'open-recording' ? 'recordings' : 'investigations', name === 'open-question' ? 'questions' : undefined);
  }
  if (name === 'show-claim' || name === 'play-claim') {
    const claim = findItem([...state.ws.claims, ...state.ws.superseded], id);
    if (name === 'play-claim') {
      state.recordingId = claim.recording_id;
      await navigate('recordings');
      return playAudio(claim.start, claim.end);
    }
    state.claimId = id;
    setSection('investigations', 'claims');
    return refresh({ programmatic: true });
  }
  if (name === 'play-segment') {
    const segment = findItem(state.recording?.segments, id);
    return playAudio(segment.start, segment.end);
  }
  if (name === 'create') {
    if (voice.mode === 'interview') throw new Error('Stop the active interview first.');
    return openDialog('create', 'New investigation', textField('Title', 'title', '', 140, true) + area('Description', 'description', '', 3000), { label: 'Create investigation' });
  }
  if (name === 'case-edit') {
    const item = state.ws.investigation;
    return openDialog('case-edit', 'Investigation settings', textField('Title', 'title', item.title, 140, true) +
      area('Description', 'description', item.description, 3000) + select('Status', 'status', [['active', 'Active'], ['closed', 'Closed']], item.status) +
      action('Delete investigation…', 'delete-case', item.id, 'text danger-text'));
  }
  if (name === 'delete-case') {
    if (voice.mode === 'interview') throw new Error('Stop the active interview first.');
    return openDialog('delete-case', 'Delete investigation', textField('Re-enter the full title', 'title', '', 140, true), {
      label: 'Delete permanently', danger: true, description: 'This permanently deletes the investigation, original audio, source material and editorial history.'
    });
  }
  if (name === 'record') {
    if (voice.mode === 'private') throw new Error('Reactivate the microphone before starting an interview.');
    return runCommand('Start recording');
  }
  if (name === 'import') return openDialog('import', 'Import labelled transcript', (id ? '' : textField('Source title', 'title', '', 180, false, 'Imported transcript')) +
    select('Language', 'language', languages) + area('Speaker-labelled lines', 'transcript', '', 100000, true,
      'Speaker 1: The statement goes here.\n[00:04–00:12] Speaker 2: An optional timestamp makes audio searchable.'), {
    id, description: 'Enter one speaker-labelled segment per line. Timing is optional. The imported text is preserved.', label: 'Import transcript' });
  if (name === 'document') {
    if (!state.caseId) return navigate('investigations');
    return openDialog('document', 'Add evidence', select('Source type', 'kind', [['document', 'Document'], ['observation', 'Reporter observation']]) +
      textField('Source title', 'title', '', 180, true) + area('Source text', 'body', '', 40000, true) +
      textField('Location (optional)', 'location', '', 100) + textField('Period (optional)', 'period', '', 100), { label: 'Add evidence' });
  }
  if (name === 'upload') return openDialog('upload', 'Upload original audio', '<label>Audio file<input name="file" type="file" accept="audio/*,.webm,.wav,.mp3,.m4a,.ogg,.flac" required></label>' +
    textField('Recording title', 'title') + check('I have consent or authorization to store this recording.', 'consent', false, true),
    { description: 'Supported audio files up to 30 MB.', label: 'Upload audio' });
  if (name === 'transcribe') {
    if (voice.mode === 'private') throw new Error('Leave Private Mode before submitting audio for transcription.');
    return openDialog('transcribe', 'Transcribe with Deepgram', select('Audio language', 'language', languages) +
      check('I have permission to send this recording to Deepgram for transcription.', 'allowExternal', false, true), {
      description: 'Speaker labels and timestamps are generated after recording. Review any uncertain assignments.', label: 'Start transcription', id });
  }
  if (name === 'retry-audio') return uploadRecording(findItem(state.recoveries, id));
  if (name === 'discard-audio') return openDialog('discard-audio', 'Discard local recording', '', {
    id, label: 'Discard recording', danger: true, description: 'This permanently removes the copy waiting on this device.' });
  if (name === 'correct') {
    const segment = findItem(state.recording?.segments, id);
    return openDialog('correct', 'Review transcript segment', `<p class="notice">${esc(segment.original)}</p>` +
      area('Corrected transcript', 'correction', segment.correction || segment.original, 12000) +
      area('Translation (optional)', 'translation', segment.translation || '', 12000) + select('Original language', 'language', languages, segment.language) +
      check('Mark this segment reviewed.', 'reviewed', !segment.review), { id, label: 'Save correction', description: 'The original transcript and audio are preserved.' });
  }
  if (name === 'person-edit') {
    const item = findItem(state.ws.people, id);
    state.profileId = id;
    return openDialog('person-edit', 'Edit interviewee', textField('Name', 'name', item.name) + textField('Occupation or role', 'role', item.role) +
      textField('Organization', 'organization', item.organization) + textField('Relationship to the reporting', 'relationship', item.relationship) +
      area('Reporter observations', 'notes', item.notes) + check('Mark this source confidential.', 'confidential', item.confidential), { id });
  }
  if (name === 'claim-review') {
    const item = findItem(state.ws.claims, id);
    return openDialog('claim-review', 'Review claim', `<blockquote class="notice">“${esc(item.quotation)}”</blockquote>` +
      select('Verification', 'status', [['attributed', 'Attributed'], ['unverified', 'Unverified'], ['partly_supported', 'Partly supported'], ['verified', 'Independently verified by reporter']], item.verification) +
      area('Verification sources or reporter notes', 'notes', item.notes) + check('I independently verified this claim.', 'confirm'), { id });
  }
  if (name === 'question-answer') {
    const item = findItem(state.ws.questions, id);
    return openDialog('question-answer', 'Answer investigative question', `<p class="notice">${esc(item.question)}</p>` + area('Reporter clarification', 'answer', item.answer, 4000, true), { id });
  }
  if (name === 'discrepancy-review') return openDialog('discrepancy-review', 'Resolve discrepancy', area('Decision and supporting evidence', 'resolution', '', 4000, true) +
    check('I confirm this resolution as the reporter.', 'confirm', false, true), { id, label: 'Record resolution' });
  if (name === 'context-question') {
    state.contextQuestion = await post(`${casePath()}/context-question`);
    return refresh();
  }
  if (name === 'draft') return runCommand('Generate an article');
  if (name === 'regenerate') return openDialog('regenerate', 'Generate a new draft revision', '', { description: 'The current draft and its edit history will be preserved.', label: 'Generate revision' });
  if (name === 'undo') return runCommand('Undo that change');
  if (name === 'restore') return post(`${articlePath()}/restore`, { version: Number(id) }).then(() => refresh());
  if (name === 'headline') return openDialog('headline', 'Edit headline', textField('Headline', 'text', state.ws.article.headline, 180, true));
  if (name === 'block-edit') {
    const item = state.ws.article.blocks[Number(id) - 1];
    const sourceList = state.ws.claims.map(claim => check(`${esc(claim.source)} · ${esc(claim.content.slice(0, 100))}`, `evidence:${claim.id}`, item.evidence.includes(claim.id))).join('');
    return openDialog('block-edit', `Edit paragraph ${id}`, area('Paragraph', 'text', item.content, 5000, true) +
      `<fieldset><legend>Evidence supporting this paragraph</legend>${sourceList}</fieldset>` +
      check('I confirm this replacement and reviewed the selected evidence.', 'confirm', false, true), { id });
  }
  if (name === 'approve') {
    const article = state.ws.article;
    return openDialog('approve', `Approve revision ${article.current_version}`, check('I reviewed the evidence and acknowledge remaining reporting issues.', 'acknowledge', false, true), {
      id: String(article.current_version), description: 'Approval is recorded locally and enables export.', label: 'Approve revision' });
  }
  if (name === 'export') return download(state.ws.article.id, id);
  if (name === 'preferences') return openDialog('preferences', 'Set preferences',
    check('Use shorter headlines in new drafts.', 'prefer_short', state.profile.preferences.find(p => p.key === 'short_headlines')?.value) +
    textField('Preferred local term or spelling (optional)', 'term', '', 100));
  if (name === 'reset-memory') return runCommand('Reset my preferences');
}

async function handleForm(form) {
  const type = form.dataset.form;
  const id = form.dataset.id;
  const fields = new FormData(form);
  const get = name => fields.get(name) ?? '';
  if (type === 'command') {
    if (activeCommand) return;
    form.reset();
    return runCommand(get('text'));
  }
  if (type === 'search') {
    state.query = brief(get('query'));
    return refresh();
  }
  if (type === 'voice') {
    dialog.close();
    await voice.enable(get('provider'), state.profile?.language || 'en-IN', { interviewWake: fields.has('wake') });
    return;
  }
  if (type === 'create') {
    const result = await post('/api/investigations', { title: get('title'), description: get('description') });
    dialog.close();
    return navigate('investigations', 'case', result.id);
  }
  if (type === 'case-edit') await patch(casePath(), { title: get('title'), description: get('description'), status: get('status') });
  if (type === 'delete-case') {
    const result = await post(`${casePath()}/delete`, { title: get('title'), confirm: true });
    changeCase('');
    setSection('investigations');
    if (result.cleanup) toast('Investigation deleted. An orphaned audio file still requires file-system cleanup.', true);
  }
  if (type === 'import') {
    const result = await post(`${casePath()}/transcripts`, { recordingId: id, title: get('title'), transcript: get('transcript'), language: get('language') });
    state.recordingId = result.id;
    if (state.section === 'investigations') setSection('investigations', 'questions');
  }
  if (type === 'document') {
    await post(`${casePath()}/documents`, { title: get('title'), body: get('body'), kind: get('kind'), location: get('location'), period: get('period') });
    setSection('investigations', 'questions');
  }
  if (type === 'upload') {
    const file = get('file');
    if (!file?.size || file.size > 30 * 1024 * 1024) throw new Error('Choose an audio file up to 30 MB.');
    const fallbackMime = { webm: 'audio/webm', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac' }[file.name.split('.').at(-1).toLowerCase()];
    const blob = !file.type || file.type === 'video/webm' || file.type === 'video/mp4' ? file.slice(0, file.size, fallbackMime || file.type) : file;
    const item = { id: crypto.randomUUID(), investigationId: state.caseId, title: brief(get('title')) || file.name.slice(0, 180), blob };
    await uploadRecording(item);
  }
  if (type === 'transcribe') {
    dialog.close();
    const controller = new AbortController();
    activeTranscription = controller;
    state.processing = true;
    $('#content').innerHTML = content(state);
    try {
      await post(`/api/recordings/${id}/transcribe`, { language: get('language'), allowExternal: fields.has('allowExternal') }, controller.signal);
      toast('Speaker segments are ready for review.');
    } catch (error) {
      if (!controller.signal.aborted) toast(error.message, true);
    } finally {
      activeTranscription = null;
      state.processing = false;
      await refresh();
    }
    return;
  }
  if (type === 'discard-audio') {
    await forgetAudio(id);
    state.recoveries = state.recoveries.filter(item => item.id !== id);
  }
  if (type === 'correct') await patch(`/api/segments/${id}`, { correction: get('correction'), translation: get('translation'), language: get('language'), reviewed: fields.has('reviewed') });
  if (type === 'person-edit') await patch(`/api/interviewees/${id}`, { name: get('name'), role: get('role'), organization: get('organization'), relationship: get('relationship'), notes: get('notes'), confidential: fields.has('confidential') });
  if (type === 'claim-review') await patch(`/api/claims/${id}`, { status: get('status'), notes: get('notes'), confirm: fields.has('confirm') });
  if (type === 'question-answer') await patch(`/api/questions/${id}`, { answer: get('answer') });
  if (type === 'discrepancy-review') await patch(`/api/discrepancies/${id}`, { resolution: get('resolution'), confirm: fields.has('confirm') });
  if (type === 'headline') await post(`${articlePath()}/edit`, { type: 'headline', text: get('text') });
  if (type === 'block-edit') {
    const evidence = [...fields.keys()].filter(key => key.startsWith('evidence:')).map(key => key.slice(9));
    await post(`${articlePath()}/edit`, { type: 'replace_block', position: Number(id), text: get('text'), evidence, confirm: fields.has('confirm') });
    state.focusBlock = Number(id);
  }
  if (type === 'regenerate') {
    dialog.close();
    return runCommand('Generate an article');
  }
  if (type === 'approve') await post(`${articlePath()}/approve`, { confirm: true, acknowledge: fields.has('acknowledge'), version: Number(id) });
  if (type === 'profile') {
    const before = state.profile.language;
    state.profile = await patch('/api/profile', { name: get('name'), language: get('language'),
      personalization: fields.has('personalization'), cloud_reasoning: fields.has('cloud_reasoning') });
    if (voice.enabled && voice.mode === 'assistant' && before !== state.profile.language) {
      await voice.enable(voice.provider, state.profile.language, { interviewWake: voice.interviewWake });
    }
  }
  if (type === 'preferences') await patch('/api/profile', { personalization: true, prefer_short: fields.has('prefer_short'), ...(brief(get('term')) ? { term: get('term') } : {}) });
  if (dialog.open) dialog.close();
  await refresh();
  toast(type === 'approve' ? 'Human approval recorded.' : 'Saved to the workspace.');
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  handleClick(button.dataset.action, button.dataset.id || '').catch(error => toast(error.message, true));
});
document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const submitter = event.submitter;
  if (submitter) submitter.disabled = true;
  handleForm(form).catch(error => {
    const message = form.querySelector('.form-error');
    if (message && form.isConnected) message.textContent = error.message;
    else toast(error.message, true);
  }).finally(() => { if (submitter) submitter.disabled = false; });
});
document.addEventListener('change', event => {
  if (event.target.dataset.select === 'case') navigate(state.section, undefined, event.target.value).catch(error => toast(error.message, true));
});
document.addEventListener('keydown', event => {
  if (event.altKey && event.shiftKey && event.code === 'KeyM') {
    event.preventDefault();
    privateMode();
  }
});
window.addEventListener('pagehide', () => {
  if (voice.capture) voice.finishRecording(true);
  voice.shutdown();
});

let lastElapsed = 0;
setInterval(() => {
  if (voice.mode !== 'interview' || !voice.capture) return;
  const capture = voice.capture;
  const next = Math.floor(((capture.pauseStart || performance.now()) - capture.started - capture.paused) / 1000);
  if (next !== lastElapsed) {
    lastElapsed = next;
    applyVoice({ elapsed: next });
  }
}, 500);

render();
Promise.all([api('/api/config'), recoverAudio().catch(() => [])]).then(([config, recoveries]) => {
  state.config = config;
  state.recoveries = recoveries;
  return refresh();
}).catch(error => {
  state.loadError = error.message;
  render();
});
