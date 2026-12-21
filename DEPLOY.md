# Deploying the Conversation Relay server

The process is a single Node 20 process with no package install. It needs an always awake HTTPS endpoint and a WebSocket upgrade at `/relay`. Free plans that sleep can miss the first part of a call while the service wakes; check current pricing and plan limits before choosing a provider.

| Option | WebSocket and TLS | Sleep behavior and cost | Operations |
| --- | --- | --- | --- |
| Render | WebSockets work on web services; managed TLS and custom domains | Free services may sleep. Always on plans are paid; check current pricing | Environment secrets, deploy logs, health checks, and regions are in the dashboard |
| Railway | WebSockets, managed TLS, custom domains, and simple deploys | Usage based; a small always on service is usually inexpensive, but check current pricing | Variables and logs are easy to manage; choose a region near the Twilio edge used by callers |
| Own VPS | Full WebSocket control; terminate TLS with Caddy or nginx | Always on while the VM runs; check current provider pricing | You own patching, process supervision, logs, DNS, certificates, and firewall |

For hackathon judging, Railway is the practical choice when a judge will dial a real number: it starts quickly and can stay awake without a free sleep tier. For the cheapest always on setup, a small VPS is usually the lowest fixed cost after setup work. Select a region geographically close to the callers and the Twilio region handling the number.

## Recommended Railway path

1. Create a Railway service from this repository and select Node 20 or newer.
2. Set the start command to `node server.mjs`.
3. Add a public domain and keep the generated HTTPS certificate enabled. Set `PUBLIC_BASE_URL=https://your-domain.example`.
4. Add these variables in the secret/environment panel: `PORT` (Railway supplies this), `TWILIO_AUTH_TOKEN`, `PUBLIC_BASE_URL`, `LLM_API_KEY`, and optional `LLM_BASE_URL`, `LLM_MODEL`, `TWILIO_TTS_PROVIDER`, `TWILIO_VOICE`, `MAX_CONCURRENT_SESSIONS`, and `RELAY_IDLE_TIMEOUT_MS`. Never commit their values.
5. Configure the service health check as `GET /health`.
6. In the Twilio Console, open the voice capable number and set the incoming voice webhook to `https://your-domain.example/voice` with method **POST**. A status callback is optional.
7. Call the number from a test phone, watch structured service logs, and confirm that the `/relay` WebSocket connects. Conversation Relay uses the secure URL generated in the TwiML response.

The TwiML sets `dtmfDetection="true"`, `interruptible="speech"`, `language="en-US"`, configurable TTS provider/voice, and `profanityFilter="false"`. The story includes deliberate horror language and needs its original wording; do not enable a filter that changes spoken story lines.

During a call, DTMF `1` chooses comfort, `2` asks a road question, `0` invokes the silence response, and `#` repeats the last spoken sentence. Other digits receive an in-character instruction.

The streaming path aims to flush the first complete sentence as soon as it arrives (target roughly one second on a warm service) and keeps the overall LLM budget at four seconds. Structured logs include the time to the first token so this can be checked with a real call.
