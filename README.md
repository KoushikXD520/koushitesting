# Fieldnotes · Round 2

Fieldnotes is a local, voice-first reporting workspace for independent journalists and small regional newsrooms. Speak to create a case, record an interview with consent, or edit an evidence-linked draft. Follow the investigation in six views and review the evidence before you approve and export.

`Fieldnotes` is the default display name. Set `APP_NAME` to change it.

## Run with Docker

From the project directory:

```sh
docker compose up --build
```

Open [localhost:3000](http://localhost:3000) in a microphone-capable browser. The Compose configuration binds to the local machine and keeps SQLite, its journal, and audio files in the named `fieldnotes_data` volume. Stop the application with `docker compose down`. Keep the volume to retain reporting data across restarts.

## Run the React app locally

Use Node.js 24 or newer. Open the extracted project folder containing `package.json`. Vite starts the React frontend and launches the local Node/SQLite API behind the same port.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). In Windows PowerShell, `npm.cmd ci` and `npm.cmd run dev` also work. Run `npm start` to build the production frontend and serve it through the local API on the same port. No configuration or account is required. For a custom data directory, set `DATA_DIR` in the process environment. The default is `data/` next to the project.

## First investigation

1. Select **Start voice session** and grant permission for the selected command-transcription service. Speak normally and pause after each instruction. If speech recognition is unavailable, use **Or type a command…** or the on-screen controls.
2. Say “Create an investigation about a water shortage” or choose **New investigation**.
3. Say “Start recording” and confirm after participants agree. Use **Stop & save** or say “Hey Reporter, stop recording” when interview voice activation is enabled. Assistant commands remain gated throughout the interview.
4. In **Recordings**, play the original, import a labelled transcript, or explicitly authorize Deepgram processing if it is configured. Label one section per line. Add real timestamps when you know the corresponding position in the attached audio.

```text
Speaker 1: Enter a statement as heard.
[00:04–00:12] Speaker 2: Enter a statement with its actual start and end times.
```

5. Open **Claims**, **Discrepancies** or **Questions**. Compare original accounts, answer follow-ups and add a document or observation. Verify a claim only when you have evidence to record.
6. Say “Generate a news article” and “Shorten the headline.” Select any source reference to inspect the original. Review open claims and omissions, explicitly approve the current revision, and download Markdown or plain text.

### Example voice instructions

| Task | Say |
| --- | --- |
| Find or relabel a case | “Open investigation market permits” or “Rename this investigation to Market permit delays” |
| Compare accounts | “Compare the statements” or “Show all unresolved contradictions” |
| Record an interview | “Start recording” → “Yes” |
| Control an active recording | “Hey Reporter, pause the recording”, “Hey Reporter, resume the recording”, “Hey Reporter, stop recording” |
| Identify a speaker | “Speaker one is the local resident and speaker two is the municipal officer” |
| Add reporting | “Add a reporter observation that the noticeboard was empty” or “The shop owner said the permit costs 500 rupees” |
| Reuse context | “Show the previous interview”, “Open the profile of that person” or “Answer that question with both sources meant the same ward” |
| Edit a draft | “Shorten the headline and include the official’s response”, “Move the resident’s response to the second paragraph” or “Undo that change” |
| Finish | “Prepare the final article”, “Approve this article”, or “Export the article as Markdown”. Approval and export ask for confirmation. |
| Go private | “Go private” or use the visible mute control. The keyboard shortcut is Alt+Shift+M. |

The activation phrase is a command gate. Browser speech recognition used for the phrase may receive surrounding interview speech. It is disabled by default unless browser-local English (India) is already available. Enable browser-supplied interview activation only with participants’ permission, or use the recording controls. Keyless browser recognition may require network access and its availability varies by browser and device.

## Optional providers

Copy `.env.example` to `.env` or set variables in the shell. Keep provider credentials on the server. Multiple providers can be enabled independently.

