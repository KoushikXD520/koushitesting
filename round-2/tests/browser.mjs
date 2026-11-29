import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rm, writeFile, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createWorkspaceServer } from '../server/index.js';

const work = await mkdtemp(join(tmpdir(), 'fieldnotes-browser-'));
const project = createWorkspaceServer({ directory: join(work, 'workspace'), env: {} });
await new Promise((ready, fail) => project.listen(0, '127.0.0.1', ready).once('error', fail));
const url = `http://127.0.0.1:${project.address().port}`;
const browserDir = join(work, 'profile');
await mkdir(browserDir);

const defaultChrome = { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' };
const chrome = spawn(process.env.CHROME_BIN || defaultChrome[process.platform] || 'chromium', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-dev-shm-usage',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--remote-debugging-port=0', `--user-data-dir=${browserDir}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
let browserError;
chrome.once('error', error => { browserError = error; });
chrome.stderr.on('data', chunk => { if (process.env.CHROME_VERBOSE) console.error(String(chunk)); });

async function until(fn, name, max = 12000) {
  const start = Date.now();
  let error;
  while (Date.now() - start < max) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (err) { error = err; }
    if (browserError) throw new Error('Chrome or Chromium could not start. Set CHROME_BIN to its executable.', { cause: browserError });
    if (chrome.exitCode !== null) throw new Error(`Chrome exited (${chrome.exitCode})`);
    await delay(120);
  }
  throw new Error(`${name} timed out: ${error?.message || ''}`);
}

let socket;
try {
  const active = await until(() => readFile(join(browserDir, 'DevToolsActivePort'), 'utf8'), 'Chrome startup');
  const port = active.split(/\r?\n/)[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl.replace('localhost', '127.0.0.1'));
  await once(socket, 'open');
  const rpc = new Map();
  const exceptions = [];
  let seq = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.id) {
      const { resolve, reject } = rpc.get(message.id);
      rpc.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  function call(method, params = {}) {
    const id = ++seq;
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => rpc.set(id, { resolve, reject }));
  }
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const wait = (expression, label = expression) => until(() => evaluate(expression), label);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const text = value => wait(`document.body.innerText.includes(${JSON.stringify(value)})`);
  const speech = value => evaluate(`window.testSpeech(${JSON.stringify(value)})`);
  const metrics = (width, height, mobile = false) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const snapshot = async name => {
    if (!process.env.BROWSER_SHOTS) return;
    const directory = resolve(process.env.BROWSER_SHOTS);
    await mkdir(directory, { recursive: true });
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(directory, name), Buffer.from(shot.data, 'base64'));
  };
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.testTracks = [];
    window.testSpoken = [];
    const realGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async options => {
      const stream = await realGetUserMedia(options);
      window.testTracks.push(...stream.getTracks());
      return stream;
    };
    class MockSpeech {
      start() { window.mockSpeech = this; queueMicrotask(() => this.onstart?.()); }
      abort() { if (window.mockSpeech === this) window.mockSpeech = null; }
    }
    window.SpeechRecognition = MockSpeech;
    window.testSpeech = text => {
      if (!window.mockSpeech) return false;
      const segment = [{ transcript: text, confidence: .98 }];
      segment.isFinal = true;
      window.mockSpeech.onresult({ resultIndex: 0, results: [segment] });
      return true;
    };
    Object.defineProperty(speechSynthesis, 'speak', { value: utterance => {
      window.testSpoken.push(utterance.text);
      setTimeout(() => utterance.onend?.(), 70);
    } });
  ` });
  await metrics(1440, 1000);
  await call('Page.navigate', { url });
  await text('No investigations yet');
  await snapshot('desktop-dashboard.png');
  assert.equal(await evaluate('document.querySelectorAll(".rail-link").length'), 6);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await click('[data-action="start-voice"]');
  await evaluate(`document.querySelector('[name=consent]').checked = true; document.querySelector('[name=wake]').checked = true; document.querySelector('[data-form=voice]').requestSubmit()`);
  await wait('!!window.mockSpeech', 'command recognition started');
  assert.equal(await speech('Create an investigation about district bus cuts'), true);
  await text('district bus cuts');
  await wait('!!window.mockSpeech', 'recognition resumed after simulated TTS');
  assert.equal(await evaluate('window.testSpoken.some(value => value.includes("Created"))'), true);
  assert.equal(await speech('Start recording'), true);
  await text('Did all participants consent');
  assert.equal(await evaluate('window.testTracks.length'), 0);
  await wait('!!window.mockSpeech', 'recognition resumed after consent prompt');
  assert.equal(await speech('Confirm'), true);
  await text('Interview in progress');
  await wait('!!window.mockSpeech', 'interview wake is active');
  assert.equal(await evaluate('window.testTracks.some(t => t.readyState === "live")'), true);
  await speech('Create an investigation about an unsolicited comment');
  await delay(300);
  assert.equal(await evaluate('document.body.innerText.includes("unsolicited comment")'), false);
  await speech('Hey Reporter, pause the recording');
  await text('Paused');
  await speech('Hey Reporter, resume the recording');
  await text('Recording');
  await delay(700);
  await speech('Hey Reporter, stop recording');
  await text('Automatic diarization unavailable');
  await wait('!!window.mockSpeech', 'command recognition resumed after recording');
  assert.equal(await evaluate('window.testTracks.every(t => t.readyState === "ended")'), true);
  assert.equal(await evaluate('document.querySelector("#audio-player") !== null'), true);
  await click('[data-action="import"][data-id]');
  await evaluate(`document.querySelector('[name=transcript]').value='Speaker 1: Bus service stopped for fifteen days in Ward Ten.\\nSpeaker 2: Bus service stopped for five days in Ward Ten.'; document.querySelector('[data-form=import]').requestSubmit()`);
  await text('Bus service stopped for fifteen days');
  await speech('Show unresolved contradictions');
  await text('Context needs checking');
  await snapshot('desktop-comparison.png');
  await wait('!!window.mockSpeech', 'recognition resumed for draft command');
  await speech('Generate an article');
  await text('EDITORIAL DRAFT');
  assert.equal(await evaluate('document.querySelectorAll(".evidence-links button").length >= 2'), true);
  await wait('!!window.mockSpeech', 'recognition resumed for private command');
  await speech('Go private');
  await text('Microphone off');
  assert.equal(await evaluate('window.mockSpeech === null && window.testTracks.every(t => t.readyState === "ended")'), true);
  await click('[data-action="start-voice"]');
  await evaluate(`document.querySelector('[name=consent]').checked = true; document.querySelector('[data-form=voice]').requestSubmit()`);
  await wait('!!window.mockSpeech', 'explicit reactivation resumed voice');
  await speech('Start recording');
  await text('Did all participants consent');
  await wait('!!window.mockSpeech', 'recognition resumed after the second consent prompt');
  await speech('Confirm');
  await text('Interview in progress');
  await delay(700);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyM' }))`);
  await text('Recordings waiting on this device');
  assert.equal(await evaluate('window.mockSpeech === null && window.testTracks.every(t => t.readyState === "ended")'), true);
  const saved = await (await fetch(`${url}/api/dashboard`)).json();
  assert.equal(saved.counts.recordings, 1);
  await metrics(390, 844, true);
  await click('.rail-link[data-id="dashboard"]');
  await text('Your reporting desk');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await snapshot('mobile-dashboard.png');
  assert.deepEqual(exceptions, []);
  console.log('Browser smoke passed: desktop and mobile, simulated speech and TTS, real MediaRecorder with Chrome fake microphone, speaker-labelled import, discrepancy comparison, draft, voice reactivation, and emergency mute with local recovery.');
} finally {
  socket?.close();
  chrome.kill();
  project.closeAllConnections();
  await new Promise(resolve => project.close(resolve));
  await delay(350);
  await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
}
