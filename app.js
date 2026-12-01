'use strict';

// A small, dependency-free, manually signaled WebRTC text protocol.
const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'status', 'status-text', 'reset', 'start-view', 'start-host', 'start-join', 'use-stun',
  'setup-view', 'setup-description', 'output-area', 'local-label', 'local-code', 'local-hint', 'copy-code',
  'input-area', 'remote-label', 'remote-code', 'remote-hint', 'paste-code', 'apply-code',
  'connected-view', 'setup-feedback', 'setup-error', 'unsupported', 'messages', 'empty-chat',
  'clear-chat', 'send-form', 'message', 'message-count', 'send', 'chat-feedback', 'chat-error'
].map((id) => [id, $(id)]));

const MAX_TEXT = 1024 * 1024;
const MAX_CODE = 128 * 1024;
const MAX_HISTORY = 50;
const MAX_HISTORY_BYTES = 4 * MAX_TEXT;
const CHUNK = 12 * 1024;
const BUFFER_HIGH = 256 * 1024;
const BUFFER_LOW = 64 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const CODE_PREFIX = 'tl1.';
let session = null;
let history = [];
let historyBytes = 0;
let draftBytes = 0;

function show(element, value = true) { element.hidden = !value; }
function note(area, message = '', error = false) {
  const good = ui[`${area}-feedback`];
  const bad = ui[`${area}-error`];
  good.textContent = error ? '' : message;
  bad.textContent = error ? message : '';
  show(good, !error && Boolean(message));
  show(bad, error && Boolean(message));
}
function status(label, state = 'idle') {
  ui.status.dataset.state = state;
  ui['status-text'].textContent = label;
}
function isCurrent(s) { return session === s && !s.abort.signal.aborted; }
function ready(s = session) {
  return Boolean(s && isCurrent(s) && !s.ended && s.pc.connectionState === 'connected' && s.channel?.readyState === 'open');
}
function updateComposer() {
  const connected = ready();
  ui.message.disabled = !connected || Boolean(session?.sending);
  ui.message.placeholder = connected ? 'Type or paste your text' : 'Connect first to send text';
  ui.send.disabled = !connected || Boolean(session?.sending) || draftBytes === 0 || draftBytes > MAX_TEXT;
  ui.send.textContent = session?.sending ? 'Sending...' : 'Send text';
  ui['message-count'].textContent = `${formatBytes(draftBytes)} / 1 MiB${draftBytes > MAX_TEXT ? ' (Over limit)' : ''}`;
  ui['message-count'].classList.toggle('over', draftBytes > MAX_TEXT);
}
function formatBytes(n) {
  return n < 1024 ? `${n} B` : n < MAX_TEXT ? `${(n / 1024).toFixed(1)} KiB` : `${(n / MAX_TEXT).toFixed(2)} MiB`;
}
function recalculateDraft() { draftBytes = encoder.encode(ui.message.value).byteLength; updateComposer(); }

function base64url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x4000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function encodeCode(description) {
  if (!description?.sdp) throw new Error('The browser did not generate a connection description.');
  return CODE_PREFIX + base64url(encoder.encode(JSON.stringify({ type: description.type, sdp: description.sdp })));
}
function decodeCode(raw, expected) {
  const trimmed = raw.trim();
  if (trimmed.length > MAX_CODE * 2) throw new Error('The connection code is too long.');
  const clean = trimmed.replace(/\s/g, '');
  if (clean.length > MAX_CODE || !clean.startsWith(CODE_PREFIX)) throw new Error('This is not a valid TextLink connection code. Copy the full code.');
  const payload = clean.slice(CODE_PREFIX.length);
  if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) throw new Error('The connection code is incomplete or damaged.');
  let parsed;
  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
    parsed = JSON.parse(decoder.decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))));
  } catch { throw new Error('The connection code is incomplete or damaged.'); }
  if (!parsed || !['offer', 'answer'].includes(parsed.type) || typeof parsed.sdp !== 'string' || !parsed.sdp.startsWith('v=0')) throw new Error('This connection code is invalid.');
  if (parsed.type !== expected) throw new Error(`This is an ${parsed.type} code. An ${expected} code is needed here.`);
  return { type: parsed.type, sdp: parsed.sdp };
}

