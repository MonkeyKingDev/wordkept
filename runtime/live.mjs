// Links the chat that is open right now to the store.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DIR, LABEL, hasStore, logError, getLink, setLink, save, writeFile, redact, lineage } from './core.mjs';
import { readTranscript, copilotFile, claudeFile, claudeProjects, discover } from './adapters.mjs';

// Before a project's first save there is no .wordkept, so the note of which chat is open waits in the system's temporary folder.
const waiting = (root) => path.join(os.tmpdir(), `wordkept-live-${process.getuid?.() ?? 'u'}`, crypto.createHash('sha256').update(root).digest('hex').slice(0, 16));
const chatDir = (root) => (hasStore(root) ? path.join(root, DIR, 'state', 'live') : waiting(root));
const noteName = (harness, id) => `${harness}-${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}.json`;
// A note may only point at that chat's own transcript, where its tool keeps it. Otherwise a planted note could pull in any file.
function genuine(root, x) {
  if (!x || typeof x.chatId !== 'string' || !['claude', 'copilot', 'opencode'].includes(x.harness)) return false;
  if (!x.transcript) return true;
  if (x.harness === 'copilot') return path.resolve(x.transcript) === path.resolve(copilotFile(x.chatId));
  if (x.harness === 'opencode') { try { return path.resolve(x.transcript) === path.resolve(opencodeFile(root, x.chatId)) && fs.lstatSync(x.transcript).isFile(); } catch { return false; } }
  return path.basename(x.transcript) === `${x.chatId}.jsonl` && path.resolve(x.transcript).startsWith(path.resolve(claudeProjects()) + path.sep);
}
function liveNotes(root) {
  const out = new Map();
  for (const d of [waiting(root), path.join(root, DIR, 'state', 'live')]) {
    try {
      if (process.getuid && [d, path.dirname(d)].some((p) => fs.lstatSync(p).uid !== process.getuid() || !fs.lstatSync(p).isDirectory())) continue; // someone else's folder
      for (const f of fs.readdirSync(d)) { try { const x = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); if (genuine(root, x) && (!out.has(f) || out.get(f).at <= x.at)) out.set(f, x); } catch { /* unreadable */ } }
    } catch { /* none */ }
  }
  return [...out.values()];
}
const promptFile = (root, harness, id) => path.join(root, DIR, 'state', 'prompts', `${harness}-${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}.jsonl`);
export const opencodeFile = (root, id) => path.join(root, DIR, 'state', 'opencode', `${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}.json`);

