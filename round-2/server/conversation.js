import { AppError, consent, find, now, optional, required, touch, uid } from './store.js';
import { answerQuestion, readClaims, saveDocument, saveProfile, saveTranscript } from './investigation.js';
import { approveArticle, editArticle, generateArticle, getArticle, restoreArticle } from './editorial.js';
import { profile, saveSettings, searchHistory } from './memory.js';

const assistant = ['assistant'];
const anyMode = ['assistant', 'interview', 'private'];
export const actionSchema = {
  create: { fields: ['name'], modes: assistant }, rename: { fields: ['name'], modes: assistant },
  open: { fields: ['name'], modes: assistant }, navigate: { fields: ['section'], modes: assistant },
  start: { modes: assistant, confirm: 'Did all participants consent to this recording?' },
  pause: { modes: ['interview'] }, resume: { modes: ['interview'] }, stop: { modes: ['interview'] },
  private: { modes: anyMode }, assistant: { modes: anyMode }, contradictions: { modes: assistant }, unresolved_claims: { modes: assistant },
  compare: { modes: assistant }, next_question: { modes: assistant }, answer: { fields: ['text'], modes: assistant },
  profile: { modes: assistant }, identify: { fields: ['speaker', 'name'], modes: assistant },
  note: { fields: ['text'], modes: assistant }, statement: { fields: ['speaker', 'text'], modes: assistant },
  recordings: { modes: assistant }, play: { modes: assistant }, evidence: { modes: assistant },
  summary: { modes: assistant }, draft: { modes: assistant },
  shorten_headline: { modes: assistant }, shorten_and_include: { fields: ['source'], modes: assistant },
  include_source: { fields: ['source'], modes: assistant }, move_source: { fields: ['source', 'position'], modes: assistant },
  rewrite_opening: { modes: assistant }, shorten_article: { modes: assistant, confirm: 'Apply the concise edit and retain all sourced accounts?' },
  exclude: { fields: ['position'], modes: assistant, confirm: 'Exclude this paragraph from the draft?' },
  translate: { fields: ['language'], modes: assistant, confirm: 'Replace the current draft with a translation for editorial review?' },
  undo: { modes: assistant }, restore: { fields: ['position'], modes: assistant }, review: { modes: assistant },
  approve: { modes: assistant, confirm: 'Approve this revision and acknowledge the remaining items shown in verification?' },
  export: { modes: assistant, confirm: 'Download the approved article?' }, history: { modes: assistant },
  preferences: { modes: assistant }, shorten_preference: { modes: assistant }, remember_term: { fields: ['text'], modes: assistant },
  enable_memory: { modes: assistant, confirm: 'Allow this workspace to learn from your approved articles?' },
  disable_memory: { modes: assistant }, reset_memory: { modes: assistant, confirm: 'Reset learned preferences and their training observations?' }
};
const editActions = new Set(['shorten_headline', 'shorten_and_include', 'include_source', 'move_source', 'rewrite_opening', 'shorten_article', 'exclude', 'translate']);
const sections = ['dashboard', 'investigations', 'recordings', 'editor', 'history', 'profile'];
const ordinal = value => ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, one: 1, two: 2, three: 3, four: 4, five: 5 })[value] || Number(value);
const response = (message, extra = {}) => ({ message, ...extra });
const matched = (text, expression) => text.match(expression)?.[1]?.trim();

export function interviewInstruction(text) {
  return text.match(/^hey[\s,]+(?:field\s*notes|reporter)[\s,]+(.+)$/i)?.[1]?.trim() || '';
}