async function copyText(text, fallbackElement) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  } catch { /* fallback for browsers that deny clipboard access */ }
  if (fallbackElement) {
    fallbackElement.focus(); fallbackElement.select();
    if (document.execCommand?.('copy')) return;
    throw new Error('Clipboard access is unavailable. The code is selected. Copy it manually.');
  }
  const field = document.createElement('textarea');
  field.value = text; field.setAttribute('readonly', ''); field.style.position = 'fixed'; field.style.opacity = '0';
  document.body.append(field); field.select();
  let copied = false;
  try { copied = Boolean(document.execCommand?.('copy')); } finally { field.remove(); }
  if (!copied) throw new Error('Clipboard access is unavailable. Select the message and copy it manually.');
}

function clearHistory() {
  for (const item of history) item.card.remove();
  history = []; historyBytes = 0;
  show(ui['empty-chat']); ui['clear-chat'].disabled = true;
}
function addMessage(text, bytes, sent, id = '') {
  const card = document.createElement('article');
  card.className = `message-card${sent ? ' sent' : ''}`;
  const meta = document.createElement('div'); meta.className = 'message-meta';
  const who = document.createElement('span'); who.textContent = sent ? 'You' : 'Other device';
  const button = document.createElement('button'); button.type = 'button'; button.className = 'button ghost small'; button.textContent = 'Copy';
  button.setAttribute('aria-label', `Copy ${sent ? 'sent' : 'received'} message`);
  button.addEventListener('click', async () => {
    try { await copyText(text); button.textContent = 'Copied'; }
    catch (error) { note('chat', error.message, true); }
  });
  meta.append(who, button);
  const body = document.createElement('p'); body.className = 'message-body'; body.textContent = text;
  card.append(meta, body);
  let delivery = null;
  if (sent) { delivery = document.createElement('div'); delivery.className = 'delivery'; delivery.textContent = 'Sending...'; card.append(delivery); }
  show(ui['empty-chat'], false);
  ui.messages.append(card);
  const item = { card, bytes, id, delivery };
  history.push(item); historyBytes += bytes;
  while (history.length > MAX_HISTORY || historyBytes > MAX_HISTORY_BYTES) {
    const removed = history.shift(); historyBytes -= removed.bytes; removed.card.remove();
  }
  ui['clear-chat'].disabled = false;
  ui.messages.scrollTop = ui.messages.scrollHeight;
  return item;
}

function waitForIce(s) {
  const pc = s.pc;
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timeout;
    function finish(error) {
      clearTimeout(timeout); pc.removeEventListener('icegatheringstatechange', check);
      s.abort.signal.removeEventListener('abort', cancelled);
      if (error) reject(error); else resolve();
    }
    function check() { if (pc.iceGatheringState === 'complete') finish(); }
    function cancelled() { finish(new Error('Connection cancelled.')); }
    pc.addEventListener('icegatheringstatechange', check);
    s.abort.signal.addEventListener('abort', cancelled, { once: true });
    timeout = setTimeout(() => finish(new Error('Finding network addresses timed out. Reset and try again. Using the same Wi-Fi may be faster.')), 25000);
    if (s.abort.signal.aborted) cancelled(); else check();
  });
}

function endSession(s, label, explanation) {
  if (!isCurrent(s) || s.ended) return;
  s.ended = true; clearTimeout(s.connectTimer);
  s.incoming = null;
  if (s.channel && s.channel.readyState !== 'closed') s.channel.close();
  s.pc.close();
  for (const item of history) if (item.delivery && item.delivery.textContent !== 'Delivered') item.delivery.textContent = 'Delivery unconfirmed';
  status(label, 'error');
  show(ui['connected-view'], false); show(ui['setup-view'], false);
  note('setup', explanation, true);
  updateComposer();
}
function beginConnecting(s) {
  if (!isCurrent(s) || s.ended || ready(s)) return;
  status('Connecting...', 'working');
  clearTimeout(s.connectTimer);
  s.connectTimer = setTimeout(() => {
    if (isCurrent(s) && !ready(s)) endSession(s, 'Connection failed', 'The devices could not connect. Check the exchanged codes, try the same Wi-Fi, or enable optional STUN on both devices and start again.');
  }, 45000);
}
function refreshConnection(s) {
  if (!isCurrent(s) || s.ended) return;
  const state = s.pc.connectionState;
  if (state === 'failed' || state === 'closed') {
    endSession(s, 'Connection failed', 'The direct connection failed or closed. Reset to create a new session.'); return;
  }
  if (ready(s)) {
    clearTimeout(s.connectTimer); s.wasConnected = true;
    status('Connected', 'connected'); show(ui['setup-view'], false); show(ui['connected-view']); note('setup');
  } else if (s.wasConnected) {
    status('Connection interrupted', 'working'); show(ui['connected-view'], false);
    note('setup', 'Connection interrupted. Waiting to reconnect. Reset if it does not recover.', true);
    clearTimeout(s.connectTimer);
    s.connectTimer = setTimeout(() => {
      if (isCurrent(s) && !ready(s)) endSession(s, 'Disconnected', 'The connection could not recover. Reset to start a new session.');
    }, 30000);
  } else if (state === 'connecting' && s.role === 'host') {
    status('Connecting...', 'working');
  }
  updateComposer();
}

