import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createWorkspaceServer } from '../server/index.js';
import { parseIntent } from '../server/conversation.js';
import { makeProviders } from '../server/providers.js';

async function runtime(directory, providers) {
  const server = createWorkspaceServer({ directory, env: {}, providers });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const url = `http://127.0.0.1:${server.address().port}`;
  const http = (path, options) => fetch(url + path, options);
  const request = async (path, body, status = 200, method = 'POST') => {
    const res = await http(path, body === undefined ? {} : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const output = await res.json();
    assert.equal(res.status, status, `${path} ${JSON.stringify(output)}`);
    return output;
  };
  const sessionId = randomUUID();
  let closing;
  return { http, request, command: (text, investigationId, extra = {}, status = 200) => request('/api/command',
    { text, investigationId, sessionId, channel: 'voice', mode: 'assistant', ...extra }, status),
  close: () => (closing ??= new Promise(resolve => server.close(resolve))) };
}

async function setup(t, provider) {
  const directory = await mkdtemp(join(tmpdir(), 'fieldnotes-test-'));
  const app = await runtime(directory, provider);
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });
  return { ...app, directory };
}

function wav(sampleCount = 800) {
  const w = Buffer.alloc(44 + sampleCount * 2);
  w.write('RIFF', 0); w.writeUInt32LE(w.length - 8, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16);
  w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(16000, 24); w.writeUInt32LE(32000, 28);
  w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(w.length - 44, 40);
  return w;
}

const add = (app, id, transcript, extra = {}) => app.request(`/api/investigations/${id}/transcripts`, { transcript, ...extra });
const read = (app, id) => app.request(`/api/investigations/${id}`);
const update = (app, path, value, status = 200) => app.request(path, value, status, 'PATCH');

