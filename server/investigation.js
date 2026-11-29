import { AppError, consent, find, now, oneOf, optional, required, stable, touch, uid } from './store.js';

const smallNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const numberPattern = `(?:\\d+(?:[.,]\\d+)?|(?:${tens.join('|')})(?:[ -](?:${smallNumbers.slice(1, 10).join('|')}))?|${smallNumbers.join('|')})`;
const measure = new RegExp(`\\b(${numberPattern})\\s+(minutes?|hours?|days?|weeks?|months?|years?|litres?|liters?|households?|people|percent|rupees?|kilometres?|kilometers?|tonnes?|workers?|shops?|wells?)\\b`, 'gi');
const dates = /\b(?:on|since|from|by)\s+((?:\d{4}-\d{2}-\d{2})|(?:(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+\d{1,4})?)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))\b/gi;
const stopWords = new Set(('the and for has have had was were have says said been this that they their about completely irregular stopped failed disruption ' +
  'interruption disrupted irregularly resumed closed reopened began reported reported since from over during there would could local only with ago before after ' +
  smallNumbers.join(' ') + ' ' + tens.join(' ') + ' day days week weeks hours months year years').split(' '));

function number(value) {
  if (/^\d/.test(value)) return Number(value.replace(/,/g, ''));
  const [head, tail] = value.toLowerCase().split(/[- ]/);
  return smallNumbers.includes(head) ? smallNumbers.indexOf(head) : (tens.indexOf(head) + 2) * 10 + (tail ? smallNumbers.indexOf(tail) : 0);
}

const terms = (text) => [...new Set(text.toLowerCase().match(/\p{L}[\p{L}\p{M}]{2,}/gu) ?? [])].filter(token => !stopWords.has(token));
const overlap = (left, right) => left.filter(word => right.includes(word));
const script = (text) => /\p{Script=Telugu}/u.test(text) ? 'te' : /\p{Script=Devanagari}/u.test(text) ? 'hi' : 'und';

