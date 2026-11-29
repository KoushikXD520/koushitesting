import { VoiceController } from './voice.js';
import { forgetAudio, recoverAudio, rememberAudio } from './recovery.js';
import { flushSync } from 'react-dom';

const $ = selector => document.querySelector(selector);
const sessionId = crypto.randomUUID();
const state = {
  config: { appName: 'Fieldnotes', providers: {} }, browser: VoiceController.browserAvailable,
  section: 'dashboard', sectionTabs: {}, tab: '', caseId: localStorage.getItem('fieldnotes-case') || '',
  ws: null, profile: null, dashboard: null, recording: null, query: '', history: null,
  recoveries: [], uploads: new Map(), modal: null, toast: null, voice: { mode: 'assistant', status: 'Ready', enabled: false }
};
let activeCommand;
let activeTranscription;
let pulse;
let viewVersion = 0;
let dialogSerial = 0;

function externalValue(initial) {
  let current = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(value) {
      if (Object.is(current, value)) return;
      current = value;
      for (const listener of listeners) listener();
    }
  };
}

export const workspace = externalValue({ ...state, voice: { ...state.voice } });
export const meter = externalValue(0);

function render(commit = false) {
  const publish = () => workspace.set({ ...state, voice: { ...state.voice } });
  if (commit) flushSync(publish);
  else publish();
}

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

export function toast(message, error = false) {
  state.toast = { message, error };
  render();
  clearTimeout(pulse);
  pulse = setTimeout(() => {
    state.toast = null;
    render();
  }, 5300);
}

function applyVoice({ amplitude, ...change }) {
  if (amplitude !== undefined) meter.set(amplitude);
  if (Object.keys(change).length) {
    Object.assign(state.voice, change);
    if (change.recording !== undefined) state.voice.elapsed = 0;
    render();
  }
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
  if (!['dashboard', 'investigations', 'recordings', 'editor', 'history', 'profile'].includes(section)) return;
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
  render(true);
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

export function privateMode() {
  activeCommand?.abort();
  activeTranscription?.abort();
  for (const controller of state.uploads.values()) controller.abort();
  voice.enterPrivate();
  applyVoice({ reply: 'Private Mode is active.', confirmation: false, transcript: '' });
  dismissDialog();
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

function openDialog(kind, id = '', payload = {}) {
  state.modal = { kind, id, payload, serial: ++dialogSerial, error: '' };
  render();
}

export function dismissDialog() {
  if (!state.modal) return;
  state.modal = null;
  render();
}

export function reportFormError(form, error) {
  if (state.modal?.kind === form.dataset.form && form.isConnected && form.closest('dialog')) {
    state.modal = { ...state.modal, error: error.message };
    render();
  } else {
    toast(error.message, true);
  }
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
    render();
    return;
  }
  try { await uploadRecording(item); }
  catch (error) {
    if (voice.mode !== 'private') toast('Audio remains on this device. Retry from Recordings when ready.', true);
    render();
  }
  if (voice.mode === 'assistant') {
    voice.update(voice.enabled ? 'Listening' : 'Ready');
    voice.listen();
  }
}

export async function handleClick(name, id) {
  if (name === 'start-voice') {
    const wispr = state.config.providers.commands;
    if (!wispr && !state.browser) throw new Error('No speech-recognition service is available. Use the typed command field.');
    return openDialog('voice', '', { wispr, browser: state.browser });
  }
  if (name === 'private') return privateMode();
  if (name === 'close-dialog') return dismissDialog();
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
    return openDialog('create');
  }
  if (name === 'case-edit') return openDialog('case-edit', '', state.ws.investigation);
  if (name === 'delete-case') {
    if (voice.mode === 'interview') throw new Error('Stop the active interview first.');
    return openDialog('delete-case');
  }
  if (name === 'record') {
    if (voice.mode === 'private') throw new Error('Reactivate the microphone before starting an interview.');
    return runCommand('Start recording');
  }
  if (name === 'import') return openDialog('import', id);
  if (name === 'document') return state.caseId ? openDialog('document') : navigate('investigations');
  if (name === 'upload') return openDialog('upload');
  if (name === 'transcribe') {
    if (voice.mode === 'private') throw new Error('Leave Private Mode before submitting audio for transcription.');
    return openDialog('transcribe', id);
  }
  if (name === 'retry-audio') return uploadRecording(findItem(state.recoveries, id));
  if (name === 'discard-audio') return openDialog('discard-audio', id);
  if (name === 'correct') return openDialog('correct', id, findItem(state.recording?.segments, id));
  if (name === 'person-edit') {
    state.profileId = id;
    return openDialog('person-edit', id, findItem(state.ws.people, id));
  }
  if (name === 'claim-review') return openDialog('claim-review', id, findItem(state.ws.claims, id));
  if (name === 'question-answer') return openDialog('question-answer', id, findItem(state.ws.questions, id));
  if (name === 'discrepancy-review') return openDialog('discrepancy-review', id);
  if (name === 'context-question') {
    state.contextQuestion = await post(`${casePath()}/context-question`);
    return refresh();
  }
  if (name === 'draft') return runCommand('Generate an article');
  if (name === 'regenerate') return openDialog('regenerate');
  if (name === 'undo') return runCommand('Undo that change');
  if (name === 'restore') return post(`${articlePath()}/restore`, { version: Number(id) }).then(() => refresh());
  if (name === 'headline') return openDialog('headline', '', state.ws.article);
  if (name === 'block-edit') return openDialog('block-edit', id, { block: state.ws.article.blocks[Number(id) - 1], claims: state.ws.claims });
  if (name === 'approve') return openDialog('approve', String(state.ws.article.current_version));
  if (name === 'export') return download(state.ws.article.id, id);
  if (name === 'preferences') return openDialog('preferences', '', { short: state.profile.preferences.find(p => p.key === 'short_headlines')?.value });
  if (name === 'reset-memory') return runCommand('Reset my preferences');
}

