import assert from 'node:assert/strict';
import { createStory, opening, reply, classify, ENDINGS, readMemory, writeMemory } from './aheng.mjs';
import { llmReply, buildMessages } from './llm.mjs';
import { twilioSignature, validateTwilioSignature } from './twilio-sig.mjs';
import { CUES, cueRegistry, cuesForTransition } from './sfx.mjs';
import { existsSync } from 'node:fs';
import { splitSentences, createRelayHandler, DTMF_MAP } from './relay.mjs';
let passed=0;function test(name,fn){fn();passed++;console.log(`PASS ${name}`)}
test('SFX registry files and transition cues are complete',()=>{
  assert.equal(CUES.length,5); for(const cue of CUES) assert.ok(existsSync(new URL(`./assets/audio/${cue.file}`,import.meta.url)));
  const ids=(a,b)=>cuesForTransition(a,b).map(c=>c.id);
  assert.deepEqual(ids({beat:0},{beat:1}),[]); // opening cues fire once on setup, not again at beat 1
  assert.deepEqual(ids({beat:1},{beat:2}),['bridge-water','paper-rustle']);
  assert.deepEqual(ids({beat:2},{beat:3}),['suona-opening','paper-rustle']);
  for(const [ending,cue] of [['sealed','wedding-brush'],['taken','suona-opening'],['release','bridge-water']]) assert.deepEqual(ids({beat:2,ended:false},{beat:2,ended:true,ending}),[cue]);
  assert.ok(cueRegistry['bridge-water'].loop);
});
const asyncTest = async (name, fn) => { await fn(); passed++; console.log(`PASS ${name}`); };
test('opening establishes rules and asks for caller name',()=>{const s=createStory();const lines=opening(s);assert.match(lines[0],/suona/i);assert.match(lines[1],/three rules/i);assert.match(lines.join(' '),/name/i)});
test('safe comfort path reaches bridge release ending',()=>{const s=createStory({name:'Mina'});reply(s,'I am here with you, stay safe');reply(s,'I trust you');reply(s,'I will keep walking');const r=reply(s,'I am with you');assert.equal(r.ending,ENDINGS.release);assert.equal(s.ended,true)});
test('third call answer reaches taken ending',()=>{const s=createStory({name:'Mina'});assert.equal(reply(s,'I answer the third call and come with you').ending,ENDINGS.taken)});
test('birth date violation reaches sealed ending',()=>{const s=createStory({name:'Mina'});assert.equal(classify('My birthday is 04/12/1990'),'birthdate');reply(s,'My birthday is 04/12/1990');assert.deepEqual(s.violations,['birthdate']);assert.equal(reply(s,'I was born on the fourth day').ending,ENDINGS.sealed)});
test('looking back is detected and changes fear and trust',()=>{const s=createStory({name:'Mina',trust:1});reply(s,'I turn around and look back');assert.equal(s.fear,2);assert.equal(s.trust,-1);assert.ok(s.violations.includes('look-back'))});
test('interrupt is acknowledged and silence escalates to a clean hangup',()=>{const s=createStory({name:'Mina'});assert.match(reply(s,'wait',{interrupt:true}).text,/I’m listening/i);assert.equal(s.fear,0);assert.match(reply(s,'',{silence:true}).text,/still with me/i);assert.match(reply(s,'',{silence:true}).text,/one more breath/i);assert.match(reply(s,'',{silence:true}).text,/line has gone quiet/i);assert.equal(s.ended,true);assert.equal(s.ending,null)});
test('a caller response resets the silence sequence',()=>{const s=createStory({name:'Mina'});reply(s,'',{silence:true});reply(s,'I hear the wheels');assert.equal(s.silenceCount,0);assert.equal(s.ended,false)});
test('local call memory reads and increments across calls',()=>{const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};const s=createStory({name:'Mina'});reply(s,'I answer the third call');writeMemory(store,'555-0100',s);assert.deepEqual(readMemory(store,'555-0100'),{name:'Mina',ending:ENDINGS.taken,choice:{rule:'broke',ruleName:'third-call',detail:'answered the third call'},calls:1});const again=createStory({prior:readMemory(store,'555-0100')});writeMemory(store,'555-0100',again);assert.equal(readMemory(store,'555-0100').calls,2)});
test('callback memory names the caller’s specific kept or broken choice',()=>{
  const cases=[
    {input:'I am here with you, stay safe',choice:{rule:'kept',detail:'comfort'},match:/kept the rules\. you comforted me when the paper figure turned/i},
    {input:'Why are the paper people turning?',choice:{rule:'kept',detail:'question'},match:/kept the rules\. you questioned me when the paper figure turned/i},
    {input:'This is funny, haha',choice:{rule:'kept',detail:'joke'},match:/kept the rules\. you joked when the paper figure turned/i},
    {input:'I turn around and look back',choice:{rule:'broke',ruleName:'look-back',detail:'looked back'},match:/Last time, you looked back\. The paper figure wore your shape/i},
    {input:'I answer the third call',choice:{rule:'broke',ruleName:'third-call',detail:'answered the third call'},match:/broke the rule and answered the third call/i},
    {input:'My birthday is 04/12/1990',choice:{rule:'broke',ruleName:'birthdate',detail:'spoke your birth date'},match:/Last time, you spoke your birth date\. The wedding ink remembers it/i}
  ];
  for(const c of cases){const s=createStory({name:'Mina'});if(c.choice.rule==='kept')s.beat=1;reply(s,c.input);assert.deepEqual(s.lastChoice,c.choice);const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};s.ended=true;s.ending=ENDINGS.release;writeMemory(store,'caller',s);const line=opening(createStory({name:'Mina',prior:readMemory(store,'caller')})).at(-1);assert.match(line,c.match);}
});
console.log(`\n${passed} tests passed.`);

