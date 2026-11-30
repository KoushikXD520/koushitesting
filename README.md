# Fieldnotes · Round 2

Fieldnotes is a local, voice-first investigation workspace for independent journalists and small regional newsrooms. It keeps an interview’s original audio and manually prepared transcript together in the investigation.

**Round 2 without API keys:** Create and manage an investigation, record and play back an interview, and type or paste a speaker-labelled transcript. Automatic interview transcription and speaker labelling require Deepgram. The demo focuses on the keyless workflow.

## Run with Docker

Install and start Docker Desktop or use Docker Engine with Compose. From the repository root containing `docker-compose.yml`, run:

```sh
docker compose up --build
```

Open [localhost:3000](http://localhost:3000). The application starts without an `.env` file or provider keys. To stop it, press `Ctrl+C` in the terminal or run `docker compose down` from the same folder. The named `fieldnotes_data` volume retains investigations and recordings across container recreation.

## Run locally with Node.js

Use Node.js 24 or newer. From the repository root:

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). In Windows PowerShell, use `npm.cmd` in place of `npm` if needed. Run `npm start` to build the React frontend and serve it through the Node backend. Local data defaults to the repository’s `data/` folder. Set `DATA_DIR` to use another location.

## Try the keyless workflow

1. Choose **New investigation** and give the case a title. If browser speech recognition is available on your device, select **Start voice session** and try “Create an investigation about water supply at the market.”
2. Choose **Record interview**. Confirm once participants consent. Record, pause or resume as needed, then select **Stop & save**.
3. Open **Recordings**, select the saved interview, and play the original audio. Choose **Import labelled transcript**. Type or paste one speaker-labelled statement per line.

```text
Vendor: We had to buy water for the stalls on three mornings.
Market coordinator: The shared tap was working again by Thursday.
```

Enter timestamps only when they match the original recording. You can correct transcript text from the recording view. Use the visible mute control or `Alt+Shift+M` to enter Private Mode.

## Optional configuration

Copy `.env.example` to `.env` only when you want to configure a provider. Keep real keys on the server and out of Git. The **Personal Profile** view shows provider availability.

| Setting              | Purpose                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `APP_NAME`           | Optional workspace display name. Defaults to Fieldnotes.                                                             |
| `WISPR_FLOW_API_KEY` | Transcribes spoken app commands. Browser recognition is a separate option where available.                           |
| `DEEPGRAM_API_KEY`   | Transcribes saved interview audio and assigns timestamped speaker labels after the reporter authorizes the transfer. |
| `OPENAI_API_KEY`     | Enables optional scoped reasoning after opt-in, including contextual questions and editorial assistance.             |
| `OPENAI_MODEL`       | Optional model override for external reasoning.                                                                      |

Browser speech recognition and synthesis depend on the device and browser. The code also contains rule-based claim comparison, follow-up questions, and draft generation. Treat these as limited prototype functions and review their results before relying on them.

## Test

```sh
npm ci
npm test
npm run test:browser
```

The first suite covers six integration scenarios, including keyless startup and saved data. The optional browser suite requires Chrome or Chromium. Set `CHROME_BIN` if your browser is installed in a custom location. It uses simulated speech recognition and synthesis and Chrome’s fake microphone with the real recorder. A clean Docker build and volume persistence after container recreation were also verified with the matching submission source. Live provider accuracy remains unverified.

## Project files

- `src/` contains the React interface and browser voice and recording code.
- `server/` contains the Node API, SQLite schema, and optional provider adapters.
- `tests/` contains the integration and browser tests.

Fieldnotes is a single-user localhost prototype. Use fictional material or records you have permission to collect. Ask for recording consent before capture and permission before sending audio to an external provider.
