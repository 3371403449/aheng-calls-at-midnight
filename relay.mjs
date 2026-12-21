import { classify, reply, createStory } from './aheng.mjs';
import { llmReply, llmReplyStream } from './llm.mjs';

const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e']);

/** Split spoken prose at sentence boundaries while preserving punctuation. */
export function splitSentences(input) {
  const text = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!/[.!?]/.test(ch)) continue;
    if (ch === '.' && text[i + 1] === '.') continue;
    let end = i + 1;
    while (/[.!?]/.test(text[end] || '')) end++;
    const before = text.slice(start, i + 1).trim();
    const word = (before.match(/([A-Za-z.]+)$/)?.[1] || '').toLowerCase().replace(/\.$/, '');
    const next = text[end] || '';
    if (ch === '.' && (ABBREVIATIONS.has(word) || /^[a-z]/.test(next))) continue;
    while (/["”’]/.test(text[end] || '')) end++;
    const sentence = text.slice(start, end).trim();
    if (sentence) out.push(sentence);
    start = end;
    while (/\s/.test(text[start] || '')) start++;
    i = start - 1;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}
export const sentenceSplitter = splitSentences;
export const sentenceSplit = splitSentences;

export const DTMF_MAP = Object.freeze({
  '1': 'I want comfort. Stay with me.',
  '2': 'I have a question about the road.',
  '0': '',
  '#': '__repeat__'
});

function safeMask(value) {
  const s = String(value || '');
  return s.length > 4 ? `${'*'.repeat(Math.max(0, s.length - 4))}${s.slice(-4)}` : '****';
}

/** Create a dependency-free Conversation Relay message handler for unit tests and server use. */
export function createRelayHandler({ send, state = createStory(), callSid = '', from = '', llm = llmReply, llmStream = llmReplyStream, env = process.env, log = () => {}, onEnding = () => {} } = {}) {
  if (typeof send !== 'function') throw new TypeError('send is required');
  const session = { state, callSid, from, to: '', customParameters: {}, interrupted: false, abortController: null, pending: new Set(), lastText: '', setup: false };
  const emit = (obj) => { send(obj); };
  const streamText = async (text, ending = null) => {
    const started = Date.now();
    const sentences = splitSentences(text);
    const parts = sentences.length ? sentences : [String(text || '')];
    for (let i = 0; i < parts.length; i++) {
      if (session.interrupted && i < parts.length - 1) break;
      if (i === 0) log({ event: 'relay_first_token', callSid: session.callSid, ttfbMs: Date.now() - started });
      emit({ type: 'text', token: parts[i], last: i === parts.length - 1 });
      session.lastText = parts[i];
    }
    if (!parts.length || !parts[parts.length - 1]) emit({ type: 'text', token: '', last: true });
    if (ending) { emit({ type: 'end', handoffData: JSON.stringify({ ending }) }); onEnding(ending); }
  };
  const respond = async (input, options = {}) => {
    const started = Date.now();
    session.interrupted = false;
    const controller = new AbortController();
    session.abortController = controller;
    let result;
    try {
      const current = session.state;
      if (options.forceState || current.ended || classify(input) !== 'unknown' || typeof llmStream !== 'function') {
        result = reply(current, input, options.replyOptions || {});
        await streamText(result.text, result.ending);
      } else {
        let streamed = false;
        let streamEnded = false;
        const fallback = () => reply(session.state, input);
        result = await llmStream(current, input, {
          env, signal: controller.signal,
          onSentence: async (sentence, last) => { streamed = true; streamEnded = !!last; emit({ type: 'text', token: sentence, last: !!last }); session.lastText = sentence; },
          onFirstToken: () => log({ event: 'relay_first_token', callSid: session.callSid, ttfbMs: Date.now() - started })
        });
        if (controller.signal.aborted || session.interrupted) return;
        if (!streamed || !result || !result.text || result.streamFailed) {
          result = result?.streamFailed ? await llm(current, input, { env, signal: controller.signal }) : (result?.text ? result : await llm(current, input, { env, signal: controller.signal }));
          if (!result?.text) result = reply(current, input);
          await streamText(result.text, result.ending);
        } else if (!result.ending && !streamEnded) {
          // llmReplyStream emits last=false sentence chunks; close every turn explicitly.
          emit({ type: 'text', token: '', last: true });
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      result = reply(session.state, input, options.replyOptions || {});
      await streamText(result.text, result.ending);
      log({ event: 'relay_reply_fallback', callSid: session.callSid, error: error?.message || String(error) });
    } finally { if (session.abortController === controller) session.abortController = null; }
  };
  const handle = async (message) => {
    const msg = typeof message === 'string' ? JSON.parse(message) : (message || {});
    if (msg.type === 'setup') {
      session.setup = true; session.callSid = msg.callSid || session.callSid; session.from = msg.from || session.from;
      session.to = msg.to || session.to; session.customParameters = msg.customParameters || {};
      log({ event: 'relay_setup', callSid: session.callSid, from: safeMask(session.from) });
      return session;
    }
    if (msg.type === 'prompt') {
      if (msg.last !== true) return session;
      const input = msg.voicePrompt ?? msg.text ?? '';
      const interrupted = session.interrupted;
      session.interrupted = false;
      return respond(input, interrupted ? { forceState: true, replyOptions: { interrupt: true } } : { forceState: classify(input) !== 'unknown' });
    }
    if (msg.type === 'interrupt') {
      session.interrupted = true;
      if (session.abortController) session.abortController.abort();
      return session;
    }
    if (msg.type === 'dtmf') {
      const digit = String(msg.digit || '');
      if (digit === '#') return streamText(session.lastText || 'Aheng: The line is quiet. Tell me what you hear.');
      if (digit in DTMF_MAP) return respond(DTMF_MAP[digit], { forceState: true, replyOptions: digit === '0' ? { silence: true } : {} });
      return streamText(`Aheng: ${session.state.name || 'traveler'}, press one to stay close, two to ask, or zero for silence.`);
    }
    if (msg.type === 'error') { log({ event: 'relay_error', callSid: session.callSid, description: String(msg.description || '').slice(0, 300) }); return session; }
    return session;
  };
  return { session, handle, respond, streamText, cancel: () => session.abortController?.abort() };
}

export { safeMask };
export async function handleRelayMessage(handler, message) { return handler.handle(message); }
