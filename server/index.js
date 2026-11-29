import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AppError, consent, find, now, oneOf, openStore, optional, required, touch, uid } from './store.js';
import { answerQuestion, correctSegment, logCloudRecordingConsent, readClaims, resolveDiscrepancy, reviewClaim, saveDocument,
  saveProfile, saveProviderTranscript, saveTranscript } from './investigation.js';
import { approveArticle, editArticle, exportArticle, generateArticle, getArticle, restoreArticle, verification } from './editorial.js';
import { profile, saveSettings, searchHistory } from './memory.js';
import { createInvestigation, makeConversation } from './conversation.js';
import { makeProviders } from './providers.js';

const publicRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const fileTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const audioLimit = 30 * 1024 * 1024;
const audioTypes = {
  'audio/webm': { ext: 'webm', valid: b => b.readUInt32BE(0) === 0x1a45dfa3 },
  'audio/wav': { ext: 'wav', valid: b => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE' },
  'audio/mpeg': { ext: 'mp3', valid: b => b.toString('ascii', 0, 3) === 'ID3' || b[0] === 255 && (b[1] & 0xe0) === 0xe0 },
  'audio/mp4': { ext: 'm4a', valid: b => b.toString('ascii', 4, 8) === 'ftyp' },
  'audio/ogg': { ext: 'ogg', valid: b => b.toString('ascii', 0, 4) === 'OggS' },
  'audio/flac': { ext: 'flac', valid: b => b.toString('ascii', 0, 4) === 'fLaC' }
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const mimeAliases = { 'audio/x-wav': 'audio/wav', 'audio/x-m4a': 'audio/mp4', 'audio/mp3': 'audio/mpeg', 'audio/x-flac': 'audio/flac' };

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function readBody(req, max) {
  if (Number(req.headers['content-length']) > max) {
    req.resume();
    return Promise.reject(new AppError('Request exceeded the upload limit.', 413));
  }
  return new Promise((resolveBody, reject) => {
    let size = 0;
    let overflow = false;
    const chunks = [];
    req.on('data', chunk => {
      if (overflow) return;
      size += chunk.length;
      if (size > max) {
        overflow = true;
        chunks.length = 0;
        reject(new AppError('Request exceeded the upload limit.', 413));
      } else chunks.push(chunk);
    });
    req.on('end', () => { if (!overflow) resolveBody(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function data(req) {
  if (String(req.headers['content-type']).split(';')[0] !== 'application/json') {
    throw new AppError('Send application/json for this operation.', 415);
  }
  const raw = await readBody(req, 1024 * 1024);
  try {
    const result = JSON.parse(raw.toString('utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Expected object');
    return result;
  } catch {
    throw new AppError('Send a valid JSON object.');
  }
}

function recView({ audio_file, ...row }) {
  return { ...row, has_audio: Boolean(audio_file) };
}

function workspace(store, id) {
  const investigation = find(store, 'investigations', id);
  const recordings = store.all('SELECT * FROM recordings WHERE investigation_id=? ORDER BY created_at DESC, rowid DESC', id).map(recView);
  const people = store.all('SELECT * FROM interviewees WHERE investigation_id=? ORDER BY rowid', id);
  const documents = store.all('SELECT * FROM documents WHERE investigation_id=? ORDER BY created_at DESC', id);
  const claims = readClaims(store, id);
  const discrepancies = store.all('SELECT * FROM discrepancies WHERE investigation_id=? AND active=1 ORDER BY rowid DESC', id)
    .map(row => ({ ...row, explanation_ids: JSON.parse(row.explanation_ids) }));
  const questions = store.all('SELECT * FROM questions WHERE investigation_id=? AND active=1 ORDER BY priority, rowid', id)
    .map(row => ({ ...row, related_ids: JSON.parse(row.related_ids) }));
  const ref = store.get('SELECT id FROM articles WHERE investigation_id=?', id);
  const article = ref ? getArticle(store, ref.id) : null;
  const cited = new Set(article?.blocks.flatMap(block => block.evidence));
  const superseded = article ? readClaims(store, id, true).filter(claim => !claim.active && cited.has(claim.id)) : [];
  return { investigation, recordings, people, documents, claims, superseded, discrepancies, questions,
    article, review: ref ? verification(store, ref.id) : null };
}

function dashboard(store) {
  const investigations = store.all(`SELECT i.*, (SELECT COUNT(*) FROM recordings r WHERE r.investigation_id=i.id) AS recordings,
    (SELECT COUNT(*) FROM discrepancies d WHERE d.investigation_id=i.id AND d.active=1 AND d.status!='resolved') AS discrepancies,
    (SELECT COUNT(*) FROM claims c WHERE c.investigation_id=i.id AND c.active=1) AS claims
    FROM investigations i ORDER BY i.updated_at DESC, i.rowid DESC`);
  const recordings = store.all(`SELECT r.*, i.title AS investigation_title FROM recordings r JOIN investigations i ON i.id=r.investigation_id
    ORDER BY r.created_at DESC, r.rowid DESC LIMIT 5`).map(recView);
  const questions = store.all(`SELECT q.*, i.title AS investigation_title FROM questions q JOIN investigations i ON i.id=q.investigation_id
    WHERE q.active=1 AND q.answer='' ORDER BY q.priority, i.updated_at DESC LIMIT 5`);
  const articles = store.all(`SELECT a.*, v.headline FROM articles a JOIN article_versions v
    ON a.id=v.article_id AND a.current_version=v.version ORDER BY v.created_at DESC LIMIT 5`);
  const counts = store.get(`SELECT (SELECT COUNT(*) FROM investigations WHERE status='active') AS investigations,
    (SELECT COUNT(*) FROM recordings WHERE audio_file IS NOT NULL) AS recordings,
    (SELECT COUNT(*) FROM discrepancies WHERE active=1 AND status!='resolved') AS discrepancies,
    (SELECT COUNT(*) FROM articles WHERE status='draft') AS drafts`);
  return { investigations, recordings, questions, articles, counts };
}

function recordingView(store, id) {
  const recording = recView(find(store, 'recordings', id));
  const segments = store.all(`SELECT s.*, p.name, p.label, p.role, p.confidential
    FROM segments s JOIN interviewees p ON p.id=s.interviewee_id WHERE s.recording_id=? ORDER BY s.start IS NULL, s.start, s.rowid`, id);
  return { recording, segments };
}

function audioPath(store, audioFile) {
  if (!/^[0-9a-f-]{36}\.(webm|wav|mp3|m4a|ogg|flac)$/i.test(audioFile ?? '')) throw new AppError('Audio is unavailable.', 404);
  return resolve(store.audioDir, audioFile);
}

function saveAudio(store, id, url, body, mime) {
  const kind = audioTypes[mime];
  if (!kind || body.length < 16 || !kind.valid(body)) {
    throw new AppError('Choose a valid WebM, WAV, MP3, M4A, Ogg or FLAC audio file.', 415);
  }
  if (url.searchParams.get('consent') !== 'yes') throw new AppError('Confirm consent or authorization for the audio.');
  const title = optional(url.searchParams.get('title'), 'Recording title', 180) || 'Interview recording';
  const duration = Number(url.searchParams.get('duration'));
  const suppliedId = url.searchParams.get('uploadId');
  if (suppliedId && !uuid.test(suppliedId)) throw new AppError('Invalid upload identifier.');
  const recId = suppliedId || uid();
  const existing = store.get('SELECT * FROM recordings WHERE id=?', recId);
  const audioFile = `${recId}.${kind.ext}`;
  const path = audioPath(store, audioFile);
  if (existing) {
    const hash = blob => createHash('sha256').update(blob).digest('hex');
    if (existing.investigation_id === id && existing.audio_file === audioFile && hash(readFileSync(path)) === hash(body)) return recView(existing);
    throw new AppError('This upload ID already refers to another file.', 409);
  }
  let written = false;
  try {
    writeFileSync(path, body, { flag: 'wx' });
    written = true;
    return store.tx(() => {
      store.run(`INSERT INTO recordings(id, investigation_id, title, audio_file, mime, duration, status, consent_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'saved', ?, ?)`, recId, id, title, audioFile, mime,
      Number.isFinite(duration) && duration > 0 ? duration : null, now(), now());
      consent(store, id, `audio_saved:${recId}`);
      touch(store, id);
      return recView(find(store, 'recordings', recId));
    });
  } catch (error) {
    if (written) unlinkSync(path);
    throw error;
  }
}

function streamAudio(req, res, store, id) {
  const rec = find(store, 'recordings', id);
  const path = audioPath(store, rec.audio_file);
  if (!existsSync(path)) throw new AppError('The original audio file is unavailable.', 404);
  const { size } = statSync(path);
  const headers = { 'Accept-Ranges': 'bytes', 'Content-Type': rec.mime, 'Cache-Control': 'no-store' };
  const invalid = () => res.writeHead(416, { 'Content-Range': `bytes ${'*'}/${size}` }).end();
  let options;
  if (req.headers.range) {
    const range = req.headers.range.match(/^bytes=(\d*)-(\d*)$/);
    if (!range || !range[1] && !range[2]) return invalid();
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end || start >= size) return invalid();
    options = { start, end };
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': size });
  }
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(path, options);
  res.once('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) ||
      origin && !['http:', 'https:'].some(protocol => origin === `${protocol}//${req.headers.host}`)) {
    throw new AppError('Use this workspace from its own origin.', 403);
  }
}

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? '/index.html' : pathname;
  if (!/^\/(?:assets\/)?[a-z0-9][a-z0-9._-]*$/i.test(relative) || !fileTypes[extname(relative)]) return false;
  const file = resolve(publicRoot, relative.slice(1));
  if (!existsSync(file)) return false;
  const content = readFileSync(file);
  res.writeHead(200, { 'Content-Type': fileTypes[extname(file)], 'Content-Length': content.length, 'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()' });
  res.end(req.method === 'HEAD' ? undefined : content);
  return true;
}

export function createWorkspaceServer({ directory, env = process.env, providers = makeProviders(env) } = {}) {
  const store = openStore(directory || env.DATA_DIR || resolve('data'));
  const command = makeConversation(store, providers);
  let activeVoiceRequests = 0;
  const routes = [];
  const register = (method, pattern, fn) => routes.push({ method, pattern, fn });
  const get = (pattern, fn) => register('GET', pattern, fn);
  const post = (pattern, fn) => register('POST', pattern, fn);
  const patch = (pattern, fn) => register('PATCH', pattern, fn);
  get(/^\/api\/health$/, () => ({ ok: true }));
  get(/^\/api\/config$/, () => ({ appName: (env.APP_NAME || 'Fieldnotes').slice(0, 60), providers: providers.features, local: true }));
  get(/^\/api\/dashboard$/, () => dashboard(store));
  get(/^\/api\/profile$/, () => profile(store));
  patch(/^\/api\/profile$/, async ({ body }) => saveSettings(store, await body()));
  get(/^\/api\/history$/, ({ url }) => searchHistory(store, url.searchParams.get('q')));
  get(/^\/api\/investigations\/([\w-]+)$/, ({ ids: [id] }) => workspace(store, id));
  post(/^\/api\/investigations$/, async ({ body }) => createInvestigation(store, await body()));
  patch(/^\/api\/investigations\/([\w-]+)$/, async ({ body, ids: [id] }) => {
    const input = await body();
    const item = find(store, 'investigations', id);
    const title = input.title === undefined ? item.title : required(input.title, 'Investigation title', 140);
    const description = input.description === undefined ? item.description : optional(input.description, 'Description', 3000);
    const status = input.status === undefined ? item.status : oneOf(input.status, ['active', 'closed'], 'investigation status');
    store.run('UPDATE investigations SET title=?, description=?, status=?, updated_at=? WHERE id=?', title, description, status, now(), id);
    return find(store, 'investigations', id);
  });
  post(/^\/api\/investigations\/([\w-]+)\/delete$/, async ({ ids: [id], body }) => {
    const request = await body();
    const investigation = find(store, 'investigations', id);
    if (request.confirm !== true || request.title !== investigation.title) throw new AppError('Confirm deletion with the exact investigation title.');
    const items = store.all('SELECT audio_file, status FROM recordings WHERE investigation_id=?', id);
    if (items.some(r => r.status === 'processing')) throw new AppError('Wait for active processing before deleting.', 409);
    store.run('DELETE FROM investigations WHERE id=?', id);
    let cleanup = false;
    for (const item of items) {
      if (!item.audio_file) continue;
      try { unlinkSync(audioPath(store, item.audio_file)); }
      catch (error) { if (error.code !== 'ENOENT') cleanup = true; }
    }
    return { deleted: true, cleanup };
  });
  post(/^\/api\/investigations\/([\w-]+)\/transcripts$/, async ({ ids: [id], body }) => ({ id: saveTranscript(store, id, await body()) }));
  post(/^\/api\/investigations\/([\w-]+)\/documents$/, async ({ ids: [id], body }) => ({ id: saveDocument(store, id, await body()) }));
  post(/^\/api\/investigations\/([\w-]+)\/audio$/, async ({ ids: [id], url, req }) => {
    find(store, 'investigations', id);
    const mime = String(req.headers['content-type']).split(';')[0].trim().toLowerCase();
    const content = await readBody(req, audioLimit);
    find(store, 'investigations', id);
    return saveAudio(store, id, url, content, mimeAliases[mime] || mime);
  });
  get(/^\/api\/recordings\/([\w-]+)$/, ({ ids: [id] }) => recordingView(store, id));
  get(/^\/api\/recordings\/([\w-]+)\/audio$/, ({ ids: [id], req, res }) => streamAudio(req, res, store, id));
  post(/^\/api\/recordings\/([\w-]+)\/transcribe$/, async ({ ids: [id], body, signal }) => {
    const input = await body();
    if (input.allowExternal !== true) throw new AppError('Confirm permission to send this recording to the transcription provider.');
    if (!providers.features.interview) throw new AppError('Deepgram is unconfigured. Import a labelled transcript instead.', 503);
    const recording = find(store, 'recordings', id);
    if (!recording.audio_file) throw new AppError('This record has no audio.');
    if (recording.status === 'processing') throw new AppError('Processing is already active.', 409);
    if (recording.status === 'transcribed') throw new AppError('This recording already has a preserved transcript.');
    if (store.get('SELECT 1 FROM interviewees WHERE recording_id=? AND confidential=1 LIMIT 1', id)) {
      throw new AppError('This recording contains a confidential source.');
    }
    store.tx(() => {
      store.run("UPDATE recordings SET status='processing', error=NULL WHERE id=?", id);
      logCloudRecordingConsent(store, recording);
    });
    try {
      const bytes = readFileSync(audioPath(store, recording.audio_file));
      const { segments, duration } = await providers.transcribeInterview(bytes, recording.mime, input.language, signal);
      if (signal.aborted) throw new AppError('Transcription was cancelled.', 409);
      saveProviderTranscript(store, recording, segments, duration);
      return recordingView(store, id);
    } catch (error) {
      const message = error instanceof AppError ? error.message : 'Transcription failed. The original audio is still available.';
      store.run("UPDATE recordings SET status='failed', error=? WHERE id=?", message, id);
      throw new AppError(message, error instanceof AppError ? error.status : 502);
    }
  });
  patch(/^\/api\/segments\/([\w-]+)$/, async ({ ids: [id], body }) => { correctSegment(store, id, await body()); return { saved: true }; });
  patch(/^\/api\/interviewees\/([\w-]+)$/, async ({ ids: [id], body }) => { saveProfile(store, id, await body()); return { saved: true }; });
  patch(/^\/api\/claims\/([\w-]+)$/, async ({ ids: [id], body }) => { reviewClaim(store, id, await body()); return { saved: true }; });
  patch(/^\/api\/questions\/([\w-]+)$/, async ({ ids: [id], body }) => { answerQuestion(store, id, await body()); return { saved: true }; });
  patch(/^\/api\/discrepancies\/([\w-]+)$/, async ({ ids: [id], body }) => { resolveDiscrepancy(store, id, await body()); return { saved: true }; });
  post(/^\/api\/investigations\/([\w-]+)\/draft$/, ({ ids: [id], signal }) => generateArticle(store, providers, id, signal));
  post(/^\/api\/articles\/([\w-]+)\/edit$/, async ({ ids: [id], body, signal }) => editArticle(store, providers, id, await body(), signal));
  post(/^\/api\/articles\/([\w-]+)\/restore$/, async ({ ids: [id], body }) => {
    const input = await body();
    return restoreArticle(store, id, input.version, input.undo === true);
  });
  post(/^\/api\/articles\/([\w-]+)\/approve$/, async ({ ids: [id], body }) => approveArticle(store, id, await body()));
  get(/^\/api\/articles\/([\w-]+)\/export$/, ({ ids: [id], url, res }) => {
    const format = url.searchParams.get('format') === 'txt' ? 'txt' : 'md';
    const content = exportArticle(store, id, format);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="article-${id.slice(0, 8)}.${format}"`, 'Cache-Control': 'no-store' });
    res.end(content);
  });
  post(/^\/api\/command$/, async ({ body, signal }) => command(await body(), signal));
  post(/^\/api\/voice\/wispr$/, async ({ url, req, signal }) => {
    if (url.searchParams.get('consent') !== 'yes') throw new AppError('Allow Wispr Flow command transcription in this voice session.');
    if (String(req.headers['content-type']).split(';')[0] !== 'audio/wav') throw new AppError('Voice commands require WAV audio.', 415);
    if (activeVoiceRequests >= 4) throw new AppError('Voice is busy. Try again shortly.', 429);
    activeVoiceRequests++;
    try {
      const bytes = await readBody(req, 960000);
      const settings = profile(store);
      const terms = settings.personalization ? settings.preferences.filter(pref => pref.key.startsWith('term:')).slice(0, 40).map(pref => pref.value) : [];
      return await providers.transcribeCommand(bytes, url.searchParams.get('language'), signal, terms);
    } finally { activeVoiceRequests--; }
  });
  post(/^\/api\/investigations\/([\w-]+)\/context-question$/, async ({ ids: [id], signal }) => {
    find(store, 'investigations', id);
    if (!providers.features.reasoning || !profile(store).cloud_reasoning) throw new AppError('Enable external reasoning to ask for additional context analysis.');
    const evidence = readClaims(store, id).filter(c => !c.confidential).slice(-20);
    if (!evidence.length) throw new AppError('Add non-confidential evidence first.');
    const result = await providers.json('Suggest one investigative question about missing context, and one possible explanation to verify. Do not assert claims. Return {"question":"...","possibility":"...","ids":["evidence id"]}.',
      { evidence: evidence.map(c => ({ id: c.id, text: c.content.slice(0, 700) })) }, signal);
    if (!Array.isArray(result?.ids) || !result.ids.length || !result.ids.every(key => evidence.some(c => c.id === key))) {
      throw new AppError('Reasoning returned unverifiable evidence references.', 502);
    }
    return { question: required(result.question, 'Question', 400), possibility: required(result.possibility, 'Possibility', 400), ids: result.ids };
  });

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        checkOrigin(req);
        for (const route of routes) {
          if (route.method !== req.method && !(req.method === 'HEAD' && route.method === 'GET' && url.pathname.endsWith('/audio'))) continue;
          const found = url.pathname.match(route.pattern);
          if (found) {
            const value = await route.fn({ req, res, url, ids: found.slice(1), body: () => data(req), signal: controller.signal });
            if (!res.headersSent) json(res, value);
            return;
          }
        }
      } else if (['GET', 'HEAD'].includes(req.method) && serveStatic(req, res, url.pathname)) return;
      throw new AppError('This address could not be found.', 404);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (!(error instanceof AppError)) {
        console.error('Request failed:', error.code || error.name);
        return json(res, { error: 'The workspace could not complete this request.' }, 500);
      }
      json(res, { error: error.message }, error.status);
    }
  });
  server.once('close', () => store.close());
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createWorkspaceServer();
  server.listen(port, host, () => console.log(`${process.env.APP_NAME || 'Fieldnotes'} workspace ready at http://localhost:${port}`));
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => server.close());
}
