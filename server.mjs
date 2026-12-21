import http from 'node:http';
import { createHash } from 'node:crypto';
import { createStory, opening } from './aheng.mjs';
import { createRelayHandler, safeMask } from './relay.mjs';
import { validateTwilioSignature, publicUrl } from './twilio-sig.mjs';

export const port = Number(process.env.PORT || 3000);
export const sessions = new Map();
const memories = new Map();
const maxSessions = Math.max(1, Number(process.env.MAX_CONCURRENT_SESSIONS || 100));
const idleMs = Math.max(10_000, Number(process.env.RELAY_IDLE_TIMEOUT_MS || 120_000));
let activeRelays = 0;
const xml = s => String(s).replace(/[<>&'\"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const log = (event, fields = {}) => console.log(JSON.stringify({ event, time: new Date().toISOString(), ...fields }));

function twilioAuth(req, params, websocket = false) {
  return validateTwilioSignature({ url: publicUrl(req, { websocket }), params, signature: req.headers['x-twilio-signature'] });
}
function twimlFor(req, state) {
  const configured = process.env.PUBLIC_BASE_URL;
  const relayUrl = `${(configured || `https://${req.headers.host || `localhost:${port}`}`).replace(/^http/i, 'wss').replace(/\/$/, '')}/relay`;
  const voice = process.env.TWILIO_VOICE || 'Google.en-US-Chirp3-HD-Achernar';
  const provider = process.env.TWILIO_TTS_PROVIDER || 'Google';
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay url="${xml(relayUrl)}" welcomeGreeting="${xml(opening(state)[0])}" dtmfDetection="true" interruptible="speech" language="en-US" ttsProvider="${xml(provider)}" voice="${xml(voice)}" profanityFilter="false" /></Connect></Response>`;
}
function createApp() {
  return http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
    if (req.method === 'POST' && req.url?.split('?')[0] === '/voice') {
      let body = ''; req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
      req.on('end', () => {
        const params = Object.fromEntries(new URLSearchParams(body)); const auth = twilioAuth(req, params);
        if (!auth.valid) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('Forbidden'); }
        const sid = params.CallSid || `local-${Date.now()}`; const prior = params.From ? memories.get(params.From) : null; const state = createStory({ name: prior?.name, prior }); sessions.set(sid, state);
        log('voice_webhook', { callSid: sid, from: safeMask(params.From) }); res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' }); res.end(twimlFor(req, state));
      }); return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found');
  });
}
function frame(opcode, payload = Buffer.alloc(0)) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload); if (data.length > 1_048_576) throw new Error('frame too large');
  let header;
  if (data.length < 126) header = Buffer.from([0x80 | opcode, data.length]);
  else if (data.length < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(data.length, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
  return Buffer.concat([header, data]);
}
class SocketWriter {
  constructor(socket) { this.socket = socket; this.queue = []; this.writing = false; }
  send(opcode, data) { if (this.socket.destroyed) return; this.queue.push(frame(opcode, data)); this.flush(); }
  flush() { if (this.writing || this.socket.destroyed) return; this.writing = true; while (this.queue.length) { if (!this.socket.write(this.queue[0])) { this.socket.once('drain', () => { this.writing = false; this.flush(); }); return; } this.queue.shift(); } this.writing = false; }
}
function attachRelay(req, socket) {
  const auth = twilioAuth(req, {}, true); if (!auth.valid) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  if (activeRelays >= maxSessions) { socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  const key = req.headers['sec-websocket-key']; if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64'); socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const writer = new SocketWriter(socket); let buffer = Buffer.alloc(0); let fragments = []; let fragmentOpcode = 0; let timer;
  activeRelays++;
  const resetIdle = () => { clearTimeout(timer); timer = setTimeout(() => { writer.send(0x8, Buffer.from([0x03, 0xf1])); socket.end(); }, idleMs); };
  const send = obj => writer.send(0x1, Buffer.from(JSON.stringify(obj)));
  const handler = createRelayHandler({ send, state: createStory(), log: fields => log(fields.event || 'relay', fields), onEnding: ending => log('relay_end', { callSid: handler.session.callSid, ending }) });
  const dispatch = async data => { try { const message = JSON.parse(data.toString('utf8')); if (message.type === 'setup') { const prior = message.from ? memories.get(message.from) : null; handler.session.state = createStory({ name: prior?.name, prior }); sessions.set(message.callSid || handler.session.callSid, handler.session.state); } await handler.handle(message); } catch (error) { log('relay_message_error', { callSid: handler.session.callSid, error: error.message }); send({ type: 'text', token: 'Aheng: The line crackles. Tell me what you heard.', last: true }); } };
  resetIdle();
  socket.on('data', chunk => {
    resetIdle(); buffer = Buffer.concat([buffer, chunk]);
    try { while (buffer.length >= 2) {
      const first = buffer[0], second = buffer[1]; const fin = !!(first & 0x80); const opcode = first & 0x0f; const masked = !!(second & 0x80); let len = second & 0x7f; let offset = 2;
      if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (buffer.length < 10) return; const big = buffer.readBigUInt64BE(2); if (big > 1_048_576n) throw new Error('frame too large'); len = Number(big); offset = 10; }
      if (!masked) throw new Error('client frame must be masked'); if (buffer.length < offset + 4 + len) return;
      const mask = buffer.subarray(offset, offset + 4); offset += 4; const data = Buffer.from(buffer.subarray(offset, offset + len)); for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4]; buffer = buffer.subarray(offset + len);
      if (opcode === 0x8) { writer.send(0x8, data.subarray(0, 125)); socket.end(); return; } if (opcode === 0x9) { writer.send(0xA, data); continue; } if (opcode === 0xA) continue;
      if (opcode === 0x0) { if (!fragmentOpcode) throw new Error('unexpected continuation'); fragments.push(data); if (!fin) continue; const complete = Buffer.concat(fragments); fragments = []; const op = fragmentOpcode; fragmentOpcode = 0; if (op === 0x1) void dispatch(complete); continue; }
      if (opcode !== 0x1) throw new Error('unsupported opcode'); if (!fin) { fragmentOpcode = opcode; fragments = [data]; continue; } void dispatch(data);
    } } catch (error) { log('relay_protocol_error', { callSid: handler.session.callSid, error: error.message }); socket.destroy(); }
  });
  socket.on('close', () => { clearTimeout(timer); activeRelays = Math.max(0, activeRelays - 1); if (handler.session.from) memories.set(handler.session.from, { name: handler.session.state.name, ending: handler.session.state.ending, choice: handler.session.state.lastChoice || { rule: 'kept', detail: 'unknown' }, calls: (memories.get(handler.session.from)?.calls || 0) + 1 }); });
}
export const server = createApp();
server.on('upgrade', (req, socket) => { if (req.url?.split('?')[0] !== '/relay') return socket.destroy(); attachRelay(req, socket); });
if (import.meta.url === `file://${process.argv[1]}`) { if (process.env.TWILIO_AUTH_TOKEN) log('signature_validation_enabled'); else log('WARNING_signature_validation_disabled', { reason: 'TWILIO_AUTH_TOKEN is unset; local development only' }); server.listen(port, () => log('server_listening', { port })); }
