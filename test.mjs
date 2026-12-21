import assert from 'node:assert/strict';
import { createStory, opening, reply, classify, ENDINGS, readMemory, writeMemory } from './aheng.mjs';
import { llmReply, buildMessages } from './llm.mjs';
import { twilioSignature, validateTwilioSignature } from './twilio-sig.mjs';
import { splitSentences, createRelayHandler, DTMF_MAP } from './relay.mjs';
let passed=0;function test(name,fn){fn();passed++;console.log(`PASS ${name}`)}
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
    {input:'I am here with you, stay safe',choice:{rule:'kept',detail:'comfort'},match:/kept the rules; you comforted me when the paper figure turned/i},
    {input:'Why are the paper people turning?',choice:{rule:'kept',detail:'question'},match:/kept the rules; you questioned me when the paper figure turned/i},
    {input:'This is funny, haha',choice:{rule:'kept',detail:'joke'},match:/kept the rules; you joked when the paper figure turned/i},
    {input:'I turn around and look back',choice:{rule:'broke',ruleName:'look-back',detail:'looked back'},match:/broke the rule and looked back/i},
    {input:'I answer the third call',choice:{rule:'broke',ruleName:'third-call',detail:'answered the third call'},match:/broke the rule and answered the third call/i},
    {input:'My birthday is 04/12/1990',choice:{rule:'broke',ruleName:'birthdate',detail:'spoke your birth date'},match:/broke the rule and spoke your birth date/i}
  ];
  for(const c of cases){const s=createStory({name:'Mina'});if(c.choice.rule==='kept')s.beat=1;reply(s,c.input);assert.deepEqual(s.lastChoice,c.choice);const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};s.ended=true;s.ending=ENDINGS.release;writeMemory(store,'caller',s);const line=opening(createStory({name:'Mina',prior:readMemory(store,'caller')})).at(-1);assert.match(line,c.match);}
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
  const s=createStory({name:'Mina'});const out=await llmReply(s,'Tell me about the fog',{env:{}});assert.match(out.text,/road narrows/);assert.equal(s.beat,1);
});
await asyncTest('LLM timeout and HTTP failure gracefully fall back',async()=>{
  const a=createStory({name:'Mina'});const timeout=await llmReply(a,'Tell me about the fog',{env:{LLM_API_KEY:'x'},timeoutMs:5,fetchImpl:(_u,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort'))))});assert.match(timeout.text,/road narrows/);
  const b=createStory({name:'Mina'});const failed=await llmReply(b,'Tell me about the fog',{env:{LLM_API_KEY:'x'},fetchImpl:async()=>({ok:false})});assert.match(failed.text,/road narrows/);
});
console.log(`\n${passed} tests passed.`);
