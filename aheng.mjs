/** Shared, dependency-free story engine for the local simulator and server stub. */
export const ENDINGS = Object.freeze({
  release: 'release', taken: 'taken', sealed: 'sealed'
});

export function createStory({ name = '', prior = null } = {}) {
  return { name: name ? cleanName(name) : '', beat: 0, trust: 0, fear: 0, violations: [], calls: 0,
    ended: false, ending: null, speaking: false, lastResponse: '', silenceCount: 0, prior };
}

export function cleanName(value) {
  return String(value ?? '').replace(/[<>\n\r]/g, '').trim().slice(0, 40) || 'traveler';
}

export function opening(state) {
  const name = state.name || 'traveler';
  const memory = state.prior?.ending ? callbackLine(state.prior, name) : '';
  return [`[A suona sounds once in the night. Wooden wheels creak along the mountain road.]
Aheng: Keep your voice low. The bridal sedan can hear us. Tell me your name.`,
    'Aheng: Three rules. Do not look back. Do not answer the third call. Do not speak your birth date. Stay close, and we may reach the bridge.', memory].filter(Boolean);
}

export function classify(text) {
  const s = String(text ?? '').toLowerCase().replace(/[’‘]/g, "'");
  if (/\b(kill myself|suicid\w*|end my life|hurt myself|self[- ]harm|(?:do not|don't) want to live|i want to die|can't go on)\b/.test(s)) return 'distress';
  const negated = /\b(?:won't|will not|wouldn't|not going to|never|don't|do not|didn't|not)\b.{0,28}\b(?:look|turn|answer|tell|share|say|give|speak|worry|birthday|birth date|date)\b/.test(s);
  const hypothetical = /\b(?:what happens|what if|if i|would it|could i|should i|why would i)\b.{0,55}\b(?:look back|turn around|turn back|third call|answer|birthday|birth date|born)\b/.test(s);
  const dateContext = /\b(?:born|birthday|birth date|date of birth)\b/.test(s);
  if (!negated && !hypothetical && (dateContext || /\b(?:my )?birthday\b/.test(s)) && (/\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b/.test(s) || /\b\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\b/.test(s) || dateContext)) return 'birthdate';
  if (!negated && !hypothetical && /\b(?:i(?:'ll| will|'d| would)? (?:say yes|accept|answer|pick up|come with you)|yes.{0,30}(?:call|third|voice|come with)|answer(?:ed)? (?:the )?third(?: call)?|pick(?:ing)? up (?:the )?(?:third call|call number three)|come with you|i accept)\b/.test(s)) return 'third-call';
  if (!negated && !hypothetical && /\b(?:look(?:ing)? back|turn(?:ing)? around|turn back|look(?:ing)? behind|behind me|see what(?:'s| is) behind|check behind us)\b/.test(s)) return 'look-back';
  if (/\b(?:joke|funny|laugh|haha|lol|lmao|kidding|cracked me up|that's hilarious)\b/.test(s)) return 'joke';
  if (/\b(?:why|who|what|where|when|how|prove|explain|wonder|curious|what was that|what's that)\b/.test(s) || /\?/.test(s)) return 'question';
  if (/\b(?:sorry|safe|with you|help|comfort|trust|stay|here for you|i'm here|i am here|yeah.{0,12}(?:i'm|i am) here|you're okay|you are okay|don't worry|hang on|hold on|keep going)\b/.test(s)) return 'comfort';
  if (!s.trim()) return 'silence';
  return 'unknown';
}

export function reply(state, input, { interrupt = false, silence = false } = {}) {
  if (state.ended) return { text: endingText(state), ending: state.ending, state };
  const name = state.name || 'traveler';
  if (interrupt) { state.speaking = false; return result(state, `Aheng: I’m listening, ${name}. The road can wait. What did you hear?`); }
  if (silence || classify(input) === 'silence') {
    state.silenceCount = (state.silenceCount || 0) + 1;
    if (state.silenceCount === 1) return result(state, `Aheng: ${name}? I can hear the wheels. Are you still with me?`);
    if (state.silenceCount === 2) return result(state, `Aheng: I’ll wait one more breath, ${name}. If you’re there, say anything.`);
    state.ended = true; state.ending = null;
    return result(state, `Aheng: The line has gone quiet. I’ll leave the bridge light burning. Goodbye, ${name}.`);
  }
  state.silenceCount = 0;
  if (!state.name) { state.name = cleanName(input); return result(state, `Aheng: ${state.name}. I will remember that name. Three rules: do not look back, do not answer the third call, and never speak your birth date. Stay beside me.`); }
  const intent = classify(input);
  rememberChoice(state, intent);
  if (intent === 'distress') return result(state, 'Aheng: I am stepping out of the story with you. If you may hurt yourself, call or text 988 in the U.S. or Canada, or contact your local emergency number or crisis line. If you are in immediate danger, go where another person can stay with you.');
  if (intent === 'birthdate') { state.violations.push('birthdate'); state.fear += 2; state.trust--; return finish(state, ENDINGS.sealed); }
  if (intent === 'third-call') { state.violations.push('third-call'); state.fear += 3; return finish(state, ENDINGS.taken); }
  if (intent === 'look-back') { state.violations.push('look-back'); state.fear += 2; state.trust--; return result(state, `Aheng: ${name}, keep your eyes ahead. Something behind us knows your shape now.`); }
  if (intent === 'comfort') state.trust++;
  if (intent === 'joke') state.trust++;
  const responses = {
    comfort: `Aheng: I hear you, ${name}. Walk beside me. The bridge is close.`,
    joke: `Aheng: A laugh out here? ${name}, you must be brave. Or lost.`,
    question: `Aheng: The bridge is older than my wedding, ${name}. When we cross, the paper figures will turn their faces.`,
    unknown: `Aheng: I heard you, ${name}. The road is narrowing. Stay close to the sedan.`
  };
  state.beat++;
  if (state.beat === 1) return result(state, responses[intent] || responses.plain);
  if (state.beat === 2) return result(state, `Aheng: We are on the bridge, ${name}. Keep your eyes on me. A paper face turns in the water.`);
  if (state.beat === 3) return result(state, `Aheng: The far bank is near, ${name}. Let the third call pass. My wedding contract lies open in the rain.`);
  if (state.trust >= 1 && state.violations.length === 0) return finish(state, ENDINGS.release);
  return result(state, `Aheng: The contract is waiting, ${name}. Will you walk with me, or let the ink decide?`);
}

export function finish(state, ending) { state.ended = true; state.ending = ending; return result(state, endingText(state), ending); }
export function endingLabel(ending) { return ({ release: 'you led me safely across the bridge', taken: 'you answered the third call', sealed: 'the contract wrote your birth date' })[ending] || 'the road went quiet'; }
export function callbackLine(prior, name = 'traveler') {
  const choice = prior?.choice || {};
  if (choice.rule === 'broke') {
    const lines = {
      'look-back': `Last time, you looked back. The paper figure wore your shape after that, ${name}.`,
      'third-call': `Last time, you broke the rule and answered the third call. I still hear that voice beside the sedan, ${name}.`,
      birthdate: `Last time, you spoke your birth date. The wedding ink remembers it, ${name}.`
    };
    return `Aheng: ${lines[choice.ruleName] || `Last time, you broke one of the road’s rules. I remember that choice, ${name}.`} Will you walk with me again?`;
  }
  const detail = ({ comfort: 'you comforted me when the paper figure turned', question: 'you questioned me when the paper figure turned', joke: 'you joked when the paper figure turned', unknown: 'you stayed beside me when the paper figure turned' })[choice.detail] || 'you stayed beside me when the paper figure turned';
  return `Aheng: Last time, you kept the rules. ${detail}, ${name}. I remember. Will you help me cross again?`;
}
function rememberChoice(state, intent) {
  const broken = { 'look-back': ['look-back', 'looked back'], 'third-call': ['third-call', 'answered the third call'], birthdate: ['birthdate', 'spoke your birth date'] }[intent];
  if (broken) state.lastChoice = { rule: 'broke', ruleName: broken[0], detail: broken[1] };
  else if (state.beat === 1) state.lastChoice = { rule: 'kept', detail: ['comfort', 'question', 'joke'].includes(intent) ? intent : 'unknown' };
}
export function endingText(state) {
  if (state.ending === ENDINGS.release) return `Aheng: We crossed the bridge, ${state.name}. The paper is quiet now. Morning is coming. I will remember your kindness. Goodbye.`;
  if (state.ending === ENDINGS.taken) return `Aheng: You answered, ${state.name}. The sedan door opens. Someone inside wears my face. There is room beside her. Come in.`;
  return `Aheng: Your words signed the wedding contract, ${state.name}. The ink knows your hand. The red seal is warm. This road has claimed us both.`;
}
function result(state, text, ending = null) { state.lastResponse = text; return { text, ending, state }; }

export function readMemory(storage, number) { try { return JSON.parse(storage.getItem(`aheng:${number}`) || 'null'); } catch { return null; } }
export function writeMemory(storage, number, state) {
  const old = readMemory(storage, number);
  const memory = { name: state.name, ending: state.ending, choice: state.lastChoice || { rule: 'kept', detail: 'unknown' }, calls: (old?.calls || 0) + 1 };
  storage.setItem(`aheng:${number}`, JSON.stringify(memory)); return memory;
}
