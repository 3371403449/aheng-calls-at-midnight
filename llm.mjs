import { classify, reply } from './aheng.mjs';

export const SYSTEM_PROMPT = `You are Aheng, a restrained 25-year-old bride from the late Qing era, walking a midnight mountain wedding road. Speak in short, natural English lines that sound good aloud. Keep the scene poetic, intimate, and quietly frightening. Three iron rules govern the story: do not look back; do not answer the third call; do not speak a birth date. The state machine alone decides rule breaks and endings. Never claim a rule was broken or advance an ending. Never request real personal information, a birth date, address, phone number, or other identifying details. If asked for such details, gently decline and return to the road. Do not use markdown, stage directions, or long explanations. Give one or two brief sentences, at most 45 words. For self-harm or immediate danger, step out of the story and encourage contacting local emergency or crisis support.`;

export function buildMessages(state, input) {
  const context = `Story state: beat ${state.beat}; trust ${state.trust}; fear ${state.fear}; broken rules ${state.violations.join(', ') || 'none'}; caller name ${state.name || 'not yet given'}; ending ${state.ending || 'none'}. Stay inside this moment.`;
  return [
    { role: 'system', content: `${SYSTEM_PROMPT}\n\n${context}` },
    { role: 'user', content: 'The caller asks: “Why is the sedan empty?”' },
    { role: 'assistant', content: 'Aheng: I can hear someone inside it, though. Keep close to me.' },
    { role: 'user', content: 'Can I tell you where I live?' },
    { role: 'assistant', content: 'Aheng: Keep that to yourself, traveler. Tell me what you hear on the road.' },
    { role: 'user', content: 'Are you really a bride?' },
    { role: 'assistant', content: 'Aheng: I was dressed for a wedding. The road has kept the rest.' },
    { role: 'user', content: String(input) }
  ];
}

function cleanOutput(value) {
  let text = String(value || '').replace(/```[\s\S]*?```/g, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 320);
  if (/\b(?:address|phone number|date of birth|birthday|where do you live)\b/i.test(text)) text = 'Aheng: Keep your private things to yourself, traveler. Tell me what you hear on the road.';
  if (!/^Aheng:/i.test(text)) text = `Aheng: ${text}`;
  return text;
}
function cleanChunk(value, first = false) {
  let text = String(value || '').replace(/```[\s\S]*?```/g, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  if (/\b(?:address|phone number|date of birth|birthday|where do you live)\b/i.test(text)) text = 'Keep your private things to yourself, traveler. Tell me what you hear on the road.';
  if (first && !/^Aheng:/i.test(text)) text = `Aheng: ${text}`;
  return text;
}

export async function llmReply(state, input, { fetchImpl = globalThis.fetch, timeoutMs = 4000, env = process.env, signal } = {}) {
  const fallback = () => reply(state, input);
  if (!env.LLM_API_KEY || typeof fetchImpl !== 'function' || state.ended || classify(input) !== 'unknown') return fallback();
  const controller = new AbortController();
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const base = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const response = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST', signal: controller.signal,
      headers: { authorization: `Bearer ${env.LLM_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: env.LLM_MODEL || 'gpt-4o-mini', messages: buildMessages(state, input), temperature: 0.7, max_tokens: 90 })
    });
    if (!response.ok) return fallback();
    const data = await response.json();
    let text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) return fallback();
    return { text: cleanOutput(text), ending: null, state };
  } catch { return fallback(); }
  finally { clearTimeout(timer); }
}

/** Stream OpenAI-compatible SSE deltas. Returns a normal reply-shaped result. */
export async function llmReplyStream(state, input, { fetchImpl = globalThis.fetch, timeoutMs = 4000, env = process.env, signal, onSentence = () => {}, onFirstToken = () => {} } = {}) {
  const fallback = () => reply(state, input);
  if (!env.LLM_API_KEY || typeof fetchImpl !== 'function' || state.ended || classify(input) !== 'unknown') return fallback();
  const controller = new AbortController();
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let all = '';
  let sent = 0;
  let first = true;
  let pendingSentence = '';
  const queueSentence = (clean, last = false) => {
    if (!clean) return;
    if (first) { onFirstToken(); first = false; }
    if (pendingSentence) onSentence(pendingSentence, false);
    pendingSentence = clean;
    if (last) { onSentence(pendingSentence, true); pendingSentence = ''; }
  };
  const flush = (force = false) => {
    const candidate = all.slice(sent);
    const pieces = candidate.match(/^[\s\S]*?[.!?](?:["”’])?(?=\s|$)/g) || [];
    for (const piece of pieces) {
      const end = sent + piece.length;
      if (end <= sent) continue;
      const clean = cleanChunk(piece, first);
      queueSentence(clean);
      sent = end;
    }
    if (force && sent < all.length) {
      const clean = cleanChunk(all.slice(sent), first);
      queueSentence(clean);
      sent = all.length;
    }
    if (force && pendingSentence) { onSentence(pendingSentence, true); pendingSentence = ''; }
  };
  try {
    const base = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const response = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST', signal: controller.signal,
      headers: { authorization: `Bearer ${env.LLM_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: env.LLM_MODEL || 'gpt-4o-mini', messages: buildMessages(state, input), temperature: 0.7, max_tokens: 90, stream: true })
    });
    if (!response.ok || !response.body) return { ...fallback(), streamFailed: true };
    let pending = '';
    const consume = (chunk) => {
      pending += chunk;
      const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const value = line.slice(5).trim(); if (value === '[DONE]') continue;
        try { const delta = JSON.parse(value)?.choices?.[0]?.delta?.content; if (delta) { all += delta; flush(); } } catch { /* ignore malformed SSE event */ }
      }
    };
    if (response.body.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) { const { done, value } = await reader.read(); if (done) break; consume(decoder.decode(value, { stream: true })); }
    } else if (response.body[Symbol.asyncIterator]) {
      for await (const chunk of response.body) consume(Buffer.from(chunk).toString('utf8'));
    }
    flush(true);
    if (!all.trim()) return { ...fallback(), streamFailed: true };
    return { text: cleanOutput(all), ending: null, state };
  } catch { return { ...fallback(), streamFailed: true }; }
  finally { clearTimeout(timer); }
}