function sendControl(channel, object) { channel.send(JSON.stringify({ v: 1, ...object })); }
function handleWireMessage(s, data) {
  if (!isCurrent(s) || s.ended) return;
  try {
    if (typeof data === 'string') {
      if (data.length > 512) throw new Error('Invalid control frame.');
      const frame = JSON.parse(data);
      if (!frame || frame.v !== 1 || typeof frame.id !== 'string' || !/^[a-z0-9-]{1,50}$/.test(frame.id)) throw new Error('Invalid control frame.');
      if (frame.type === 'ack') {
        const sent = history.find((item) => item.id === frame.id && item.delivery);
        if (sent) sent.delivery.textContent = 'Delivered';
        return;
      }
      if (frame.type !== 'text' || s.incoming || !Number.isInteger(frame.bytes) || frame.bytes < 1 || frame.bytes > MAX_TEXT) throw new Error('Invalid message size or sequence.');
      s.incoming = { id: frame.id, bytes: new Uint8Array(frame.bytes), used: 0 };
      return;
    }
    if (!(data instanceof ArrayBuffer) || !s.incoming) throw new Error('Unexpected message data.');
    const incoming = s.incoming;
    const chunk = new Uint8Array(data);
    if (chunk.length === 0 || chunk.length > CHUNK || incoming.used + chunk.length > incoming.bytes.length) throw new Error('Invalid message chunk.');
    incoming.bytes.set(chunk, incoming.used); incoming.used += chunk.length;
    if (incoming.used === incoming.bytes.length) {
      s.incoming = null;
      const text = decoder.decode(incoming.bytes);
      addMessage(text, incoming.bytes.length, false);
      sendControl(s.channel, { type: 'ack', id: incoming.id });
    }
  } catch {
    endSession(s, 'Protocol error', 'The other device sent invalid or incompatible message data. Reset and use the same version of TextLink on both devices.');
  }
}
function setupChannel(s, channel) {
  if (!isCurrent(s) || s.ended || s.channel) { channel.close(); return; }
  if (channel.label !== 'textlink-v1' || !channel.ordered || channel.maxRetransmits !== null || channel.maxPacketLifeTime !== null) { channel.close(); return; }
  s.channel = channel; channel.binaryType = 'arraybuffer'; channel.bufferedAmountLowThreshold = BUFFER_LOW;
  channel.addEventListener('open', () => refreshConnection(s));
  channel.addEventListener('close', () => endSession(s, 'Disconnected', 'The other device closed the session, or the network connection was lost. Reset to connect again.'));
  channel.addEventListener('error', () => endSession(s, 'Connection error', 'The message channel encountered an error. Reset to connect again.'));
  channel.addEventListener('message', (event) => handleWireMessage(s, event.data));
  refreshConnection(s);
}

