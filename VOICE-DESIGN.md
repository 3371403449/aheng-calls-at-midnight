# Voice design

## Voice and pacing

Use a calm, intimate English female voice with a low-mid register and clear consonants. Conversation Relay voice names vary by enabled provider and account; audition `Google.en-US-Neural2-F` and `Google.en-US-Wavenet-F` where available, then choose the warmer, less polished take. Keep a neutral US English baseline so the short dialogue stays intelligible. This prototype's browser TTS is an optional local preview; provider selection is a deployment setting.

Target 0.92x conversational speed at the opening, 0.86x on the bridge, and 0.80x at an ending. Pause 350 ms after a direct address, 650 ms before a rule, and about 1.1 s before the final line. Do not stretch individual words.

## Sound cues

Keep the voice in front. A distant, breathy suona note introduces the call and returns once at the third-call warning. Wooden sedan wheels sit quietly under the opening. A dry paper rustle marks the turning paper figures; avoid a loud jump scare.

| File | Duration | Trigger | Loop | Mix guidance |
|---|---:|---|---|---|
| `suona-opening.wav` | 3.2 s | setup; reprise at beat 3; taken ending | no | Distant, about 9 dB below voice |
| `sedan-wheels.wav` | 4 s | setup | yes | Quiet bed, about 16 dB below voice |
| `paper-rustle.wav` | 1.8 s | bridge beat 2 and warning beat 3 | no | Restrained, about 12 dB below voice |
| `bridge-water.wav` | 4 s | bridge beat 2 and release ending | yes | Dark quiet bed, about 15 dB below voice |
| `wedding-brush.wav` | 2.2 s | sealed ending | no | Soft detail, about 10 dB below voice |

These cues are original deterministic synthesis from oscillators and generated noise; no samples or network assets are used. WAV files are mono 16-bit at 22050 Hz. Convert to the telephony playback format and sample rate in the media layer when a real playback adapter is added. Relay SFX currently emit playback instruction stubs to the server log; sending the nonstandard websocket message is gated by `SFX_RELAY_MESSAGES=1` because Conversation Relay may reject it. No blocking TwiML `<Play>` is inserted.

## Silence and interruption

The state machine escalates three explicit silence turns: check whether the caller is present, offer one last breath, then end the story gently. A real relay deployment still needs timed silence events to trigger those turns at the intended 3/6/10 second marks. On barge-in, abort pending model work and acknowledge the caller while retaining the current story beat. Provider-level audio cancellation remains unverified until a live call.

## Latency budget

Target first audible response within 800 ms at p95. Reserve about 150 ms for event handling, 100 ms for state and prompt assembly, 400 ms for model response, and 150 ms for TTS start. Keep the model deadline at 4 seconds as an outer timeout and fall back to the local state machine if it expires. Production measurements should replace these targets.

## Pronunciation guide

| Name | IPA | Approximation |
|---|---|---|
| Aheng | /ɑː həŋ/ | ah-hung, soft final ng |
| suona | /swɔː nə/ | SWAW-nuh |
| zishi | /tsɨ ʂɻ̩/ | tsuh-shrr, two light syllables |
| sedan | /sɪˈdæn/ | si-DAN |

Provider voice catalogs and phoneme support change; confirm these candidates and pronunciations in the target Conversation Relay configuration before a live call.
