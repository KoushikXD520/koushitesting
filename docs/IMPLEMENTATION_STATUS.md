# Round 2 implementation status

## Implemented locally

| Area | Working behavior |
| --- | --- |
| Startup | React and Vite frontend, port 3000 in development and production, configurable display name, SQLite initialization, credential-free UI and per-provider status |
| Conversational intelligence | Browser voice session and speech synthesis, persistent command surface, mode and consent controls, allowlisted intent execution, common contextual references and typed commands |
| Recording and evidence | Consent-gated MediaRecorder, paused/resumed capture, original audio upload and playback, timestamp seeking, labelled transcript import, corrections alongside originals, speaker profiles, documents and observations |
| Investigation intelligence | Claim sourcing, simple location and period checks, numeric and chronology comparison, possible explanations, reporter decisions and dynamic follow-up questions |
| Editorial intelligence | Attributed source-linked drafts, source-preserving edit operations, version history, undo, restore, editorial approval and Markdown or text export |
| Adaptive memory | Searchable work and interview history, consent-based short-headline preferences and explicit terminology preferences |
| Privacy | Immediate mute and explicit reactivation, configurable external reasoning, per-recording transcription permission, confidential-profile markings and confirmed case deletion |

## Provider-dependent and partial

- **Wispr Flow** receives complete utterances over REST after browser-side voice activity detection. This implementation does not stream partial transcripts over Wispr WebSockets.
- **Diarization** runs after capture and explicit approval to transmit the recording to Deepgram. Accuracy and overlapping speaker detection depend on provider output. Speaker labels have recording-local scope and names require reporter identification. Local mode publishes no invented positions or speaker assignments.
- **Language support** offers English (India), Hindi and Telugu through available STT, selected browser locales and transcript languages. The local command grammar is primarily English with a limited Hindi/Telugu command subset and mixed-language summary recognition. Advanced intent interpretation and translation require enabled reasoning. Quality across accents and code-switching needs live testing.
- **Investigation reasoning** uses deterministic within-case comparisons and manual clarification. Optional external reasoning suggests one additional evidence-linked question on request. Cross-case automated contradiction analysis, entity normalization and general semantic entailment are outside the prototype.
- **Editorial reasoning** can recommend ordering the existing evidence and translate a source-linked draft. Local generation attributes original quotations. Citation IDs and output shape are checked. Semantic accuracy of reporter-authored prose, provider translation and evidence-to-text correspondence is part of human review.
- **Personalization** uses repeated approvals to infer headline length. It does not infer ideological preferences or remove opposing accounts. Explicit local terms can be included in the Wispr dictionary when learning is enabled.
- **Recovery** covers recorded audio after stopping or emergency mute. Abrupt tab or browser termination during recording can lose unsaved audio. Local storage can be full or disabled.

## Verification

`npm test` covers six credential-free integration scenarios. `npm run test:browser` covers desktop and mobile workflow, simulated speech recognition and synthesis, real browser recording with a fake microphone, and emergency mute with local recovery. The local app was also started on port 3000 with `.env` absent.

Docker was unavailable on the build machine, so a fresh Compose build and container restart remain unverified. External providers were tested with simulated responses where exercised. Physical-microphone speech recognition, provider diarization accuracy and live multilingual behavior remain unverified.

For live acceptance on a compatible machine:

1. Run `docker compose up --build` from a fresh checkout with no `.env`. Load port 3000, create an investigation, run `docker compose restart`, then confirm the case is retained.
2. Connect a microphone and activate voice. Speak the demo commands and verify the listening, processing and spoken-response states as well as the manual emergency mute.
3. Configure Wispr Flow and Deepgram. Record two consenting speakers. Verify the original is playable, then authorize transcription and inspect the returned speaker labels and playback offsets.
4. If you configure OpenAI, opt in and verify a scoped contextual question and translation on fictional material. Review the result with a fluent speaker.
5. While recording with an opted-in activation service, speak an instruction without the wake phrase. Confirm it has no effect. Use the wake phrase to stop, then enter Private Mode and verify microphone use ends.

## Reserved for a later product

Real-time multilingual interview coaching, richer knowledge graphs, public-record retrieval and proactive monitoring, cross-case relationship discovery, team and newsroom accounts, strong source confidentiality controls, live collaboration, publishing integrations and advanced offline transcription or synchronization.