function createSession(role) {
  const pc = new RTCPeerConnection({ iceServers: ui['use-stun'].checked ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });
  const s = { pc, role, channel: null, abort: new AbortController(), ended: false, wasConnected: false, sending: false, incoming: null, connectTimer: null, serial: 0 };
  session = s;
  pc.addEventListener('connectionstatechange', () => refreshConnection(s));
  if (role === 'join') pc.addEventListener('datachannel', (event) => setupChannel(s, event.channel));
  else setupChannel(s, pc.createDataChannel('textlink-v1', { ordered: true }));
  return s;
}
function prepareInput(label, hint, action) {
  ui['remote-label'].textContent = label; ui['remote-hint'].textContent = hint;
  ui['remote-code'].value = ''; ui['remote-code'].disabled = false;
  ui['paste-code'].disabled = false; ui['apply-code'].disabled = false; ui['apply-code'].textContent = action;
  show(ui['input-area']);
}
function displayCode(s, label, hint) {
  ui['local-code'].value = encodeCode(s.pc.localDescription);
  ui['local-label'].textContent = label; ui['local-hint'].textContent = hint;
  show(ui['output-area']);
  if (!/^a=candidate:/m.test(s.pc.localDescription.sdp)) {
    note('setup', 'No local network addresses were found. This network or browser may block direct WebRTC. Try another network or enable optional STUN and reset.', true);
  }
}
function lockInput(locked) {
  ui['remote-code'].disabled = locked; ui['paste-code'].disabled = locked; ui['apply-code'].disabled = locked;
}

async function start(role) {
  if (session) return;
  let s;
  try { s = createSession(role); }
  catch { if (session) reset(); note('setup', 'Could not create a WebRTC connection in this browser.', true); return; }
  show(ui['start-view'], false); show(ui.reset); show(ui['setup-view']); note('setup');
  if (role === 'join') {
    status('Waiting for offer', 'working');
    ui['setup-description'].textContent = '1. Paste the offer from the other device. 2. Send your answer back to that device.';
    prepareInput('Offer from the other device', 'Ask the other device to create a session and send its offer code.', 'Generate answer');
    return;
  }
  status('Creating offer...', 'working');
  ui['setup-description'].textContent = '1. Send your offer to the other device. 2. Paste the answer it sends back.';
  try {
    await s.pc.setLocalDescription(await s.pc.createOffer());
    await waitForIce(s);
    if (!isCurrent(s) || s.ended) return;
    displayCode(s, 'Your offer', 'Copy this offer and share it with the other device.');
    prepareInput('Answer from the other device', 'The other device must generate an answer using your offer.', 'Connect');
    status('Waiting for answer', 'working');
  } catch (error) {
    if (isCurrent(s)) endSession(s, 'Setup failed', error.message || 'Could not generate an offer. Reset and try again.');
  }
}
async function applyRemote() {
  const s = session;
  if (!s || !isCurrent(s) || s.ended || ui['apply-code'].disabled) return;
  let description;
  try { description = decodeCode(ui['remote-code'].value, s.role === 'host' ? 'answer' : 'offer'); }
  catch (error) { note('setup', error.message, true); return; }
  note('setup'); lockInput(true);
  status(s.role === 'host' ? 'Connecting...' : 'Creating answer...', 'working');
  try {
    await s.pc.setRemoteDescription(description);
  } catch {
    if (isCurrent(s) && !s.ended) {
      lockInput(false); status(s.role === 'host' ? 'Waiting for answer' : 'Waiting for offer', 'working');
      note('setup', 'The browser rejected the code. Make sure it belongs to this session and copy it again.', true);
    }
    return;
  }
  if (!isCurrent(s) || s.ended) return;
  if (s.role === 'host') {
    show(ui['input-area'], false); show(ui['output-area'], false);
    if (!ready(s)) { ui['setup-description'].textContent = 'Answer accepted. Establishing the direct connection...'; beginConnecting(s); }
    return;
  }
  try {
    await s.pc.setLocalDescription(await s.pc.createAnswer());
    await waitForIce(s);
    if (!isCurrent(s) || s.ended) return;
    displayCode(s, 'Your answer', 'Copy this answer and send it back to the device that created the session.');
    show(ui['input-area'], false);
    if (!ready(s)) {
      ui['setup-description'].textContent = 'Send the answer back to the first device. It must paste the answer and select Connect.';
      status('Waiting for other device', 'working');
      // Do not time out while the user is still exchanging the answer manually.
    }
  } catch (error) {
    if (isCurrent(s)) endSession(s, 'Setup failed', error.message || 'Could not generate an answer. Reset and try again.');
  }
}