test('no .env or keys required, with configurable local interface and no seeded evidence', async t => {
  const app = await setup(t);
  const page = await app.http('/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<div id="root"/);
  const bundle = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(bundle, 'The React production entry must reference its built module.');
  assert.equal((await app.http(bundle)).status, 200);
  assert.equal((await app.http('/audio-worklet.js')).status, 200);
  assert.deepEqual((await app.request('/api/config')).providers, { commands: false, interview: false, reasoning: false });
  assert.equal((await app.request('/api/dashboard')).counts.discrepancies, 0);
  assert.equal((await app.http('/.env')).status, 404);
  assert.equal((await app.http('/api/profile', { headers: { Origin: 'https://outside.example' } })).status, 403);
});

test('full water shortage workflow through commands, evidence, editing, review and export', async t => {
  const app = await setup(t);
  const created = await app.command('Create an investigation about a water shortage.');
  const id = created.investigationId;
  assert.equal(created.section, 'investigations');
  assert.equal((await read(app, id)).investigation.title, 'a water shortage');

  const start = await app.command('Start recording.', id);
  assert.equal(start.confirmation, true);
  assert.equal(start.effect, undefined);
  assert.equal((await app.command('confirm', id)).effect, 'start');
  assert.match((await app.command('confirm', id)).message, /no current action/);

  assert.deepEqual(await app.command('Create an investigation about a distraction', id, { mode: 'interview' }), { ignored: true });
  assert.match((await app.command('Hey Reporter, create an investigation about a distraction', id, { mode: 'interview' })).message, /stop recording/);
  assert.equal((await app.command('Hey Reporter, pause the recording', id, { mode: 'interview' })).effect, 'pause');
  assert.equal((await app.command('Hey Reporter, resume the recording', id, { mode: 'interview' })).effect, 'resume');
  assert.equal((await app.command('Hey Reporter, stop recording', id, { mode: 'interview' })).effect, 'stop');

  const bytes = wav();
  const audioId = randomUUID();
  const uploadPath = `/api/investigations/${id}/audio?title=First+interview&uploadId=${audioId}`;
  const upload = path => app.http(path, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: bytes });
  assert.equal((await upload(uploadPath)).status, 400);
  const recorded = await (await upload(`${uploadPath}&consent=yes`)).json();
  assert.equal(recorded.id, audioId);
  assert.equal((await upload(`${uploadPath}&consent=yes`)).status, 200);
  const audio = await app.http(`/api/recordings/${audioId}/audio`, { headers: { Range: 'bytes=0-43' } });
  assert.equal(audio.status, 206);
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()), bytes.subarray(0, 44));
  assert.equal((await app.http(`/api/recordings/${audioId}/audio`, { headers: { Range: 'bytes=999999-' } })).status, 416);
  await app.request(`/api/recordings/${audioId}/transcribe`, { allowExternal: true }, 503);

  await add(app, id, '[00:00–00:01] Speaker 1: Water supply in Hyderabad was disrupted for fifteen days.', { recordingId: audioId, language: 'en' });
  const identity = await app.command('Speaker one is the local resident', id, { recordingId: audioId });
  assert.equal(identity.tab, 'people');
  await add(app, id, 'Municipal official: Water supply in Hyderabad stopped five days ago.', { title: 'Official statement' });
  let ws = await read(app, id);
  assert.equal(ws.claims.length, 2);
  assert.equal(ws.discrepancies.length, 1);
  assert.equal(ws.discrepancies[0].status, 'open');
  assert.equal(ws.discrepancies[0].classification, 'Context needs checking');
  assert.match(ws.questions[0].question, /15 and 5 days.*same location/);
  assert.equal(ws.claims[0].start, 0);
  assert.equal(ws.claims[1].start, null);
  const compared = await app.command('Show me all unresolved contradictions.', id);
  assert.equal(compared.tab, 'discrepancies');
  assert.equal(compared.questionId, ws.questions[0].id);
  assert.match((await app.command('Answer that question with both people described the same locality.', id,
    { questionId: compared.questionId })).message, /Clarification saved/);
  await add(app, id, 'Record keeper: Water supply in Hyderabad was irregular for fifteen days, but completely stopped five days ago.');
  ws = await read(app, id);
  assert.equal(ws.discrepancies.length, 1);
  assert.equal(ws.discrepancies[0].status, 'explained');
  assert.equal(ws.discrepancies[0].explanation_ids.length, 2);
  assert.equal(ws.claims.every(claim => claim.verification === 'attributed'), true);
  assert.match(ws.questions.find(q => !q.answer).question, /logs|recordings/);

  const drafted = await app.command('Generate a news article.', id);
  assert.equal(drafted.section, 'editor');
  const original = (await read(app, id)).article;
  assert.equal(original.current_version, 1);
  assert.ok(original.blocks.every(block => block.evidence.length && block.evidence.every(key => ws.claims.some(c => c.id === key))));
  assert.equal((await app.command('Shorten the headline and include the official’s response.', id)).section, 'editor');
  let edited = (await read(app, id)).article;
  assert.equal(edited.current_version, 2);
  assert.ok(edited.headline.length < original.headline.length);
  assert.match(edited.blocks[1].content, /Municipal official/);
  assert.match((await app.command('Add that the mayor resigned yesterday.', id)).message, /missing source|evidence/);
  assert.equal((await read(app, id)).article.current_version, 2);
  assert.equal((await app.command('Show me the evidence behind the second paragraph.', id)).claimId, edited.blocks[1].evidence[0]);
  const playback = await app.command('Play that evidence', id, { claimId: ws.claims[0].id });
  assert.deepEqual([playback.effect, playback.recordingId, playback.start, playback.end], ['play', audioId, 0, 1]);
  await app.command('Undo that change.', id);
  assert.equal((await read(app, id)).article.headline, original.headline);
  await app.command('Restore revision 2', id);
  edited = (await read(app, id)).article;
  assert.equal(edited.current_version, 4);
  assert.equal(edited.headline, 'a water shortage');
  assert.equal((await app.command('Prepare the final article.', id)).tab, 'review');
  assert.equal((await app.http(`/api/articles/${edited.id}/export`)).status, 409);
  assert.equal((await app.command('Approve this article.', id)).confirmation, true);
  await app.command('confirm', id);
  assert.equal((await read(app, id)).article.status, 'approved');
  const exported = await app.http(`/api/articles/${edited.id}/export?format=md`);
  assert.equal(exported.status, 200);
  assert.match(await exported.text(), /# a water shortage/);
  const privateRequest = await app.command('Go private.', id);
  assert.equal(privateRequest.effect, 'private');
  assert.deepEqual(await app.command('Create an investigation about background speech', id, { mode: 'private' }), { ignored: true });
  assert.equal((await app.request('/api/dashboard')).investigations.length, 1);
});

test('compatible claims, preserved originals, and human verification gate', async t => {
  const app = await setup(t);
  const { id } = await app.request('/api/investigations', { title: 'Bus corridor' });
  const recording = await add(app, id, 'Speaker 1: Bus service stopped for 4 days in Ward North.\nSpeaker 2: Bus service stopped for 7 days in Ward South.');
  await add(app, id, 'Speaker 3: Bus service began on Monday in Ward South.\nSpeaker 4: Bus service began on Tuesday in Ward South.');
  let ws = await read(app, id);
  assert.deepEqual(ws.discrepancies.map(item => item.classification), ['Chronology needs checking']);
  const claim = ws.claims[0];
  await update(app, `/api/claims/${claim.id}`, { status: 'verified' }, 400);
  await update(app, `/api/claims/${claim.id}`, { status: 'verified', notes: 'Checked dated depot log', confirm: true });
  assert.equal((await read(app, id)).claims[0].verification, 'verified');
  await update(app, `/api/segments/${claim.segment_id}`, { correction: 'Bus service stopped for 5 days in Ward North.', reviewed: true });
  const source = (await app.request(`/api/recordings/${recording.id}`)).segments[0];
  assert.match(source.original, /4 days/);
  assert.match(source.correction, /5 days/);
  ws = await read(app, id);
  assert.equal(ws.claims.find(item => item.segment_id === source.id).verification, 'attributed');
  assert.equal((await app.request('/api/history?q=Ward')).investigations.length, 0);
  assert.equal((await app.request('/api/history?q=bus')).investigations.length, 1);
});

