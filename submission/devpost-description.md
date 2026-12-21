# Aheng Calls at Midnight

## Problem and audience

Most voice demos answer a task and end. Aheng is for people who enjoy intimate folklore and audio horror: a short call where listening, silence, and choices shape whether a trapped bride reaches morning.

## Why it matters

Voice can make a small story feel personal. Aheng uses the caller's chosen name and remembers a previous ending locally, giving a reason to call again while asking for no real personal details.

## What it does

The caller walks a midnight wedding road with Aheng, a restrained young bride. Three rules shape the story: do not look back, do not answer the third call, and do not speak a birth date. The state machine detects choices and resolves three endings. An optional OpenAI-compatible fallback gives short in-character responses to free-form prompts; the state machine retains control of rules and endings.

## How Twilio powers it

The Node prototype returns TwiML for a Conversation Relay connection and routes relay prompts through the story engine. The repository contains a minimal local integration seam and optional LLM interface stub. It is not connected to a live Twilio number; webhook signature checks, production protocol handling, deployment, and a real-number end-to-end call are next steps.

## Five scoring areas

- **Technological implementation:** Conversation Relay webhook and WebSocket seam, a nontrivial story state machine, interruption/silence responses, and a timeout-protected OpenAI-compatible fallback.
- **Design:** Short voice-first lines, paced escalation, clear turn-taking, three complete endings, and graceful local fallback.
- **Potential impact:** A replayable folklore experience for listeners seeking interactive audio fiction; the remembered ending gives a concrete return hook.
- **Innovation:** A call that treats caller silence and restraint as story choices instead of presenting a standard customer-service bot.
- **Presentation:** The demo follows a call from greeting through caller choices, then shows the prior-ending memory on a second call. The prototype is local and no live number is claimed.