test('classifier covers colloquial intents and protects rule questions, negations, and unrelated numbers',()=>{
  const groups={
    comfort:['yeah I’m here','hang on, I’ve got you','you’re safe with me','I trust you, keep going'],
    joke:['lol that is odd','just kidding','that cracked me up'],
    question:['what was that?','why is the sedan empty','who is calling'],
    'look-back':['turning around now','I’m looking behind us','I’ll check behind me'],
    'third-call':['yeah, I’ll answer the third call','I’m picking up call number three','yes, I’ll come with you'],
    birthdate:['I was born in March','my birthday is March fourth nineteen ninety','I was born on 03/04/1990'],
    distress:['I might hurt myself','I do not want to live']
  };
  for(const [intent,inputs] of Object.entries(groups)) for(const input of inputs) assert.equal(classify(input),intent,`${input} => ${intent}`);
  for(const input of ['I won’t look back','I’m not answering the third call','don’t worry, I won’t tell you my birthday','what happens if I look back?','what if I answer the third call?','The train leaves at 4/12; it costs $12']) assert.ok(!['look-back','third-call','birthdate'].includes(classify(input)),input);
});
test('each ending has multiple distinct routes',()=>{
  const releaseA=createStory({name:'Mina'});reply(releaseA,'I’m here with you');reply(releaseA,'I trust you');reply(releaseA,'I will keep walking');assert.equal(reply(releaseA,'I’m with you').ending,ENDINGS.release);
  const releaseB=createStory({name:'Mina'});reply(releaseB,'I trust you');reply(releaseB,'I trust you');reply(releaseB,'I trust you');assert.equal(reply(releaseB,'I trust you').ending,ENDINGS.release);
  for(const [intent,a,b] of [['taken','I answer the third call','yes, I’ll come with you'],['sealed','my birthday is 04/12/1990','I was born in March']]) {const one=createStory({name:'Mina'}),two=createStory({name:'Mina'});assert.equal(reply(one,a).ending,intent==='taken'?ENDINGS.taken:ENDINGS.sealed);assert.equal(reply(two,b).ending,intent==='taken'?ENDINGS.taken:ENDINGS.sealed)}
});
test('authored dialogue is present, voice bounded, and all remembered choices have callbacks',()=>{
  const lines=[...opening(createStory({name:'Mina'})),reply(createStory({name:'Mina'}),'wait',{interrupt:true}).text];
  for(const input of ['I’m here with you','Why is the paper turning?','This is funny','I turn around','I answer the third call','My birthday is 04/12/1990']) {const s=createStory({name:'Mina'});if(input.startsWith('I’m')||input.startsWith('Why')||input.startsWith('This'))s.beat=1;reply(s,input);const memory={ending:ENDINGS.release,choice:s.lastChoice};lines.push(opening(createStory({name:'Mina',prior:memory})).at(-1));}
  for(const line of lines){assert.ok(line.trim());assert.ok(line.split(/\s+/).length<=60,line)}
  assert.equal(lines.filter(x=>x.includes('Last time')).length,6);
});
console.log(`\n${passed} tests passed.`);