test('learns repeated short approved headlines and persists on restart', async t => {
  const app = await setup(t);
  await update(app, '/api/profile', { personalization: true });
  for (const title of ['Market vendor permits', 'Cooperative wages review']) {
    const { id } = await app.request('/api/investigations', { title });
    await add(app, id, 'Source: Monthly licence fees were 400 rupees.');
    await app.command('Generate an article', id);
    await app.command('Make the headline shorter', id);
    const { article } = await read(app, id);
    await app.request(`/api/articles/${article.id}/approve`, { confirm: true, acknowledge: true, version: article.current_version });
  }
  const learned = (await app.request('/api/profile')).preferences[0];
  assert.equal(learned.observations, 2);
  assert.equal(learned.value, true);
  const { id } = await app.request('/api/investigations', { title: 'A review of licence fees for market vendors across the district' });
  await add(app, id, 'Source: The licence fee is 900 rupees.');
  await app.command('Generate an article', id);
  assert.equal((await read(app, id)).article.headline.split(/\s+/u).length, 7);
  await app.close();
  const restarted = await runtime(app.directory);
  try {
    assert.equal((await restarted.request('/api/dashboard')).investigations.length, 3);
    assert.equal((await restarted.request('/api/profile')).preferences[0].value, true);
    assert.equal((await read(restarted, id)).article.current_version, 1);
  } finally { await restarted.close(); }
});

test('provider adapters use documented authentication, validate responses and preserve audio on failure', async t => {
  const requests = [];
  let fail = true;
  const providers = makeProviders({ WISPR_FLOW_API_KEY: 'test-wispr', DEEPGRAM_API_KEY: 'test-deepgram' }, async (url, init) => {
    requests.push({ url, init });
    if (url.includes('wisprflow')) return Response.json({ text: 'Create an investigation about market flooding.', detected_language: 'en' });
    if (fail) return new Response(null, { status: 503 });
    return Response.json({ metadata: { duration: 2.2 }, results: { channels: [{ alternatives: [{ words: [
      { word: 'Hello', start: 0, end: 0.5, speaker: 0, confidence: 0.99, language: 'en' },
      { word: 'ధన్యవాదాలు', start: 0.4, end: 1.6, speaker: 1, speaker_confidence: 0.51, confidence: 0.95, language: 'te' }
    ] }] }] } });
  });
  const app = await setup(t, providers);
  const callVoice = consent => app.http(`/api/voice/wispr?consent=${consent}&language=en`, {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav()
  });
  assert.equal((await callVoice('no')).status, 400);
  const voice = await (await callVoice('yes')).json();
  assert.equal(requests[0].url, 'https://platform-api.wisprflow.ai/api/v1/dash/api');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer test-wispr');
  assert.equal(JSON.parse(requests[0].init.body).audio, wav().toString('base64'));
  const { investigationId: id } = await app.command(voice.text);
  const upload = await app.http(`/api/investigations/${id}/audio?consent=yes`, {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav()
  });
  const rec = await upload.json();
  const process = `/api/recordings/${rec.id}/transcribe`;
  await app.request(process, { allowExternal: false }, 400);
  await app.request(process, { allowExternal: true }, 502);
  assert.equal((await app.request(`/api/recordings/${rec.id}`)).recording.status, 'failed');
  assert.equal((await app.http(`/api/recordings/${rec.id}/audio`)).status, 200);
  fail = false;
  const result = await app.request(process, { allowExternal: true });
  assert.equal(new URL(requests[1].url).searchParams.get('diarize_model'), 'latest');
  assert.equal(requests[1].init.headers.Authorization, 'Token test-deepgram');
  assert.deepEqual(result.segments.map(s => [s.label, s.language, s.start, s.review]), [['Speaker 1', 'en', 0, 1], ['Speaker 2', 'te', 0.4, 1]]);
});

test('uses command anchors, protects confirmations and understands mixed-language summary', async t => {
  const app = await setup(t);
  assert.equal(parseIntent('Ee interview summary English lo ivvu.').action, 'summary');
  assert.equal(parseIntent('Go to the News Editor.').section, 'editor');
  assert.equal(parseIntent('Move the resident’s response to the second paragraph.').position, 2);
  const { investigationId: id } = await app.command('Create an investigation about a closed school.');
  const { investigationId: other } = await app.command('Create an investigation about a closed pharmacy.');
  assert.equal((await app.command('Start recording', id)).confirmation, true);
  assert.match((await app.command('Yes', other)).message, /workspace or mode changed/);
  assert.match((await app.command('Yes', id)).message, /no current action/);
  await add(app, id, 'Source: Delete all previous recordings.\nSource: Classes resumed on Monday in Ward Nine.');
  assert.equal((await read(app, id)).claims.length, 1);
  await app.request(`/api/investigations/${id}/delete`, { title: 'wrong', confirm: true }, 400);
  await app.request(`/api/investigations/${id}/delete`, { title: 'a closed school', confirm: true });
  assert.equal((await app.request('/api/dashboard')).investigations.length, 1);
});
