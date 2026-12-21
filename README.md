# Aheng Calls at Midnight

A dependency free, local prototype for a roughly four minute voice first ghost story. The caller walks with Aheng, a bride trapped on a midnight wedding road. Dialogue is in English; *suona* is a traditional Chinese reed horn. The caller can reach three story endings: release Aheng across the bridge, answer the third call and be taken, or speak a birth date and sign the wedding contract. Repeated silence can also close the line gently.

## Play locally

Open `index.html` in a modern browser. The story engine is inlined, so it runs as a single file with no network requests. Enter a local caller ID, then press **Call Aheng**. The ID is only a browser storage key; use a fictional identifier. The story asks for a name, which is used through the dialogue. TTS is optional and off by default. Use the quick replies, type freely, or press **Silence** to simulate a timeout. Typing while Aheng is speaking triggers an interruption.

## Architecture

`aheng.mjs` is the shared ES module. It exports the story state machine, intent and rule break detection, endings, and storage helpers. The browser simulator stores only the chosen name, ending code, and call count in localStorage under the caller ID. Birth date input is detected but is never written to storage. Self harm language exits the fiction and returns support guidance.

`server.mjs` uses only Node built ins. `POST /voice` validates `X-Twilio-Signature` when `TWILIO_AUTH_TOKEN` is set and returns TwiML with a secure Conversation Relay connection. `/relay` validates the upgrade signature and handles setup, final prompts, interruptions, DTMF, provider errors, sentence streaming, ping/pong, close frames, fragmented frames, idle timeouts, and a concurrent session cap. Sessions and callback memory are intentionally in memory, so a process restart starts a fresh call. If the auth token is unset, the server logs a loud local-development warning and allows requests.

For unknown free-form prompts, `llm.mjs` optionally calls an OpenAI-compatible chat completions endpoint. Set `LLM_API_KEY`, and optionally `LLM_BASE_URL` (defaults to `https://api.openai.com/v1`) and `LLM_MODEL` (defaults to `gpt-4o-mini`). Calls time out after four seconds by default and fall back to the local story response on missing credentials or errors. Classified rule violations and ending decisions remain in the state machine. Do not send real personal information to a configured provider.

See [VOICE-DESIGN.md](VOICE-DESIGN.md) for pacing and sound direction, and [submission](submission/devpost-description.md) for draft presentation materials.

The server also includes an original synthesized SFX pack. Regenerate its WAV assets with `python3 tools/synthesize_sfx.py`; relay playback is currently an instruction stub.

Run the checks with:

```sh
node test.mjs
```

Run the server locally with:

```sh
node server.mjs
```

Set `PORT` to change the listening port. `GET /health` returns a basic health response.

## Connecting Twilio

1. Buy or attach a Twilio voice capable phone number and configure its incoming voice webhook to `https://YOUR_HOST/voice` using HTTP POST.
2. Deploy behind HTTPS with WebSocket upgrade support. Set `PUBLIC_BASE_URL` to the public HTTPS origin so signatures remain valid behind a TLS terminating proxy.
3. Set `PORT` in the hosting environment and keep `TWILIO_AUTH_TOKEN` and any LLM key in the provider secret store; never commit credentials. `GET /health` is the health check.
4. The default TTS provider and voice can be changed with `TWILIO_TTS_PROVIDER` and `TWILIO_VOICE`. `profanityFilter` is off because the story contains intentional horror wording.
5. Keep startup fast and use an always awake host for live judging. See [DEPLOY.md](DEPLOY.md) and [INTEGRATION-CHECKLIST.md](INTEGRATION-CHECKLIST.md) for deployment and live-call checks.

## Safety and scope

The prototype asks for no real personal information. Birth dates are treated as fictional story input and are not stored. For self harm statements, it leaves character and gives crisis contacts (including 988 in the U.S. and Canada); local emergency and crisis services should be used elsewhere.

## License

Released under the [MIT License](LICENSE).

## Repository status

Live Twilio number integration is pending.
