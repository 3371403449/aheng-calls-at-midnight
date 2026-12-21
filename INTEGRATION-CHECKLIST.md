# Twilio integration checklist

## Twilio account and number

- [ ] **Account owner:** Confirm the account is voice enabled and the number can receive calls.
- [ ] **Account owner:** Confirm billing/usage limits and the caller region for the demo.
- [ ] **Account owner:** Record the number and keep it out of source control and screenshots where practical.

## Conversation Relay access

- [ ] **Account owner:** Confirm Conversation Relay access/onboarding is enabled for the account and number.
- [ ] Verify the account's current Conversation Relay event and response schema against this server.

## Environment and secrets

- [ ] **Account owner:** Add `TWILIO_AUTH_TOKEN` to the host secret store.
- [ ] Set `PUBLIC_BASE_URL` to the public HTTPS origin with no trailing slash.
- [ ] Set `PORT` from the host and optionally `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`.
- [ ] Set optional `TWILIO_TTS_PROVIDER` and `TWILIO_VOICE`; never use real credentials in local tests.

## Deploy

- [ ] Deploy `node server.mjs` on an always awake Node 20+ service.
- [ ] Confirm TLS, a custom domain, WebSocket upgrades, and `GET /health` return 200.
- [ ] Choose a region close to the callers and Twilio's serving region.
- [ ] Check startup, idle timeout, maximum session, and log retention settings.

## Webhook wiring

- [ ] **Account owner:** Set the number's incoming voice webhook to `https://HOST/voice` with HTTP POST.
- [ ] **Account owner:** Add a status callback if call outcome tracking is needed.
- [ ] Confirm TwiML contains the secure `/relay` URL, welcome greeting, interruption, language, TTS, and DTMF attributes.

## Live call script

- [ ] Say a name and follow comfort prompts to reach the **release** ending.
- [ ] Answer the third call to verify the **taken** ending.
- [ ] Speak a birth date to verify the **sealed** ending (use a fictional date).
- [ ] Speak while Aheng is talking and confirm interrupt cancellation and a coherent next turn.
- [ ] Remain silent until the prompt is final and confirm the silence response.
- [ ] Press `1` for comfort, `2` for a question, `0` for silence, and `#` to repeat the last line.
- [ ] Hang up, call again from the same number, and confirm callback memory references the prior ending.

## Latency and failure checks

- [ ] Check structured `relay_first_token` logs and keep first spoken sentence near the target budget.
- [ ] Send a deliberately unknown prompt with the LLM available and verify sentence streaming.
- [ ] **Account owner:** Temporarily use a bad signature and confirm `/voice` returns 403 and an upgrade is closed.
- [ ] Stop or misconfigure the LLM and confirm the state machine keeps the call moving.
- [ ] Restart the service between turns and confirm a new call reconnects cleanly.

## Judging day

- [ ] **Account owner:** Confirm the number is reachable from the judge's likely network and region.
- [ ] Confirm the service is awake, has capacity, and has no pending deploy.
- [ ] Keep logs open for call SID, masked caller, first-token timing, errors, and ending code.
- [ ] Keep a fictional fallback script ready if the provider or phone network has an outage.