| Capability | Configuration | Keyless behavior |
| --- | --- | --- |
| Command transcription | `WISPR_FLOW_API_KEY` | Browser speech recognition when available, with typed fallback |
| Interview transcription and diarization | `DEEPGRAM_API_KEY` | Original recording and playback plus labelled transcript import |
| Scoped reasoning | `OPENAI_API_KEY`, optional `OPENAI_MODEL` | Local command parsing, claim comparison, follow-up generation and attributed article drafts |
| Spoken responses | Browser speech synthesis | Same browser feature, subject to available voices |

Wispr Flow uses server-authenticated REST with one 16 kHz mono PCM WAV request per locally detected utterance. The browser continuously listens after activation and closes each utterance on a pause. Wispr Flow returns the recognized text at the end of the turn. Browser speech recognition can display interim text. Interview audio is never sent to Wispr Flow by this app.

Deepgram uses a separate prerecorded audio adapter with post-capture speaker diarization. Start it from the saved recording and authorize that transfer. Speaker labels apply within that recording. The system preserves the original audio and transcription separately, and flags low-confidence, overlapping, unassigned or untimed material for review. English, Hindi and Telugu are available as requested or detected languages where supported by the provider. Accuracy, overlap handling and mixed speech depend on the service and are not benchmarked.

Enable external reasoning under **Personal Profile**. The provider receives bounded instructions or excerpts for the requested task. Confidentially marked source excerpts are excluded from investigation and draft ordering requests, and drafts with confidential sources cannot be sent for translation. Keep speaker names and other sensitive material out of commands sent to a speech provider. Optional providers may incur charges.

Provider implementation references include the [Wispr Flow REST quickstart](https://api-docs.wisprflow.ai/rest_api_quickstart), [Wispr Flow WebSocket protocol](https://api-docs.wisprflow.ai/websocket_api), [Deepgram diarization](https://developers.deepgram.com/docs/diarization), [Deepgram language support](https://developers.deepgram.com/docs/nova-3-language-prompting) and [OpenAI structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs).

## Design

- `src/` contains the React editorial workspace, browser voice state machine, voice activity detection, MediaRecorder and IndexedDB recovery for stopped recordings.
- `public/audio-worklet.js` captures microphone samples for voice activity detection. Vite copies it into the production build.
- `scripts/dev.js` starts Vite and the local API together. The Docker build serves the compiled React assets through the Node server.
- `server/conversation.js` handles validated intents, scoped context, mode gating and one-use confirmations.
- `server/investigation.js` extracts claims, compares numeric and chronological evidence, and recomputes questions when evidence changes.
- `server/memory.js` stores local profile consent, searchable history and style learning from distinct approved investigations.
- `server/editorial.js` builds attributed article blocks, validates source references, saves versions and gates export behind approval.
- `server/providers.js` adapts external voice, transcription and reasoning services.
- `server/schema.sql` defines the SQLite models and source relationships.

Local evidence rules flag discrepancies for reporting. They do not determine truthfulness. The prototype never publishes an article. Record only with permission and use fictional or authorized material. This single-user prototype has no authentication or encryption at rest and should stay on the local machine. To delete a case with its associated media and drafts, open **Case settings** and enter its full title when prompted. Stopped audio that could not reach the server stays in **Recordings** for retry or explicit deletion.

## Test

```sh
npm test
npm run test:browser
```

Integration tests use temporary data directories and simulated external-provider responses. They cover the voice intent workflow, consent, audio persistence and ranges, dynamic discrepancies, compatible accounts, source preservation, editing, review gates, export, personalization and restart persistence. The optional browser smoke test requires Chrome or Chromium. Set `CHROME_BIN` if it is installed in a custom location. It simulates recognition and synthesis and uses Chrome's fake microphone with the real browser recorder. To run the live-provider and clean Docker checks, follow [Implementation status](docs/IMPLEMENTATION_STATUS.md). The fictional demo script is in [Three-minute demo](docs/DEMO.md). The [Pitch deck outline](docs/PITCH_DECK.md) includes the proposed pilot and success measures.