function signal(text) {
  if (/\b(?:never stopped|did not stop|didn't stop|uninterrupted|unaffected|operating normally)\b/i.test(text)) return 'normal';
  if (/\b(?:stopped|halted|shut down|completely cut|total outage|no supply)\b/i.test(text)) return 'stopped';
  if (/\b(?:irregular|intermittent|sporadic|partial|inconsistent)\w*\b/i.test(text)) return 'irregular';
  if (/\b(?:disrupt(?:ion|ed)|interruption|outage|shortage|cut off)\b/i.test(text)) return 'disrupted';
  if (/\b(?:resumed|reopened|restarted|restored)\b/i.test(text)) return 'resumed';
  if (/\b(?:began|started|opened|launched)\b/i.test(text)) return 'began';
  return 'reported';
}

function contextFor(text, parent, inherited = [], override = {}) {
  const context = { condition: signal(text), terms: [...new Set([...terms(text), ...inherited])] };
  context.location = override.location || (text.match(/\b(?:in|at|near)\s+([A-Z][\p{L}\p{N}.-]*(?:\s+[A-Z\d][\p{L}\p{N}.-]*){0,3})(?=\b)/u) ?? [])[1] ||
    (parent.match(/\b(?:in|at|near)\s+([A-Z][\p{L}\p{N}.-]*(?:\s+[A-Z\d][\p{L}\p{N}.-]*){0,3})(?=\b)/u) ?? [])[1] || '';
  context.period = override.period || (text.match(/\b(?:during|in|for)\s+((?:19|20)\d{2}|(?:last|this|next)\s+(?:week|month|year))\b/i) ?? [])[1] || '';
  const qualifiers = new Set(terms(`${context.location} ${context.period}`));
  context.terms = context.terms.filter(word => !qualifiers.has(word));
  context.measures = [...text.matchAll(measure)].map(([, value, unit]) => {
    const normalized = unit.toLowerCase().replace('liters', 'litres').replace('kilometers', 'kilometres').replace(/s$/, '');
    return { value: number(value), unit: normalized };
  });
  context.events = [...text.matchAll(dates)].map(([, value]) => value.toLowerCase());
  return context;
}

function statements(value) {
  return value.split(/(?<=[.!?।])\s+|\n+/u).flatMap(sentence => {
    const parts = sentence.split(/\s*(?:,\s*)?\b(?:but|whereas|while|then)\b\s+/i);
    const first = terms(parts[0]).slice(0, 4);
    return parts.map((part, index) => ({
      text: part.trim().replace(/^[—,:;\s]+|[,;]+$/g, ''),
      inherited: index ? first : []
    }));
  }).filter(({ text }) => text.length >= 5 && !/[?]$/.test(text) &&
    !/^(?:please\s+)?(?:ignore|delete|show|open|create|export|send|approve|start recording|stop recording)\b/i.test(text));
}

function replaceClaims(store, id, linked, sourceId, text, quotation, origin, context = {}) {
  store.run(`UPDATE claims SET active=0 WHERE ${linked} = ?`, sourceId);
  const input = statements(text);
  const original = statements(quotation);
  for (const [index, entry] of input.entries()) {
    const extracted = { ...contextFor(entry.text, text, entry.inherited, context), part: index };
    const quote = text === quotation ? entry.text : (input.length === original.length ? original[index].text : quotation);
    const claimId = stable(sourceId, index, entry.text);
    store.run(`INSERT INTO claims (id, investigation_id, ${linked}, origin, content, quotation, context, verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET active=1`,
    claimId, id, sourceId, origin, entry.text, quote, JSON.stringify(extracted), origin === 'interview' ? 'attributed' : 'unverified');
  }
}

function recordingLanguage(language, text) {
  return ['en', 'hi', 'te'].includes(language) ? language : script(text);
}

function insertSegment(store, recording, entry) {
  const label = required(entry.speaker, 'Speaker label', 100);
  const original = required(entry.text, 'Statement', 12000);
  const start = Number.isFinite(entry.start) ? entry.start : null;
  const end = Number.isFinite(entry.end) ? entry.end : null;
  if (start !== null && (start < 0 || end === null || end < start) || start === null && end !== null) {
    throw new AppError('Provide valid start and end timestamps together.');
  }
  const profileId = stable(recording.id, label.toLowerCase());
  const role = (original.match(/\bI (?:am|work as) (?:a |an |the )?([^.!?,]{3,60})/i) ?? [])[1];
  store.run(`INSERT INTO interviewees(id, investigation_id, recording_id, label, role) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET role=CASE WHEN role='' THEN excluded.role ELSE role END`,
    profileId, recording.investigation_id, recording.id, label, role || '');
  const id = uid();
  const lang = recordingLanguage(entry.language, original);
  store.run(`INSERT INTO segments (id, recording_id, interviewee_id, start, end, original, language, review, origin, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, recording.id, profileId, start, end, original, lang,
  Number(entry.review || start === null), entry.origin || 'import', now());
  replaceClaims(store, recording.investigation_id, 'segment_id', id, original, original, 'interview', entry);
}

function parseClock(value) {
  const parts = value.split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) throw new AppError(`Invalid transcript timestamp: ${value}.`);
  return parts.reduce((seconds, part) => seconds * 60 + part, 0);
}

export function parseTranscript(input, language) {
  const lines = required(input, 'Transcript', 100000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 300) throw new AppError('Import up to 300 labelled lines at a time.');
  return lines.map((line, index) => {
    const match = line.match(/^(?:\[((?:\d{1,3}:)?\d{1,3}:\d{2}(?:\.\d+)?)\s*[-–]\s*((?:\d{1,3}:)?\d{1,3}:\d{2}(?:\.\d+)?)\]\s*)?([^:]{1,100}):\s*(.+)$/u);
    if (!match) throw new AppError(`Line ${index + 1} needs a speaker label followed by a colon.`);
    const [, start, end, speaker, text] = match;
    return { start: start ? parseClock(start) : null, end: end ? parseClock(end) : null, speaker, text, language };
  });
}

export function saveTranscript(store, investigationId, input) {
  find(store, 'investigations', investigationId);
  const entries = parseTranscript(input.transcript, input.language);
  const title = optional(input.title, 'Recording title', 180) || 'Imported transcript';
  return store.tx(() => {
    let recording;
    if (input.recordingId) {
      recording = find(store, 'recordings', input.recordingId);
      if (recording.investigation_id !== investigationId) throw new AppError('Recording belongs to another investigation.');
      if (recording.status === 'processing') throw new AppError('Wait for transcription to finish.', 409);
    } else {
      const id = uid();
      store.run("INSERT INTO recordings(id, investigation_id, title, status, created_at) VALUES (?, ?, ?, 'transcript', ?)",
        id, investigationId, title, now());
      recording = find(store, 'recordings', id);
    }
    for (const entry of entries) insertSegment(store, recording, entry);
    if (recording.audio_file) store.run("UPDATE recordings SET status='transcribed', error=NULL WHERE id=?", recording.id);
    touch(store, investigationId);
    recompute(store, investigationId);
    return recording.id;
  });
}

export function saveProviderTranscript(store, recording, entries, duration) {
  return store.tx(() => {
    if (!entries.length) throw new AppError('No intelligible speech was returned.');
    for (const entry of entries) insertSegment(store, recording, entry);
    store.run("UPDATE recordings SET status='transcribed', duration=COALESCE(?,duration), error=NULL WHERE id=?",
      Number.isFinite(duration) ? duration : null, recording.id);
    touch(store, recording.investigation_id);
    recompute(store, recording.investigation_id);
  });
}

export function correctSegment(store, segmentId, input) {
  const segment = find(store, 'segments', segmentId);
  const recording = find(store, 'recordings', segment.recording_id);
  const replacement = optional(input.correction, 'Correction', 12000);
  const correction = replacement === segment.original ? '' : replacement;
  const translation = input.translation === undefined ? segment.translation : optional(input.translation, 'Translation', 12000) || null;
  const language = input.language ? oneOf(input.language, ['en', 'hi', 'te', 'und'], 'language') : segment.language;
  store.tx(() => {
    store.run('UPDATE segments SET correction=?, translation=?, language=?, review=? WHERE id=?',
      correction || null, translation, language, input.reviewed === true ? 0 : segment.review, segmentId);
    replaceClaims(store, recording.investigation_id, 'segment_id', segmentId, correction || segment.original, segment.original, 'interview');
    touch(store, recording.investigation_id);
    recompute(store, recording.investigation_id);
  });
}

export function saveDocument(store, id, input) {
  find(store, 'investigations', id);
  const title = required(input.title, 'Source title', 180);
  const body = required(input.body, 'Source text', 40000);
  const kind = oneOf(input.kind, ['document', 'observation'], 'source type');
  const location = optional(input.location, 'Location', 100);
  const period = optional(input.period, 'Time period', 100);
  return store.tx(() => {
    const sourceId = uid();
    store.run('INSERT INTO documents VALUES (?, ?, ?, ?, ?, ?)', sourceId, id, title, body, kind, now());
    replaceClaims(store, id, 'document_id', sourceId, body, body, kind, { location, period });
    touch(store, id);
    recompute(store, id);
    return sourceId;
  });
}

export function saveProfile(store, profileId, input) {
  const profile = find(store, 'interviewees', profileId);
  const fields = ['name', 'role', 'organization', 'relationship', 'notes'];
  const values = fields.map(key => input[key] === undefined ? profile[key] : optional(input[key], key, key === 'notes' ? 4000 : 180));
  store.tx(() => {
    store.run('UPDATE interviewees SET name=?, role=?, organization=?, relationship=?, notes=?, confidential=? WHERE id=?',
      ...values, input.confidential === undefined ? profile.confidential : Number(input.confidential === true), profileId);
    touch(store, profile.investigation_id);
  });
}

export function readClaims(store, id, includeInactive = false) {
  return store.all(`SELECT c.*, s.recording_id, s.interviewee_id AS speaker_id, s.start, s.end, s.language, s.review,
    s.correction, s.translation, s.original AS original_segment, p.name, p.label, p.role, p.confidential,
    r.title AS recording_title, r.audio_file IS NOT NULL AS has_audio, d.title AS document_title
    FROM claims c LEFT JOIN segments s ON s.id=c.segment_id LEFT JOIN interviewees p ON p.id=s.interviewee_id
    LEFT JOIN recordings r ON r.id=s.recording_id LEFT JOIN documents d ON d.id=c.document_id
    WHERE c.investigation_id=? AND (c.active=1 OR ?=1) ORDER BY c.rowid`, id, Number(includeInactive)).map(row => ({
    ...row, context: JSON.parse(row.context),
    source: row.document_title || (row.confidential ? 'Confidential source' : row.name || row.label) || 'Source'
  }));
}

function distinctContext(left, right) {
  return (left.location && right.location && left.location.toLowerCase() !== right.location.toLowerCase()) ||
    (left.period && right.period && left.period.toLowerCase() !== right.period.toLowerCase());
}

function comparison(left, right) {
  const a = left.context;
  const b = right.context;
  const shared = overlap(a.terms, b.terms);
  if (!shared.length || distinctContext(a, b)) return null;
  const commonCondition = a.condition === b.condition || [a.condition, b.condition].includes('disrupted');
  const subject = shared.slice(0, 3).join(' ');
  for (const first of a.measures) {
    const second = b.measures.find(item => item.unit === first.unit && item.value !== first.value);
    if (!second || a.measures.some(item => item.unit === second.unit && item.value === second.value) ||
      b.measures.some(item => item.unit === first.unit && item.value === first.value)) continue;
    if (!commonCondition && ![a.condition, b.condition].every(value => ['irregular', 'stopped'].includes(value))) continue;
    const classification = commonCondition && a.location && b.location && a.period && b.period && a.condition === b.condition
      ? 'Numeric discrepancy' : 'Context needs checking';
    const unit = ['people', 'percent'].includes(first.unit) ? first.unit : `${first.unit}s`;
    return { classification, reason: `Accounts give different figures for ${subject} (${first.value} and ${second.value} ${unit}).`,
      question: `For ${subject}, do ${first.value} and ${second.value} ${unit} refer to the same location, period and definition?`,
      first, second };
  }
  if (a.condition === b.condition && ['began', 'resumed', 'stopped'].includes(a.condition) &&
      a.events.length === 1 && b.events.length === 1 && a.events[0] !== b.events[0]) {
    return { classification: 'Chronology needs checking', reason: `Accounts date the event to ${a.events[0]} and ${b.events[0]}.`,
      question: `Which dated record can establish when ${subject} ${a.condition}?` };
  }
  if ([a.condition, b.condition].includes('normal') && [a.condition, b.condition].includes('stopped')) {
    return { classification: 'Possible factual discrepancy', reason: `One account describes normal operation and another describes a stoppage for ${subject}.`,
      question: `Do the normal operation and the stoppage describe the same location and time window for ${subject}?` };
  }
  return null;
}

function sameEvidence(a, b) {
  return a.segment_id && a.segment_id === b.segment_id || a.document_id && a.document_id === b.document_id;
}

function bridgeFor(pair, claims, a, b) {
  if (!pair.first || !['hour', 'day', 'week', 'month', 'year'].includes(pair.first.unit)) return [];
  function matches(claim, condition, measure) {
    return claim.id !== a.id && claim.id !== b.id && !sameEvidence(claim, a) && !sameEvidence(claim, b) &&
      claim.context.condition === condition &&
      claim.context.measures.some(item => item.value === measure.value && item.unit === measure.unit) &&
      overlap(claim.context.terms, [...a.context.terms, ...b.context.terms]).length &&
      !distinctContext(claim.context, a.context) && !distinctContext(claim.context, b.context);
  }
  const longer = pair.first.value > pair.second.value ? pair.first : pair.second;
  const shorter = longer === pair.first ? pair.second : pair.first;
  for (const irregular of claims.filter(claim => matches(claim, 'irregular', longer))) {
    const stopped = claims.find(claim => sameEvidence(claim, irregular) && matches(claim, 'stopped', shorter));
    if (stopped) return [irregular.id, stopped.id];
  }
  return [];
}

export function recompute(store, id) {
  const claims = readClaims(store, id);
  store.run('UPDATE discrepancies SET active=0 WHERE investigation_id=?', id);
  store.run('UPDATE questions SET active=0 WHERE investigation_id=?', id);
  for (let index = 0; index < claims.length; index++) {
    const left = claims[index];
    for (const right of claims.slice(index + 1)) {
      if (sameEvidence(left, right)) continue;
      const pair = comparison(left, right);
      if (!pair) continue;
      const explanation = bridgeFor(pair, claims, left, right);
      if (!explanation.length && claims.some(candidate => sameEvidence(candidate, right) &&
        ['irregular', 'stopped'].includes(right.context.condition) &&
        candidate.context.condition !== right.context.condition &&
        candidate.context.measures.some(item => pair.first && item.value === pair.first.value && item.unit === pair.first.unit) &&
        overlap(candidate.context.terms, left.context.terms).length)) continue;
      if (!explanation.length && claims.some(candidate => sameEvidence(candidate, left) &&
        ['irregular', 'stopped'].includes(left.context.condition) &&
        candidate.context.condition !== left.context.condition &&
        candidate.context.measures.some(item => pair.second && item.value === pair.second.value && item.unit === pair.second.unit) &&
        overlap(candidate.context.terms, right.context.terms).length)) continue;
      const discrepancyId = stable(...[left.id, right.id].sort());
      const reason = explanation.length ? `${pair.reason} A later account distinguishes an earlier irregular period from a later complete stoppage.` : pair.reason;
      const question = explanation.length ? 'Which dated logs or independent recordings corroborate each phase of the disruption?' : pair.question;
      store.run(`INSERT INTO discrepancies (id, investigation_id, left_id, right_id, classification, reason, question, explanation_ids, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET active=1, classification=excluded.classification,
        reason=excluded.reason, question=excluded.question, explanation_ids=excluded.explanation_ids,
        status=CASE WHEN status='resolved' THEN status ELSE excluded.status END`,
      discrepancyId, id, left.id, right.id, pair.classification, reason, question, JSON.stringify(explanation),
      explanation.length ? 'explained' : 'open');
      const state = find(store, 'discrepancies', discrepancyId);
      if (state.status !== 'resolved') {
        upsertQuestion(store, id, discrepancyId, [left.id, right.id, ...explanation], explanation.length ? 2 : 1, question);
        const answered = store.get('SELECT answer FROM questions WHERE id=?', stable(id, discrepancyId, question));
        if (answered?.answer) upsertQuestion(store, id, discrepancyId, [left.id, right.id], 2,
          `Given the recorded clarification, which independent evidence could distinguish ${left.source}’s account from ${right.source}’s?`);
      }
    }
  }
  if (claims.length) {
    const first = claims.find(claim => claim.context.measures.length) || claims[0];
    const topic = first.context.terms.slice(0, 4).join(' ') || 'the reported event';
    if (new Set(claims.map(c => c.speaker_id || c.document_id)).size === 1) {
      upsertQuestion(store, id, null, [first.id], 3,
        `Who directly responsible for ${topic} can respond to ${first.source}’s account?`);
    }
    if (!claims.some(claim => claim.origin === 'document')) {
      upsertQuestion(store, id, null, [first.id], 4, `Can you obtain dated public records or official logs for ${topic}?`);
    }
    const latest = claims.at(-1);
    if (claims.length >= 3 && latest.context.terms.length >= 3 &&
        claims.slice(-3, -1).every(claim => overlap(claim.context.terms, latest.context.terms).length === 0) &&
        latest.origin === 'interview') {
      upsertQuestion(store, id, null, [latest.id], 5, `Does the shift to ${latest.context.terms.slice(0, 4).join(' ')} need its own topic in this investigation?`);
    }
  }
}

function upsertQuestion(store, id, discrepancyId, related, priority, question) {
  store.run(`INSERT INTO questions(id, investigation_id, discrepancy_id, related_ids, priority, question)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET active=1, related_ids=excluded.related_ids, priority=excluded.priority`,
  stable(id, discrepancyId, question), id, discrepancyId, JSON.stringify(related), priority, question);
}

export function answerQuestion(store, questionId, input) {
  const question = find(store, 'questions', questionId);
  const answer = required(input.answer, 'Answer', 4000);
  store.tx(() => {
    store.run('UPDATE questions SET answer=? WHERE id=?', answer, question.id);
    touch(store, question.investigation_id);
    recompute(store, question.investigation_id);
  });
}

export function resolveDiscrepancy(store, discrepancyId, input) {
  const discrepancy = find(store, 'discrepancies', discrepancyId);
  const resolution = required(input.resolution, 'Resolution and source details', 4000);
  if (input.confirm !== true) throw new AppError('Confirm the editorial decision before resolving this discrepancy.');
  store.tx(() => {
    store.run("UPDATE discrepancies SET status='resolved', resolution=? WHERE id=?", resolution, discrepancyId);
    touch(store, discrepancy.investigation_id);
    recompute(store, discrepancy.investigation_id);
  });
}

export function reviewClaim(store, claimId, input) {
  const claim = find(store, 'claims', claimId);
  const status = oneOf(input.status, ['attributed', 'unverified', 'partly_supported', 'verified'], 'verification status');
  const notes = optional(input.notes, 'Reporter notes', 4000);
  if (status === 'verified' && (!notes || input.confirm !== true)) {
    throw new AppError('Independent verification requires reporter confirmation and the supporting evidence details.');
  }
  store.run('UPDATE claims SET verification=?, notes=? WHERE id=?', status, notes, claimId);
  touch(store, claim.investigation_id);
}

export function logCloudRecordingConsent(store, recording) {
  consent(store, recording.investigation_id, `external_transcription:${recording.id}`);
}