test('Twilio signatures validate and reject changed URL, params, token, and missing header',()=>{
  const url='https://voice.example/voice'; const params={CallSid:'CA123',From:'+15550100',Digits:'1'}; const token='fake-auth-token';
  const signature=twilioSignature(url,params,token);
  assert.equal(validateTwilioSignature({url,params,signature,authToken:token}).valid,true);
  assert.equal(validateTwilioSignature({url,params:{...params,Digits:'2'},signature,authToken:token}).valid,false);
  assert.equal(validateTwilioSignature({url:`${url}?x=1`,params,signature,authToken:token}).valid,false);
  assert.equal(validateTwilioSignature({url,params,signature,authToken:'other-token'}).valid,false);
  assert.equal(validateTwilioSignature({url,params,authToken:token}).valid,false);
});
test('sentence splitter keeps abbreviations and quoted sentences together',()=>{
  assert.deepEqual(splitSentences('Dr. Aheng waits. “Do not look back.” The road narrows...'),['Dr. Aheng waits.','“Do not look back.”','The road narrows...']);
  assert.deepEqual(splitSentences('One breath? Two breaths!'),['One breath?','Two breaths!']);
});
await asyncTest('relay protocol ignores partial prompts and streams final text',async()=>{
  const sent=[]; const h=createRelayHandler({state:createStory({name:'Mina'}),send:x=>sent.push(x),llmStream:null});
  await h.handle({type:'setup',callSid:'CA1',from:'+15550100'}); await h.handle({type:'prompt',voicePrompt:'partial',last:false}); assert.equal(sent.length,0);
  await h.handle({type:'prompt',voicePrompt:'I trust you',last:true}); assert.equal(sent.at(-1).last,true); assert.equal(sent[0].type,'text');
});
await asyncTest('relay SFX callbacks run on setup and transitions; websocket messages are gated',async()=>{
  const sent=[],sfx=[];const h=createRelayHandler({state:createStory({name:'Mina'}),send:x=>sent.push(x),onSfx:x=>sfx.push(x),sfxBaseUrl:'https://voice.test',llmStream:null});
  await h.handle({type:'setup'});assert.deepEqual(sfx.map(x=>x.cue),['suona-opening','sedan-wheels']);assert.equal(sent.length,0);
  await h.handle({type:'prompt',voicePrompt:'I trust you',last:true});assert.deepEqual(sfx.slice(2).map(x=>x.cue),[]);assert.ok(sent.every(x=>x.type!=='sfx'));
  await h.handle({type:'prompt',voicePrompt:'I trust you',last:true});assert.deepEqual(sfx.slice(2).map(x=>x.cue),['bridge-water','paper-rustle']);assert.equal(sfx.at(-1).url,'https://voice.test/audio/paper-rustle.wav');
  const gated=[];const g=createRelayHandler({state:createStory({name:'Mina'}),send:x=>gated.push(x),onSfx:()=>{},env:{SFX_RELAY_MESSAGES:'1'},llmStream:null});await g.handle({type:'setup'});assert.equal(gated.filter(x=>x.type==='sfx').length,2);
});
await asyncTest('relay interrupt aborts current work and next prompt is interruption aware',async()=>{
  const sent=[]; let aborted=false;
  const stream=async(_s,_i,{signal})=>await new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>{aborted=true;reject(new Error('aborted'))}); setTimeout(()=>resolve({text:'late'}),50)});
  const h=createRelayHandler({state:createStory({name:'Mina'}),send:x=>sent.push(x),llmStream:stream});
  const pending=h.handle({type:'prompt',voicePrompt:'something unusual',last:true}); await new Promise(r=>setTimeout(r,2)); await h.handle({type:'interrupt',utteranceUntilInterrupt:'stop'}); await pending; assert.equal(aborted,true);
  await h.handle({type:'prompt',voicePrompt:'I am back',last:true}); assert.ok(sent.some(x=>/I’m listening/i.test(x.token || '')));
});
await asyncTest('relay DTMF map, error handling, and ending end message',async()=>{
  const sent=[]; const h=createRelayHandler({state:createStory({name:'Mina'}),send:x=>sent.push(x),llmStream:null});
  await h.handle({type:'dtmf',digit:'1'}); assert.ok(sent.some(x=>x.type==='text'));
  await h.handle({type:'dtmf',digit:'9'}); assert.match(sent.at(-1).token,/press one/i);
  await h.handle({type:'error',description:'temporary provider error'});
  const ending=createStory({name:'Mina'}); ending.ended=true; ending.ending=ENDINGS.release; const e=createRelayHandler({state:ending,send:x=>sent.push(x),llmStream:null}); await e.handle({type:'prompt',voicePrompt:'hello',last:true}); assert.ok(sent.some(x=>x.type==='end' && /release/.test(x.handoffData)));
  assert.equal(DTMF_MAP['0'],'');
});
console.log(`\n${passed} tests passed.`);