export function parseIntent(raw) {
  const text = raw.trim().replace(/[.!?]+$/, '').replace(/^(?:hey\s+(?:field\s*notes|reporter)[,\s]+|please\s+|could you\s+|can you\s+|i(?:'d| would) like (?:you )?to\s+)/i, '');
  const say = (action, fields = {}) => ({ action, ...fields });
  let value;
  if (/\b(?:go private|stop listening|mute (?:the )?(?:microphone|mic)|private mode)\b|निजी मोड|सुनना बंद|ప్రైవేట్ మోడ్/i.test(text)) return say('private');
  if (/\bassistant mode\b/i.test(text)) return say('assistant');
  if (/^(?:start|begin|record)(?: (?:an?|the|new))? (?:recording|interview)(?: recording)?$|^start recording\b|रिकॉर्डिंग शुरू|రికార్డింగ్ ప్రారంభ/i.test(text)) return say('start');
  if (/^(?:pause|hold)(?: the)? (?:recording|interview)$|^pause$/i.test(text)) return say('pause');
  if (/^(?:resume|continue)(?: the)? (?:recording|interview)$|^resume$/i.test(text)) return say('resume');
  if (/^(?:stop|end|finish)(?: the)? (?:recording|interview)$|^stop and save$/i.test(text)) return say('stop');
  if ((value = matched(text, /(?:create|start|open)\s+(?:a |an |another )?(?:new\s+)?investigation\s+(?:(?:about|on|into|called|titled)\s+)(.+)/i)) &&
      !/^open\s+(?!.*\bnew\b)/i.test(text)) return say('create', { name: value });
  if ((value = matched(text, /(?:नई जांच|जांच शुरू करो|జరిపే విచారణ|దర్యాప్తు ప్రారంభించు)[:\s]+(.+)/u))) return say('create', { name: value });
  if ((value = matched(text, /rename (?:this |the |my )?investigation (?:to |as )?(.+)/i))) return say('rename', { name: value });
  if (/^(?:open|show|find|retrieve)\b.*\b(?:previous|past|reporting history)\b.*\binvestigation\b/i.test(text)) {
    return say('history', { text: matched(text, /\b(?:about|on|into|for)\s+(.+)/i) || '' });
  }
  if ((value = matched(text, /^(?:open|show|switch to|retrieve|find)\s+(?:my |the )?investigation(?:\s+(?:about|on|called))?\s+(.+)/i))) return say('open', { name: value });
  if (/\b(?:unresolved|unverified|open)\s+claims\b/i.test(text)) return say('unresolved_claims');
  if (/\b(?:unresolved|open)\s+(?:contradictions|discrepancies)|(?:show|review|open).*\b(?:contradictions|discrepancies)\b/i.test(text)) return say('contradictions');
  if (/\bcompare\b.*\b(?:statements|accounts|claims|said)\b/i.test(text)) return say('compare');
  if ((value = matched(text, /^(?:answer (?:that|the|this) question(?: with)?|clarification|yes[, ]+they were)\s*[: ,]?\s+(.+)/i))) return say('answer', { text: value });
  if (/\b(?:what (?:should|can) i ask|next question|investigative question|follow-up|what should i verify)\b/i.test(text)) return say('next_question');
  const assignment = text.match(/\b(speaker\s+(?:zero|one|two|three|four|five|\d+))\s+(?:is|was|as)\s+(.+)/i);
  if (assignment) {
    const firstName = assignment[2].split(/\s+and\s+speaker\s+/i)[0];
    return say('identify', { speaker: assignment[1], name: firstName, additional: assignment[2].slice(firstName.length) });
  }
  if ((value = matched(text, /^(?:add|save|dictate|record)\s+(?:a |an |my )?(?:reporter |field )?observation(?: that)?[ :]+(.+)/i))) return say('note', { text: value });
  const statement = text.match(/^(?:(?:add|save|dictate)\s+(?:a\s+)?statement (?:from |by |for )?)?([^:]{1,100})(?::|\s+said(?: that)?)\s+(.+)/i);
  if (statement && (/^(?:add|save|dictate)\b/i.test(text) || /\s+said(?: that)?\s+/i.test(text))) return say('statement', { speaker: statement[1], text: statement[2] });
  if (/\b(?:play|listen to)\b.*\b(?:audio|evidence|recording|interview|statement)\b/i.test(text)) {
    const section = matched(text, /\b(?:paragraph|block)\s+(\d+|one|two|three)\b/i) || matched(text, /\b(first|second|third|fourth|fifth)\s+paragraph/i);
    if (section) return say('play', { position: ordinal(section.toLowerCase()) });
    if (/\b(?:that evidence|that statement|this evidence|this statement)\b/i.test(text)) return say('play', { text: 'selected evidence' });
    return say('play', { text: /\bprevious\b/i.test(text) ? 'previous' : matched(text, /\b(?:from|called|titled)\s+(.+)/i) || '' });
  }
  if (/\b(?:show|open|retrieve|view)\b.*\b(?:evidence|source)\s+(?:behind|for)\b/i.test(text)) return say('evidence', { position: ordinal(matched(text, /\b(?:paragraph|block)\s+(\d+|one|two|three)\b/i) || matched(text, /\b(first|second|third|fourth|fifth)\s+paragraph/i) || '1') });
  if (/\b(?:summari[sz]e|summary)\b.*\binterview\b|\binterview\b.*\bsummary\b|साक्षात्कार का सारांश|ఇంటర్వ్యూ సారాంశం/i.test(text)) return say('summary', { language: /telugu|తెలుగు/i.test(text) ? 'te' : /hindi|हिंदी/i.test(text) ? 'hi' : 'en' });
  if (/^(?:have i interviewed|find interviews? with|search(?: reporting)? history for)\s+(.+)/i.test(text)) return say('history', { text: matched(text, /^(?:have i interviewed|find interviews? with|search(?: reporting)? history for)\s+(.+)/i) });
  if (/^(?:open|update|show)(?: me)? (?:the )?(?:profile (?:of|for)\s+|interviewee\s+)(.+)/i.test(text)) return say('profile', { text: matched(text, /(?:profile (?:of|for)|interviewee)\s+(.+)/i) });
  if (/\b(?:draft|generate|write|create|prepare)\b.*\b(?:final article|verification review|editorial review)\b/i.test(text)) return say('review');
  if (/\b(?:approve|finalize|finalise)\b.*\b(?:draft|article|revision)\b/i.test(text)) return say('approve');
  if (/\b(?:export|download)\b.*\b(?:article|draft|markdown|text)\b/i.test(text)) return say('export', { text: /\b(?:txt|plain text)\b/i.test(text) ? 'txt' : 'md' });
  if (/\b(?:draft|generate|write|create)\b.*\b(?:article|news story|story draft)\b/i.test(text)) return say('draft');
  const source = matched(text, /\b(?:include|add|move|bring in)\s+(?:the\s+)?(.+?)(?:[’']s(?:\s+(?:original\s+)?(?:statement|response|account|quote))?|(?:\s+to\s+)|$)/i);
  const shorten = /\b(?:shorten|make\b.*\bshorter|trim|condense)\b.*\bheadline\b|\bheadline\b.*\bshorter\b/i.test(text);
  if (shorten && source) return say('shorten_and_include', { source });
  if (shorten) return say('shorten_headline');
  const paragraph = matched(text, /\b(first|second|third|fourth|fifth)\s+paragraph\b|\bparagraph\s+(\d+)/i) || matched(text, /\bparagraph\s+(\d+)/i);
  if (source && /^move /i.test(text) && paragraph) return say('move_source', { source, position: ordinal(paragraph.toLowerCase()) });
  if (source && /\b(?:original statement|response|account|quote)\b/i.test(text) && !/^add (?:a )?statement/i.test(text)) return say('include_source', { source });
  if (/\b(?:rewrite|revise|rework)\b.*\b(?:opening|first paragraph|lead|lede)\b/i.test(text)) return say('rewrite_opening');
  if (/\b(?:remove|exclude|delete)\b.*\bparagraph\b/i.test(text) && paragraph) return say('exclude', { position: ordinal(paragraph.toLowerCase()) });
  if (/\b(?:more concise|shorten (?:the |this )?article)\b/i.test(text)) return say('shorten_article');
  if (/\btranslate\b/i.test(text) && (value = matched(text, /\b(telugu|hindi|english)\b/i))) return say('translate', { language: { telugu: 'te', hindi: 'hi', english: 'en' }[value.toLowerCase()] });
  if (/^undo\b/i.test(text)) return say('undo');
  if ((value = matched(text, /\brestore (?:version|revision) (\d+)\b/i))) return say('restore', { position: Number(value) });
  if (/\b(?:show|open|prepare)\b.*\b(?:verification|final review|editorial review)\b/i.test(text)) return say('review');
  if (/\b(?:prefer|use)\b.*\bshort(?:er)? headlines?\b/i.test(text)) return say('shorten_preference');
  if ((value = matched(text, /^(?:remember|learn) (?:the )?(?:local )?(?:name|term|spelling)\s+(.+)/i))) return say('remember_term', { text: value });
  if (/\breset\b.*\b(?:memory|preferences)\b/i.test(text)) return say('reset_memory');
  if (/\b(?:enable|turn on)\b.*\b(?:memory|personalization)\b/i.test(text)) return say('enable_memory');
  if (/\b(?:disable|turn off)\b.*\b(?:memory|personalization)\b/i.test(text)) return say('disable_memory');
  if (/\b(?:my|show|manage|open)\b.*\bpreferences\b/i.test(text)) return say('preferences');
  if ((value = matched(text, /^(?:go (?:back )?to|show(?: me)?|open|switch to|take me to)(?: the| my)?\s+(dashboard|overview|investigations|recordings|news editor|editor|reporting history|history|personal profile|profile)$/i))) {
    const alias = { overview: 'dashboard', 'news editor': 'editor', 'reporting history': 'history', 'personal profile': 'profile' };
    return say('navigate', { section: alias[value.toLowerCase()] || value.toLowerCase() });
  }
  if (/\b(?:previous|latest|last)\s+(?:interview|recording)\b/i.test(text)) return say('recordings', { text: /\bprevious\b/i.test(text) ? 'previous' : 'latest' });
  return null;
}

export function createInvestigation(store, input) {
  const id = uid();
  const title = required(input.title, 'Investigation title', 140);
  const description = optional(input.description, 'Description', 3000);
  store.run('INSERT INTO investigations(id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, title, description, now(), now());
  return find(store, 'investigations', id);
}

function normalizeSpeaker(label) {
  return label.toLowerCase().replace(/\b(one|two|three|four|five)\b/g, word => ordinal(word));
}

function shortResponse(text, limit = 370) {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

function selection(store, ctx) {
  if (!ctx.investigationId) throw new AppError('Open or create an investigation first.');
  return find(store, 'investigations', ctx.investigationId);
}

function articleSelection(store, ctx) {
  const investigation = selection(store, ctx);
  const article = store.get('SELECT * FROM articles WHERE investigation_id=?', investigation.id);
  if (!article) throw new AppError('Generate an article for this investigation first.');
  return article;
}

function preferredRecording(store, id, currentId, ref) {
  const rows = store.all('SELECT * FROM recordings WHERE investigation_id=? ORDER BY created_at DESC, rowid DESC', id);
  if (ref === 'previous') {
    const position = rows.findIndex(row => row.id === currentId);
    return rows[position + 1];
  }
  if (ref && ref !== 'latest') {
    const matches = rows.filter(row => row.title.toLowerCase().includes(ref.toLowerCase()));
    if (matches.length > 1) throw new AppError('Several recordings match. Give a more specific title.');
    if (matches.length) return matches[0];
    if (ref === 'latest audio') return rows.find(row => row.audio_file);
    return null;
  }
  return (ref === 'latest' ? rows[0] : rows.find(row => row.id === currentId)) ?? rows[0];
}

function validateIntent(intent) {
  if (!intent || !Object.hasOwn(actionSchema, intent.action)) return null;
  const schema = actionSchema[intent.action];
  if (schema.fields?.some(field => field === 'position' ? !Number.isInteger(intent[field]) || intent[field] < 1 :
    typeof intent[field] !== 'string' || !intent[field].trim() || intent[field].length > 4000)) return null;
  if (intent.action === 'navigate' && !sections.includes(intent.section)) return null;
  for (const field of ['name', 'section', 'source', 'text', 'speaker', 'language']) {
    if (intent[field] !== undefined && (typeof intent[field] !== 'string' || intent[field].length > 4000)) return null;
  }
  if (intent.position !== undefined && (!Number.isInteger(intent.position) || intent.position < 1)) return null;
  return intent;
}

export function makeConversation(store, providers) {
  const pending = new Map();
  async function execute(intent, ctx, signal) {
    const { action } = intent;
    const route = (message, section, extra = {}) => response(message, { section, ...extra });
    if (action === 'private') return response('Private Mode is active. Microphone capture has stopped.', { effect: 'private' });
    if (action === 'assistant') return response(ctx.mode === 'private' ? 'Use Reactivate voice to reopen the microphone.' : 'Assistant Mode is ready.',
      ctx.mode === 'private' ? {} : { effect: 'assistant' });
    if (action === 'navigate') return route(`Opened ${intent.section === 'editor' ? 'the News Editor' : intent.section}.`, intent.section);
    if (action === 'create') {
      const item = createInvestigation(store, { title: intent.name });
      return route(`Created ${item.title}. You can record an interview or dictate an observation.`, 'investigations', { investigationId: item.id });
    }
    if (action === 'open') {
      const rows = searchHistory(store, intent.name).investigations.filter(row => row.title.toLowerCase().includes(intent.name.toLowerCase()));
      const match = rows.find(row => row.title.toLowerCase() === intent.name.toLowerCase()) || (rows.length === 1 && rows[0]);
      if (!match) throw new AppError(rows.length ? 'Several investigations match. Give the exact title.' : 'No investigation matches that title.');
      return route(`Opened ${match.title}.`, 'investigations', { investigationId: match.id });
    }
    if (action === 'history') {
      const found = searchHistory(store, intent.text || '');
      return route(found.investigations.length || found.recordings.length ? 'I found matching reporting history.' : 'No matching reporting history was found.',
        'history', { query: intent.text || '' });
    }
    if (['preferences', 'enable_memory', 'disable_memory', 'reset_memory', 'shorten_preference', 'remember_term'].includes(action)) {
      if (action === 'enable_memory') saveSettings(store, { personalization: true });
      if (action === 'disable_memory') saveSettings(store, { personalization: false });
      if (action === 'reset_memory') saveSettings(store, { reset: true });
      if (action === 'shorten_preference') saveSettings(store, { personalization: true, prefer_short: true });
      if (action === 'remember_term') saveSettings(store, { term: intent.text });
      return route('Opened your local preferences.', 'profile');
    }
    if (['pause', 'resume', 'stop'].includes(action)) return response({ pause: 'Recording paused.', resume: 'Recording resumed.', stop: 'Saving the recording.' }[action], { effect: action });
    const investigation = selection(store, ctx);
    const id = investigation.id;
    if (action === 'start') {
      consent(store, id, 'interview_recording_confirmed');
      return route('Interview recording authorized.', 'recordings', { effect: 'start', investigationId: id });
    }
    if (action === 'rename') {
      const title = required(intent.name, 'Investigation title', 140);
      store.run('UPDATE investigations SET title=? WHERE id=?', title, id);
      touch(store, id);
      return route(`Renamed the investigation to ${title}.`, 'investigations');
    }
    if (action === 'unresolved_claims') {
      const count = readClaims(store, id).filter(claim => claim.verification !== 'verified').length;
      return route(`${count} ${count === 1 ? 'claim still needs' : 'claims still need'} independent verification.`, 'investigations', { tab: 'unverified' });
    }
    if (['contradictions', 'compare', 'next_question', 'answer'].includes(action)) {
      const next = store.get("SELECT * FROM questions WHERE investigation_id=? AND active=1 AND answer='' ORDER BY priority, rowid LIMIT 1", id);
      if (action === 'answer') {
        const target = ctx.questionId ? find(store, 'questions', ctx.questionId) : next;
        if (!target || target.investigation_id !== id) throw new AppError('Select a question from this investigation.');
        answerQuestion(store, target.id, { answer: intent.text });
        const follow = store.get("SELECT * FROM questions WHERE investigation_id=? AND active=1 AND answer='' ORDER BY priority, rowid LIMIT 1", id);
        return route(follow ? `Clarification saved. ${follow.question}` : 'Clarification saved.', 'investigations',
          { tab: 'questions', questionId: follow?.id || null });
      }
      const total = store.get("SELECT COUNT(*) AS n FROM discrepancies WHERE investigation_id=? AND active=1 AND status!='resolved'", id).n;
      const question = next ? ` ${next.question}` : '';
      const message = action === 'next_question' ? next?.question || 'There are no pending questions. Add more evidence to continue.' :
        total ? `${total} ${total === 1 ? 'discrepancy needs' : 'discrepancies need'} review.${question}` : 'No unresolved discrepancies were identified in the current evidence.';
      return route(message, 'investigations', { tab: action === 'next_question' ? 'questions' : 'discrepancies', questionId: next?.id || null });
    }
    if (action === 'note' || action === 'statement') {
      if (action === 'note') saveDocument(store, id, { title: 'Dictated reporter observation', body: intent.text, kind: 'observation' });
      else saveTranscript(store, id, { title: 'Dictated statements', transcript: `${intent.speaker}: ${intent.text.replace(/\r?\n/g, ' ')}` });
      const next = store.get("SELECT * FROM questions WHERE investigation_id=? AND active=1 AND answer='' ORDER BY priority, rowid LIMIT 1", id);
      return route(next ? `Saved. ${next.question}` : 'Saved to this investigation.', 'investigations',
        { tab: next ? 'questions' : 'claims', questionId: next?.id || null });
    }
    if (action === 'identify' || action === 'profile') {
      const candidates = store.all('SELECT * FROM interviewees WHERE investigation_id=? ORDER BY rowid DESC', id);
      if (action === 'identify') {
        const recording = preferredRecording(store, id, ctx.recordingId);
        if (!recording) throw new AppError('Open the recording whose speakers you want to identify.');
        const match = label => candidates.find(row => row.recording_id === recording.id &&
          normalizeSpeaker(row.label) === normalizeSpeaker(label));
        const assignments = [{ target: match(intent.speaker), name: intent.name }];
        if (intent.additional) {
          const more = intent.additional.match(/^\s+and\s+speaker\s+(\w+)\s+(?:is|was|as)\s+(.+)$/i);
          if (!more) throw new AppError('Give a separate name for each speaker.');
          assignments.push({ target: match(`speaker ${more[1]}`), name: more[2] });
        }
        if (assignments.some(item => !item.target || item.name.length > 180)) throw new AppError('Check the speaker labels and names in the selected recording.');
        for (const item of assignments) saveProfile(store, item.target.id, { name: item.name });
        return route(`Updated ${assignments.length} ${assignments.length === 1 ? 'speaker' : 'speakers'}.`, 'investigations',
          { tab: 'people', profileId: assignments[0].target.id });
      }
      const name = typeof intent.text === 'string' ? intent.text.toLowerCase() : '';
      const matches = /^(?:that person|them|that source)$/.test(name) ?
        candidates.filter(row => row.id === ctx.profileId) :
        candidates.filter(row => [row.name, row.role, row.label].some(field => field && field.toLowerCase().includes(name)));
      if (matches.length !== 1) throw new AppError('Which interviewee? Give a specific name or open their profile first.');
      return route('Opened the interviewee profile.', 'investigations', { tab: 'people', profileId: matches[0].id });
    }
    if (action === 'play' && (intent.position || intent.text === 'selected evidence')) {
      const ids = intent.position ? getArticle(store, articleSelection(store, ctx).id).blocks[intent.position - 1]?.evidence : [ctx.claimId];
      const candidates = readClaims(store, id, true).filter(claim => ids?.includes(claim.id) && claim.has_audio);
      if (candidates.length !== 1) throw new AppError(candidates.length ?
        'More than one recording supports that paragraph. Open the relevant source and ask to play that evidence.' : 'The selected evidence has no playable audio.');
      const claim = candidates[0];
      return route(claim.start === null ? 'Playing the source recording. This claim has no timestamp.' : 'Playing the evidence segment.',
        'recordings', { recordingId: claim.recording_id, effect: 'play', start: claim.start, end: claim.end });
    }
    if (['recordings', 'play', 'summary'].includes(action)) {
      const rec = preferredRecording(store, id, ctx.recordingId, intent.text);
      if (!rec) throw new AppError('No matching recording was found.');
      if (action === 'play' && !rec.audio_file) throw new AppError('The selected recording has a transcript only.');
      if (action === 'summary') {
        const claims = readClaims(store, id).filter(item => item.recording_id === rec.id).slice(0, 3);
        if (!claims.length) throw new AppError('Add a transcript first.');
        let summary = claims.map(item => `${item.source}: ${shortResponse(item.content, 180)}`).join(' ');
        if (intent.language && intent.language !== 'en') {
          if (!providers.features.reasoning || !profile(store).cloud_reasoning || claims.some(item => item.confidential)) {
            throw new AppError('Translation requires external reasoning and non-confidential material.');
          }
          const result = await providers.json(`Translate these attributed statements into ${intent.language}. Return {"summary":"..."}.`, { evidence: claims.map(c => ({ source: c.source, text: c.content })) }, signal);
          summary = required(result?.summary, 'Translated summary', 2500);
        }
        return route(shortResponse(summary), 'recordings', { recordingId: rec.id });
      }
      return route(action === 'play' ? `Playing ${rec.title}.` : `Opened ${rec.title}.`, 'recordings',
        { recordingId: rec.id, effect: action === 'play' ? 'play' : undefined });
    }
    if (action === 'draft') {
      const result = await generateArticle(store, providers, id, signal);
      return route(result.warning || 'Draft generated with source links.', 'editor', { tab: 'draft' });
    }
    const article = articleSelection(store, ctx);
    if (editActions.has(action)) {
      await editArticle(store, providers, article.id, { ...intent, type: action, confirm: true }, signal);
      return route('Draft updated and a revision was saved.', 'editor', { tab: 'draft', focusBlock: intent.position || (action === 'rewrite_opening' ? 1 : null) });
    }
    if (action === 'undo' || action === 'restore') {
      restoreArticle(store, article.id, intent.position, action === 'undo');
      return route(action === 'undo' ? 'Undid the last change.' : 'Restored that revision as a new version.', 'editor');
    }
    if (action === 'review') return route('Review the evidence, unresolved discrepancies and remaining verification before approval.', 'editor', { tab: 'review' });
    if (action === 'approve') {
      approveArticle(store, article.id, { version: ctx.approvalVersion, acknowledge: true, confirm: true });
      return route('Human approval was recorded. You can export this revision.', 'editor');
    }
    if (action === 'export') {
      if (article.status !== 'approved') throw new AppError('Approve this article before exporting.');
      return route('Downloading the approved article.', 'editor', { effect: 'export', articleId: article.id, format: intent.text === 'txt' ? 'txt' : 'md' });
    }
    if (action === 'evidence') {
      const target = getArticle(store, article.id).blocks[(intent.position || 1) - 1];
      if (!target?.evidence?.length) throw new AppError('No evidence is linked to that paragraph.');
      return route('Opened the evidence linked to that paragraph.', 'investigations', { tab: 'claims', claimId: target.evidence[0] });
    }
    throw new AppError('Try a more specific instruction.');
  }

  return async function command(input, signal) {
    const ctx = {
      mode: ['assistant', 'interview', 'private'].includes(input.mode) ? input.mode : 'assistant',
      investigationId: typeof input.investigationId === 'string' ? input.investigationId : '',
      recordingId: typeof input.recordingId === 'string' ? input.recordingId : '',
      profileId: typeof input.profileId === 'string' ? input.profileId : '',
      claimId: typeof input.claimId === 'string' ? input.claimId : '',
      questionId: typeof input.questionId === 'string' ? input.questionId : ''
    };
    let text = required(input.text, 'Instruction', 4000);
    if (ctx.mode === 'interview' && input.channel !== 'manual') {
      text = interviewInstruction(text);
      if (!text) return { ignored: true };
    }
    if (ctx.mode === 'private' && input.channel !== 'manual') return { ignored: true };
    const key = typeof input.sessionId === 'string' && /^[\w-]{12,80}$/.test(input.sessionId) ? input.sessionId : '';
    const confirmation = /^(?:yes|confirm|i confirm|yes[, ]+i confirm|consent confirmed|everyone agreed|yes[, ]+everyone (?:agreed|consented)|no|cancel|never mind)[.!]?$/i;
    if (confirmation.test(text) && key) {
      const requested = pending.get(key);
      if (!requested || Date.now() > requested.expires) {
        pending.delete(key);
        return response('There is no current action to confirm.');
      }
      pending.delete(key);
      if (/^(?:no|cancel|never mind)/i.test(text)) return response('Cancelled.');
      if (requested.ctx.mode !== ctx.mode || requested.ctx.investigationId !== ctx.investigationId) {
        return response('The workspace or mode changed. Ask for the action again.');
      }
      return execute(requested.intent, requested.ctx, signal);
    }
    if (key) pending.delete(key);
    let intent = validateIntent(parseIntent(text));
    let warning;
    if (!intent && ctx.mode === 'assistant' && providers.features.reasoning && profile(store).cloud_reasoning) {
      try {
        const options = Object.entries(actionSchema).filter(([action, schema]) => schema.modes.includes(ctx.mode) && action !== 'private')
          .map(([action, schema]) => [action, schema.fields || []]);
        const result = await providers.json('Map the reporter instruction to exactly one listed application action. Return {"action":"...","name":"...","section":"...","source":"...","text":"...","position":1,"speaker":"...","language":"..."}, with only relevant fields. Use no action for unclear or unsupported facts.',
          { instruction: text, options, sections }, signal);
        if (result) {
          const { action, name, section, source, text: argument, position, speaker, language } = result;
          intent = validateIntent({ action, name, section, source, text: argument, position, speaker, language });
        }
      } catch {
        warning = 'Reasoning is unavailable. Try a shorter instruction or use the manual controls.';
      }
    }
    if (signal?.aborted) throw new AppError('The command was cancelled.', 409);
    if (!intent) return response(warning || (/^(?:add|insert|include)\b/i.test(text) ?
      'I could not find an evidence-linked edit for that instruction. Add the missing source or select evidence in the editor.' :
      'I need a more specific instruction. Try “Create an investigation about…” or “Show unresolved contradictions.”'));
    const schema = actionSchema[intent.action];
    if (!schema.modes.includes(ctx.mode)) return response(ctx.mode === 'interview' ? 'Use “Hey Reporter, stop recording” before opening another workspace.' :
      'Exit Private Mode before using voice actions.');
    if (schema.confirm) {
      if (!key) throw new AppError('Start a command session to confirm this action.');
      if (intent.action === 'start') selection(store, ctx);
      if (intent.action === 'approve') ctx.approvalVersion = articleSelection(store, ctx).current_version;
      if (pending.size > 200) for (const [id, item] of pending) if (item.expires <= Date.now()) pending.delete(id);
      if (pending.size >= 500) throw new AppError('Too many pending confirmations. Try again shortly.', 429);
      pending.set(key, { intent, ctx, expires: Date.now() + 90000 });
      return response(schema.confirm, { confirmation: true, ...(intent.action === 'approve' ? { section: 'editor', tab: 'review' } : {}) });
    }
    return execute(intent, ctx, signal);
  };
}
