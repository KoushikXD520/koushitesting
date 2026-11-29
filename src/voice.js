const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const micOptions = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false };

function level(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

function encodeWave(parts, rate) {
  const total = parts.reduce((n, item) => n + item.length, 0);
  const input = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    input.set(part, offset);
    offset += part.length;
  }
  const ratio = rate / 16000;
  const count = Math.floor(total / ratio);
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  for (const [index, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) {
    for (let i = 0; i < text.length; i++) view.setUint8(index + i, text.charCodeAt(i));
  }
  for (const [index, value] of [[4, 36 + count * 2], [16, 16], [24, 16000], [28, 32000], [40, count * 2]]) {
    view.setUint32(index, value, true);
  }
  for (const [index, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(index, value, true);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    const first = Math.floor(i * ratio);
    const end = Math.min(total, Math.max(first + 1, Math.floor((i + 1) * ratio)));
    for (let j = first; j < end; j++) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / (end - first)));
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export class VoiceController {
  constructor(onState, onCommand, onRecording) {
    Object.assign(this, { onState, onCommand, onRecording, mode: 'assistant', status: 'Ready', enabled: false,
      language: 'en-IN', provider: 'browser', interviewWake: false, useLocalWake: false, generation: 0, meterAt: 0 });
  }

  static get browserAvailable() { return Boolean(Recognition); }

  update(status, extra = {}) {
    this.status = status;
    this.onState({ mode: this.mode, status, enabled: this.enabled, ...extra });
  }

  meter(value) {
    const now = performance.now();
    if (now - this.meterAt > 75) {
      this.meterAt = now;
      this.onState({ amplitude: Math.min(1, value * 8) });
    }
  }

  async enable(provider, language, options = {}) {
    this.shutdown();
    this.enabled = true;
    this.mode = 'assistant';
    this.language = language;
    this.provider = provider;
    this.interviewWake = options.interviewWake === true;
    this.update('Connecting', { error: '' });
    await this.listen();
  }

  stopRecognition() {
    clearTimeout(this.restartTimer);
    const recognition = this.recognition;
    this.recognition = null;
    if (recognition) {
      recognition.onresult = recognition.onend = recognition.onerror = recognition.onstart = null;
      recognition.abort();
    }
    this.cloudRequest?.abort();
    this.cloudRequest = null;
    if (this.voiceAudio) {
      this.closeAudio(this.voiceAudio);
      this.voiceAudio = null;
    }
    this.meter(0);
  }

  shutdown() {
    this.generation++;
    this.talking = false;
    clearTimeout(this.speechTimer);
    this.stopRecognition();
    if ('speechSynthesis' in globalThis) speechSynthesis.cancel();
  }

  enterPrivate() {
    this.mode = 'private';
    this.enabled = false;
    this.shutdown();
    if (this.capture) this.finishRecording(true);
    this.update('Microphone off', { transcript: '', error: '', busy: false });
  }

  leavePrivate() {
    this.mode = 'assistant';
    this.update('Ready', { error: '' });
  }

  fail(message) {
    this.stopRecognition();
    if (this.mode !== 'interview') this.enabled = false;
    this.update(this.mode === 'interview' ? (this.capture?.recorder.state === 'paused' ? 'Paused' : 'Recording') : 'Manual input', { error: message });
  }

  async listen() {
    if (!this.enabled || this.mode === 'private' || this.talking) return;
    if (this.mode === 'interview' && !this.interviewWake && !this.useLocalWake) return;
    if (this.mode === 'interview' || this.provider === 'browser') return this.listenBrowser();
    if (this.voiceAudio || this.openingVoice) return;
    const generation = this.generation;
    this.openingVoice = true;
    try {
      const audio = await this.makeAudio();
      if (generation !== this.generation || !this.enabled || this.mode !== 'assistant' || this.talking || this.provider !== 'wispr') {
        this.closeAudio(audio);
        return;
      }
      this.voiceAudio = audio;
      audio.node.port.onmessage = ({ data }) => this.handleVoiceSamples(data, audio.ctx.sampleRate);
      this.update('Listening');
    } catch {
      if (generation === this.generation) this.fail('Microphone permission or Web Audio is unavailable. Use the typed command field.');
    } finally {
      this.openingVoice = false;
    }
  }

  listenBrowser() {
    if (this.recognition) return;
    if (!Recognition) {
      this.fail('Browser speech recognition is unavailable. You can type commands.');
      return;
    }
    const recognition = new Recognition();
    this.recognition = recognition;
    const interview = this.mode === 'interview';
    if (interview && this.useLocalWake) recognition.processLocally = true;
    recognition.lang = interview || this.language === 'multi' ? 'en-IN' : this.language;
    recognition.continuous = true;
    recognition.interimResults = !interview;
    recognition.onstart = () => {
      if (!interview) this.update('Listening');
    };
    recognition.onsoundstart = () => { if (!interview) this.meter(0.08); };
    recognition.onsoundend = () => { if (!interview) this.meter(0); };
    recognition.onerror = ({ error }) => {
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'].includes(error)) {
        this.fail(interview ? 'Voice activation is unavailable during this interview. Use recording controls.' :
          'Browser speech recognition could not start. Check microphone access or type a command.');
      }
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = null;
      if (this.enabled && !this.talking && this.mode !== 'private') {
        this.restartTimer = setTimeout(() => this.listen(), 350);
      }
    };
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (!text) continue;
        if (interview && (!result.isFinal || !/^hey[\s,]+(?:field\s*notes|reporter)[\s,]+/i.test(text))) continue;
        if (!interview) this.update(result.isFinal ? 'Processing' : 'Listening', { transcript: text });
        if (result.isFinal) {
          if (!interview) this.stopRecognition();
          Promise.resolve(this.onCommand(text, 'voice')).finally(() => {
            if (this.mode === 'assistant' && !this.talking) this.listen();
          });
          break;
        }
      }
    };
    try { recognition.start(); }
    catch { this.fail('Browser speech recognition could not start. Try again or type a command.'); }
  }

  async makeAudio(stream) {
    const active = stream || await navigator.mediaDevices.getUserMedia(micOptions);
    let ctx;
    try {
      ctx = new AudioContext();
      await ctx.audioWorklet.addModule('/audio-worklet.js');
      const source = ctx.createMediaStreamSource(active);
      const node = new AudioWorkletNode(ctx, 'speech-samples');
      const muted = ctx.createGain();
      muted.gain.value = 0;
      source.connect(node).connect(muted).connect(ctx.destination);
      await ctx.resume();
      return { stream: active, owned: !stream, ctx, source, node, muted, parts: [], preRoll: [] };
    } catch (error) {
      ctx?.close().catch(() => {});
      if (!stream) active.getTracks().forEach(track => track.stop());
      throw error;
    }
  }

  closeAudio(audio) {
    audio.node.port.onmessage = null;
    audio.source.disconnect();
    audio.node.disconnect();
    audio.muted.disconnect();
    audio.ctx.close().catch(() => {});
    if (audio.owned) audio.stream.getTracks().forEach(track => track.stop());
  }

  handleVoiceSamples(samples, rate) {
    const audio = this.voiceAudio;
    if (!audio || this.mode !== 'assistant' || this.talking || this.cloudRequest) return;
    const loud = level(samples);
    this.meter(loud);
    const span = samples.length / rate;
    if (audio.parts.length === 0) {
      audio.preRoll.push(samples);
      if (audio.preRoll.length > Math.ceil(0.18 / span)) audio.preRoll.shift();
      audio.hot = loud > 0.025 ? (audio.hot || 0) + span : 0;
      if (audio.hot >= 0.07) {
        audio.parts = audio.preRoll;
        audio.preRoll = [];
        audio.quiet = 0;
        this.update('Hearing speech');
      }
      return;
    }
    audio.parts.push(samples);
    audio.quiet = loud < 0.018 ? audio.quiet + span : 0;
    const elapsed = audio.parts.length * span;
    if ((audio.quiet >= 0.65 && elapsed >= 0.75) || elapsed >= 20) {
      const parts = audio.parts;
      audio.parts = [];
      audio.hot = 0;
      if (elapsed - audio.quiet >= 0.18) this.submitTurn(encodeWave(parts, rate));
      else this.update('Listening');
    }
  }

  async submitTurn(blob) {
    const controller = new AbortController();
    const generation = this.generation;
    this.cloudRequest = controller;
    this.update('Transcribing');
    try {
      const query = new URLSearchParams({ consent: 'yes', language: this.language.split('-')[0] });
      const response = await fetch(`/api/voice/wispr?${query}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: blob, signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (generation !== this.generation || controller.signal.aborted) return;
      if (data.text) {
        this.update('Processing', { transcript: data.text });
        await this.onCommand(data.text, 'voice');
      } else this.update('Listening');
    } catch (error) {
      if (!controller.signal.aborted && generation === this.generation) this.fail(error.message || 'Wispr Flow is unavailable. Use browser speech or type a command.');
    } finally {
      if (this.cloudRequest === controller) this.cloudRequest = null;
      if (generation === this.generation && this.mode === 'assistant' && !this.talking && this.status === 'Processing') this.update('Listening');
    }
  }

  speak(text) {
    if (!this.enabled || this.mode !== 'assistant' || !text || !('speechSynthesis' in globalThis)) {
      if (this.mode === 'assistant') this.update(this.enabled ? 'Listening' : 'Ready');
      this.listen();
      return;
    }
    this.talking = true;
    this.stopRecognition();
    const generation = this.generation;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /\p{Script=Telugu}/u.test(text) ? 'te-IN' : /\p{Script=Devanagari}/u.test(text) ? 'hi-IN' : 'en-IN';
    utterance.rate = 1.03;
    this.update('Responding');
    const end = () => {
      if (generation !== this.generation || !this.talking) return;
      clearTimeout(this.speechTimer);
      this.talking = false;
      this.update('Listening');
      this.listen();
    };
    utterance.onend = end;
    utterance.onerror = end;
    this.speechTimer = setTimeout(() => { speechSynthesis.cancel(); end(); }, 18000);
    speechSynthesis.speak(utterance);
  }

  async beginRecording(investigationId, title) {
    if (this.mode !== 'assistant' || this.capture || this.openingRecording) throw new Error('The recorder cannot start in this mode.');
    if (!globalThis.MediaRecorder || !navigator.mediaDevices?.getUserMedia) throw new Error('Recording requires a supported browser on localhost or HTTPS.');
    this.shutdown();
    const generation = this.generation;
    this.openingRecording = true;
    this.update('Opening microphone');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(micOptions);
      if (generation !== this.generation || this.mode !== 'assistant') {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 });
      const capture = { recorder, stream, parts: [], investigationId, title, started: performance.now(),
        pauseStart: 0, paused: 0, total: 0, localOnly: false };
      recorder.ondataavailable = ({ data }) => {
        if (!data.size) return;
        capture.parts.push(data);
        capture.total += data.size;
        if (capture.total > 27 * 1024 * 1024 && this.capture === capture) {
          this.finishRecording();
        }
      };
      recorder.onstop = () => {
        const duration = Math.max(0, ((capture.pauseStart || performance.now()) - capture.started - capture.paused) / 1000);
        const type = recorder.mimeType.split(';')[0] || capture.parts[0]?.type.split(';')[0] || 'audio/webm';
        const blob = new Blob(capture.parts, { type });
        if (blob.size) this.onRecording({ id: crypto.randomUUID(), investigationId, title, blob, duration, localOnly: capture.localOnly });
        else this.update(this.mode === 'private' ? 'Microphone off' : 'Ready', { error: 'The recording contained no audio.' });
      };
      recorder.onerror = () => {
        this.finishRecording(true);
        this.update('Recording error', { error: 'The recorder stopped. Any captured audio is kept locally.' });
      };
      recorder.start(1000);
      this.capture = capture;
      this.mode = 'interview';
      this.update('Recording', { recording: true, error: '' });
      this.makeAudio(stream).then(audio => {
        if (this.capture !== capture) return this.closeAudio(audio);
        capture.meter = audio;
        audio.node.port.onmessage = ({ data }) => this.meter(capture.recorder.state === 'recording' ? level(data) : 0);
      }).catch(() => {});
      this.setupLocalWake(generation);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (generation === this.generation) {
        this.update('Ready', { error: 'Microphone access failed. Check browser permissions or upload an audio file.' });
        this.listen();
      }
    } finally {
      this.openingRecording = false;
    }
  }

  async setupLocalWake(generation) {
    this.useLocalWake = false;
    if (this.enabled && !this.interviewWake && typeof Recognition?.available === 'function') {
      try { this.useLocalWake = await Recognition.available({ langs: ['en-IN'], processLocally: true }) === 'available'; }
      catch { this.useLocalWake = false; }
    }
    if (this.mode === 'interview' && this.generation === generation) {
      this.update(this.capture?.recorder.state === 'paused' ? 'Paused' : 'Recording', { wake: this.enabled && (this.interviewWake || this.useLocalWake) });
      this.listen();
    }
  }

  pauseRecording() {
    if (this.capture?.recorder.state !== 'recording') return;
    this.capture.recorder.pause();
    this.capture.pauseStart = performance.now();
    this.update('Paused');
  }

  resumeRecording() {
    if (this.capture?.recorder.state !== 'paused') return;
    this.capture.paused += performance.now() - this.capture.pauseStart;
    this.capture.pauseStart = 0;
    this.capture.recorder.resume();
    this.update('Recording');
  }

  finishRecording(localOnly = false) {
    const capture = this.capture;
    if (!capture) return;
    this.capture = null;
    this.stopRecognition();
    this.useLocalWake = false;
    capture.localOnly = localOnly;
    if (capture.recorder.state !== 'inactive') capture.recorder.stop();
    capture.stream.getTracks().forEach(track => track.stop());
    if (capture.meter) this.closeAudio(capture.meter);
    if (this.mode !== 'private') this.mode = 'assistant';
    this.update(this.mode === 'private' ? 'Microphone off' : 'Saving audio', { recording: false, amplitude: 0, wake: false });
  }
}