export async function handleForm(form) {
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
    dismissDialog();
    await voice.enable(get('provider'), state.profile?.language || 'en-IN', { interviewWake: fields.has('wake') });
    return;
  }
  if (type === 'create') {
    const result = await post('/api/investigations', { title: get('title'), description: get('description') });
    dismissDialog();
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
    dismissDialog();
    const controller = new AbortController();
    activeTranscription = controller;
    state.processing = true;
    render();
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
    dismissDialog();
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
  dismissDialog();
  await refresh();
  toast(type === 'approve' ? 'Human approval recorded.' : 'Saved to the workspace.');
}

export function chooseCase(id) {
  navigate(state.section, undefined, id).catch(error => toast(error.message, true));
}

export function startWorkspace() {
  const shortcuts = event => {
    if (event.altKey && event.shiftKey && event.code === 'KeyM') {
      event.preventDefault();
      privateMode();
    }
  };
  const shutdown = () => {
    if (voice.capture) voice.finishRecording(true);
    voice.shutdown();
  };
  document.addEventListener('keydown', shortcuts);
  window.addEventListener('pagehide', shutdown);

  const clock = setInterval(() => {
    if (voice.mode !== 'interview' || !voice.capture) return;
    const capture = voice.capture;
    const next = Math.floor(((capture.pauseStart || performance.now()) - capture.started - capture.paused) / 1000);
    if (next !== state.voice.elapsed) applyVoice({ elapsed: next });
  }, 500);

  Promise.all([api('/api/config'), recoverAudio().catch(() => [])]).then(([config, recoveries]) => {
    state.config = config;
    state.recoveries = recoveries;
    return refresh();
  }).catch(error => {
    state.loadError = error.message;
    render();
  });

  return () => {
    document.removeEventListener('keydown', shortcuts);
    window.removeEventListener('pagehide', shutdown);
    clearInterval(clock);
    clearTimeout(pulse);
    shutdown();
  };
}