await asyncTest('LLM fallback uses OpenAI-compatible fetch and sanitizes markdown', async()=>{
  const s=createStory({name:'Mina'});let request;
  const out=await llmReply(s,'The moon is red tonight.',{env:{LLM_API_KEY:'test'},fetchImpl:async(url,options)=>{request={url,options};return {ok:true,json:async()=>({choices:[{message:{content:'**Aheng:** The moon remembers.'}}]})}}});
  assert.match(request.url,/chat\/completions$/);assert.equal(out.text,'Aheng: The moon remembers.');assert.equal(out.ending,null);
});
await asyncTest('LLM prompt carries character, safety rules, examples, and state',async()=>{
  const s=createStory({name:'Mina'});s.beat=2;s.trust=1;s.fear=3;s.violations=['look-back'];
  const messages=buildMessages(s,'What is that sound?');const prompt=messages[0].content;
  assert.match(prompt,/25-year-old bride/);assert.match(prompt,/do not look back/i);assert.match(prompt,/beat 2/);assert.match(prompt,/Mina/);assert.equal(messages.filter(m=>m.role==='assistant').length,3);
});
await asyncTest('missing LLM key gracefully uses state machine',async()=>{
  const s=createStory({name:'Mina'});const out=await llmReply(s,'Tell me about the fog',{env:{}});assert.match(out.text,/road is narrowing/);assert.equal(s.beat,1);
});
await asyncTest('LLM timeout and HTTP failure gracefully fall back',async()=>{
  const a=createStory({name:'Mina'});const timeout=await llmReply(a,'Tell me about the fog',{env:{LLM_API_KEY:'x'},timeoutMs:5,fetchImpl:(_u,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort'))))});assert.match(timeout.text,/road is narrowing/);
  const b=createStory({name:'Mina'});const failed=await llmReply(b,'Tell me about the fog',{env:{LLM_API_KEY:'x'},fetchImpl:async()=>({ok:false})});assert.match(failed.text,/road is narrowing/);
});
console.log(`\n${passed} tests passed.`);