// Which tool this is. `client` is the name an MCP client gives itself.
export function detectApp(harness, client) {
  if (harness === 'claude') {
    const e = process.env.CLAUDE_CODE_ENTRYPOINT || '';
    return /cowork|local.?agent/i.test(e) ? 'Cowork' : /vscode/i.test(e) ? 'Claude Code (VS Code)' : /desktop/i.test(e) ? 'Claude Code (desktop app)' : 'Claude Code';
  }
  return LABEL[harness] && harness !== 'other' ? LABEL[harness] : String(client || '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 40) || LABEL.other;
}
export function noteLive(root, harness, chatId, transcript, guess = false) {
  writeFile(path.join(chatDir(root), `${harness}-${String(chatId).replace(/[^A-Za-z0-9_-]/g, '_')}.json`), JSON.stringify({ harness, app: detectApp(harness), chatId, transcript, pids: ancestors(), at: Date.now(), guess }));
}
// Without hooks (Claude Code started in a subfolder), the MCP server registers the chat so catch-up can still save it.
export function registerFromEnv(root, harness) {
  const id = harness === 'claude' ? process.env.CLAUDE_CODE_SESSION_ID : harness === 'copilot' ? process.env.COPILOT_AGENT_SESSION_ID : null;
  if (id && !fs.existsSync(path.join(chatDir(root), `${harness}-${id.replace(/[^A-Za-z0-9_-]/g, '_')}.json`))) noteLive(root, harness, id, null, true);
}
function ancestors() {
  const out = []; let pid = process.ppid;
  try { for (let i = 0; i < 4 && pid > 1; i++) { out.push(pid); pid = process.platform === 'linux' ? Number(/^PPid:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]) : process.platform === 'win32' ? 0 : Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 1000 })); } } catch { /* best effort */ }
  return out;
}
export function findTranscript(root, harness, chatId) {
  if (!chatId) return null;
  const l = liveNotes(root).find((x) => x.harness === harness && x.chatId === chatId); if (l?.transcript && fs.existsSync(l.transcript)) return l.transcript;
  if (harness === 'copilot' && fs.existsSync(copilotFile(chatId))) return copilotFile(chatId);
  if (harness === 'opencode' && fs.existsSync(opencodeFile(root, chatId))) return opencodeFile(root, chatId);
  if (harness === 'claude') return claudeFile(chatId);
  return null;
}
// Which chat is calling. Never guesses between two open chats.
export function currentChat(root, harness, given) {
  if (given) return { harness, chatId: given };
  const live = liveNotes(root).filter((x) => x.harness === harness);
  const mine = ancestors(), related = live.filter((x) => x.pids?.some((p) => mine.includes(p))).sort((a, b) => !!a.guess - !!b.guess || b.at - a.at);
  const direct = related.filter((x) => x.pids.includes(process.ppid));
  if (direct.length && !direct[0].guess) return direct[0]; // the newest chat a hook reported from this same program, e.g. after /clear
  const env = harness === 'claude' ? process.env.CLAUDE_CODE_SESSION_ID : harness === 'copilot' ? process.env.COPILOT_AGENT_SESSION_ID : null;
  // `claude --continue` starts servers with a temporary ID that never gets a transcript, so check that it is real.
  if (env && findTranscript(root, harness, env)) return { harness, chatId: env };
  if (harness === 'claude') { const now = discover('claude', process.cwd()).filter((x) => Date.now() - x.mtime < 120e3); if (now.length === 1) return { harness, chatId: now[0].sessionId }; if (now.length > 1) return { harness, chatId: null, unclear: true }; }
  if (env) return { harness, chatId: env };
  const recent = live.filter((x) => !x.guess && Date.now() - x.at < 6 * 3600e3);
  if (recent.length === 1) return recent[0];
  return { harness, chatId: null, unclear: recent.length > 1 };
}
// Copilot writes its chat to disk late. Prompts are noted as they are sent, so a save never misses one.
export function notePrompt(root, harness, chatId, text) {
  if (!text?.trim()) return;
  const f = promptFile(root, harness, chatId);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ text: redact(text.trim()), ts: new Date().toISOString() }) + '\n', { mode: 0o600 });
}
function addMissingPrompts(root, harness, chatId, messages) {
  let noted; try { noted = fs.readFileSync(promptFile(root, harness, chatId), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return; }
  const have = messages.filter((m) => m.role === 'user').map((m) => redact(m.text));
  for (const p of noted) { const i = have.indexOf(p.text); if (i >= 0) have.splice(i, 1); else messages.push({ role: 'user', text: p.text, ts: p.ts }); }
}
export function saveChat(root, harness, chatId, opts = {}, lastReply) {
  const file = opts.file || findTranscript(root, harness, chatId);
  const seen = file ? stamp(file) : null;
  const transcript = file ? readTranscript(harness, file) : null;
  if (transcript) {
    addMissingPrompts(root, harness, chatId, transcript.messages);
    if (lastReply?.trim() && !transcript.messages.slice(-4).some((m) => m.role === 'assistant' && m.text === lastReply.trim())) transcript.messages.push({ role: 'assistant', text: lastReply.trim(), ts: new Date().toISOString() });
  }
  if (!transcript && opts.auto) return { skipped: true };
  const r = save(root, { harness, app: detectApp(harness), chatId, transcript, ...opts });
  if (seen && chatId) setLink(root, harness, chatId, { seen });
  return r;
}
const stamp = (f) => { try { const st = fs.statSync(f); return `${st.mtimeMs}:${st.size}`; } catch { return null; } };
// Picks up whatever a tool wrote after its last hook ran, including after a crash.
export function catchUp(root, except) {
  if (!hasStore(root)) return;
  for (const l of liveNotes(root)) {
    try {
      if (!LABEL[l.harness] || (except?.chatId === l.chatId && except?.harness === l.harness)) continue;
      const file = l.transcript && fs.existsSync(l.transcript) ? l.transcript : findTranscript(root, l.harness, l.chatId);
      if (file && stamp(file) !== getLink(root, l.harness, l.chatId).seen) saveChat(root, l.harness, l.chatId, { auto: true, file, app: l.app });
    } catch (e) { logError(root, `catch-up ${l.harness} ${e.stack}`); }
  }
}
// Points a chat at the saved session it now continues.
export function linkResumed(root, c, m) {
  if (!c.chatId || (m.chatId === c.chatId && m.harness === c.harness) || lineage(root, m).some((x) => x.chatId === c.chatId)) return;
  const old = getLink(root, c.harness, c.chatId);
  setLink(root, c.harness, c.chatId, { name: m.name, version: m.version, ...(old.name?.startsWith('auto-') ? { drop: old.name } : {}) });
}
export { getLink, setLink };
