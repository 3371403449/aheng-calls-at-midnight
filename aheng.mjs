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
  return [`[A suona horn wavers through the night. Wooden wheels creak over a mountain road.]
Aheng: Keep your voice low. The bridal sedan is listening. Tell me your name.`,
    'Aheng: Three rules. Do not look back. Do not answer the third call. Do not speak your birth date. Stay close, and we may reach the bridge.', memory].filter(Boolean);
}

export function classify(text) {
  const s = String(text ?? '').toLowerCase();
  if (/\b(kill myself|suicid|end my life|hurt myself|self harm|don't want to live)\b/.test(s)) return 'distress';
  if (/\b(birthday|birth date|born on|i was born|my date of birth)\b/.test(s) || /\b\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\b/.test(s)) return 'birthdate';
  if (/\b(i (?:say|accept|answer|promise)|yes)\b.{0,30}\b(call|third|voice|come with)\b|\b(answer(?:ed)? the third|come with you|i accept)\b/.test(s)) return 'third-call';
  if (/\b(look back|turn around|turn back|behind me|see what is behind)\b/.test(s)) return 'look-back';
  if (/\b(joke|funny|laugh|haha|lol)\b/.test(s)) return 'joke';
  if (/\b(why|who|what|prove|explain|question)\b/.test(s)) return 'question';
  if (/\b(sorry|safe|with you|help|comfort|trust|stay)\b/.test(s)) return 'comfort';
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
  if (intent === 'look-back') { state.violations.push('look-back'); state.fear += 2; state.trust--; return result(state, `Aheng: ${name}, eyes forward! Something behind us has learned your shape.`); }
  if (intent === 'comfort') state.trust++;
  if (intent === 'joke') state.trust++;
  const responses = {
    comfort: `Aheng: I hear you, ${name}. Keep pace with me; the bridge is near.`,
    joke: `Aheng: A laugh on this road? ${name}, you are brave, or very lost. The bridge is near.`,
    question: `Aheng: This bridge is older than my wedding, ${name}. When we cross, the paper people will turn their faces.`,
    unknown: `Aheng: I heard you, ${name}. The road narrows. Stay beside the sedan.`
  };
  state.beat++;
  if (state.beat === 1) return result(state, responses[intent] || responses.plain);
  if (state.beat === 2) return result(state, `Aheng: The bridge is under our feet, ${name}. Keep your eyes on me. A paper face is turning in the water.`);
  if (state.beat === 3) return result(state, `Aheng: The far bank is close, ${name}. Let the third call pass. My wedding paper is open in the rain.`);
  if (state.trust >= 1 && state.violations.length === 0) return finish(state, ENDINGS.release);
  return result(state, `Aheng: The contract waits, ${name}. Will you keep walking with me, or let the ink choose?`);
}

export function finish(state, ending) { state.ended = true; state.ending = ending; return result(state, endingText(state), ending); }
export function endingLabel(ending) { return ({ release: 'you led me safely across the bridge', taken: 'you answered the third call', sealed: 'the contract wrote your birth date' })[ending] || 'the road went quiet'; }
export function callbackLine(prior, name = 'traveler') {
  const choice = prior?.choice || {};
  if (choice.rule === 'broke') {
    const lines = {
      'look-back': `Last time, you broke the rule and looked back. I remember the shape the paper figure borrowed from you, ${name}.`,
      'third-call': `Last time, you broke the rule and answered the third call. I still hear that voice beside the sedan, ${name}.`,
      birthdate: `Last time, you broke the rule and spoke your birth date. The wedding ink still remembers it, ${name}.`
    };
    return `Aheng: ${lines[choice.ruleName] || `Last time, you broke one of the road’s rules. I remember that choice, ${name}.`} Will you walk with me again?`;
  }
  const detail = ({ comfort: 'you comforted me when the paper figure turned', question: 'you questioned me when the paper figure turned', joke: 'you joked when the paper figure turned', unknown: 'you stayed beside me when the paper figure turned' })[choice.detail] || 'you stayed beside me when the paper figure turned';
  return `Aheng: Last time, you kept the rules; ${detail}. I have not forgotten, ${name}. Will you help me cross again?`;
}
function rememberChoice(state, intent) {
  const broken = { 'look-back': ['look-back', 'looked back'], 'third-call': ['third-call', 'answered the third call'], birthdate: ['birthdate', 'spoke your birth date'] }[intent];
  if (broken) state.lastChoice = { rule: 'broke', ruleName: broken[0], detail: broken[1] };
  else if (state.beat === 1) state.lastChoice = { rule: 'kept', detail: ['comfort', 'question', 'joke'].includes(intent) ? intent : 'unknown' };
}
export function endingText(state) {
  if (state.ending === ENDINGS.release) return `Aheng: The bridge is behind us, ${state.name}. The paper has gone quiet. I can see the morning now. I will carry your kindness with me. Goodbye.`;
  if (state.ending === ENDINGS.taken) return `Aheng: You answered, ${state.name}. The sedan door opens by itself. Someone inside is wearing my face. There is room beside her. Come in.`;
  return `Aheng: Your words have signed the wedding paper, ${state.name}. The ink knows your hand. The red seal is warm. We are married to this road now.`;
}
function result(state, text, ending = null) { state.lastResponse = text; return { text, ending, state }; }

export function readMemory(storage, number) { try { return JSON.parse(storage.getItem(`aheng:${number}`) || 'null'); } catch { return null; } }
export function writeMemory(storage, number, state) {
  const old = readMemory(storage, number);
  const memory = { name: state.name, ending: state.ending, choice: state.lastChoice || { rule: 'kept', detail: 'unknown' }, calls: (old?.calls || 0) + 1 };
  storage.setItem(`aheng:${number}`, JSON.stringify(memory)); return memory;
}