function waitForBuffer(s) {
  const channel = s.channel;
  if (channel.bufferedAmount <= BUFFER_HIGH) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timeout;
    function done(error) {
      clearTimeout(timeout);
      channel.removeEventListener('bufferedamountlow', low);
      channel.removeEventListener('close', closed);
      s.abort.signal.removeEventListener('abort', closed);
      if (error) reject(error); else resolve();
    }
    function low() { if (channel.bufferedAmount <= BUFFER_LOW) done(); }
    function closed() { done(new Error('The connection was closed.')); }
    channel.addEventListener('bufferedamountlow', low);
    channel.addEventListener('close', closed, { once: true });
    s.abort.signal.addEventListener('abort', closed, { once: true });
    timeout = setTimeout(() => done(new Error('The connection stopped accepting data.')), 30000);
    if (channel.readyState !== 'open' || !isCurrent(s)) closed(); else low();
  });
}
async function sendMessage(event) {
  event.preventDefault();
  const s = session;
  if (!ready(s) || s.sending) return;
  const text = ui.message.value;
  const bytes = encoder.encode(text);
  if (!bytes.length || bytes.length > MAX_TEXT) { note('chat', 'Enter a message up to 1 MiB.', true); return; }
  const id = `${s.role}-${++s.serial}`;
  s.sending = true; note('chat'); updateComposer();
  const item = addMessage(text, bytes.length, true, id);
  let started = false;
  try {
    sendControl(s.channel, { type: 'text', id, bytes: bytes.length }); started = true;
    const negotiated = s.pc.sctp?.maxMessageSize;
    const chunkSize = negotiated > 0 ? Math.min(CHUNK, negotiated) : CHUNK;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      await waitForBuffer(s);
      if (!ready(s)) throw new Error('The connection was interrupted.');
      s.channel.send(bytes.subarray(offset, offset + chunkSize));
    }
    if (!isCurrent(s)) return;
    if (item.delivery.textContent !== 'Delivered') item.delivery.textContent = 'Sent. Awaiting receipt.';
    ui.message.value = ''; draftBytes = 0;
  } catch (error) {
    if (!isCurrent(s)) return;
    item.delivery.textContent = 'Delivery unconfirmed';
    note('chat', `${error.message || 'Could not send the message.'} Your draft is kept.`, true);
    if (started && !s.ended) endSession(s, 'Send interrupted', 'A message was interrupted. Reset to start a fresh connection.');
  } finally {
    if (isCurrent(s)) { s.sending = false; updateComposer(); }
  }
}

function reset() {
  const s = session;
  session = null;
  if (s) {
    clearTimeout(s.connectTimer); s.abort.abort(); s.incoming = null;
    if (s.channel && s.channel.readyState !== 'closed') s.channel.close();
    s.pc.close();
  }
  ui['local-code'].value = ''; ui['remote-code'].value = '';
  show(ui['output-area'], false); show(ui['input-area'], false); show(ui['setup-view'], false); show(ui['connected-view'], false); show(ui.reset, false); show(ui['start-view']);
  note('setup'); note('chat'); status('Not connected'); clearHistory(); ui.message.value = ''; draftBytes = 0; updateComposer();
}

ui['start-host'].addEventListener('click', () => start('host'));
ui['start-join'].addEventListener('click', () => start('join'));
ui['apply-code'].addEventListener('click', applyRemote);
ui.reset.addEventListener('click', reset);
ui['clear-chat'].addEventListener('click', clearHistory);
ui['copy-code'].addEventListener('click', async () => {
  const s = session;
  try { await copyText(ui['local-code'].value, ui['local-code']); if (session === s && !ready(s) && ui['setup-error'].hidden) note('setup', 'Code copied. Share it only with the intended device.'); }
  catch (error) { if (session === s) note('setup', error.message, true); }
});
ui['paste-code'].addEventListener('click', async () => {
  const s = session;
  try {
    if (!navigator.clipboard?.readText) throw new Error('Clipboard access unavailable.');
    const text = await navigator.clipboard.readText();
    if (session === s && !ui['remote-code'].disabled) { ui['remote-code'].value = text; ui['remote-code'].focus(); note('setup'); }
  } catch { if (session === s) { ui['remote-code'].focus(); note('setup', 'Use the Paste command in your browser or on your keyboard.'); } }
});
ui.message.addEventListener('input', recalculateDraft);
ui.message.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing && !ui.send.disabled) { event.preventDefault(); ui['send-form'].requestSubmit(); }
});
ui['send-form'].addEventListener('submit', sendMessage);
if (!window.RTCPeerConnection || !window.RTCDataChannel) {
  show(ui.unsupported); ui['start-host'].disabled = true; ui['start-join'].disabled = true; ui['use-stun'].disabled = true;
}
updateComposer();
