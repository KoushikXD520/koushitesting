# Round 2 pitch deck content

## 1 · Reporting takes more than transcription

Reporters working on local livelihoods and public services collect evidence across interviews, field notes and scattered records. They need the time and context to compare those accounts and ask useful follow-up questions before writing.

## 2 · A voice-first investigation desk

Speak to create a case, record an interview, compare disputed accounts and edit an evidence-linked article. The workspace preserves original audio, identifies portions that need review and keeps the final decision with the journalist.

## 3 · Who would use it

Independent reporters, district stringers and small Telugu or bilingual newsrooms covering municipal services, market vendors, workers and local small businesses. A reporter uses the app in the field and brings the source-linked draft back for editorial review.

## 4 · What the prototype demonstrates

A resident and an official describe different durations for a supply problem. A third account offers a possible explanation. The workspace keeps all three statements, prompts the reporter to verify the relevant records and carries the attributed evidence into a versioned draft.

## 5 · Dependencies and failure risks

| Dependency | Risk | Round 2 response |
| --- | --- | --- |
| Wispr Flow or browser speech | Service outage, mic denial, accent errors, minute-based cost | Typed command fallback, visible transcripts, pause-based command capture and immediate mute |
| Deepgram | No network, processing delay, missed overlapping speech, audio processing costs | Preserve local audio, mark uncertain segments, retry or import labelled transcripts |
| Optional model API | Incorrect interpretation, fabricated prose, token cost | Restrict actions, scope inputs, validate evidence IDs and keep sourced local drafting available |
| Local device and storage | Unsaved capture loss or accidental exposure on a shared machine | Use sample or authorized material, restrict to localhost, make recovery and deletion visible |

## 6 · Proposed pilot and launch plan

Recruit **20–30 journalists across 3–5 small regional media houses in Telangana and Andhra Pradesh**. Start with opt-in participants and fictional or authorized stories. Observe end-to-end reporting sessions, test Telugu and Hindi speech with consenting reporters, log provider failures and measure time spent on interview processing and draft preparation.

Target **25–30% less interview-processing and draft-preparation time** against the participating reporters’ baseline. Target **at least 60% of in-product reporting and editing interactions completed by voice**. These are pilot targets. No adoption, customer feedback or outcome measurements have been collected.
