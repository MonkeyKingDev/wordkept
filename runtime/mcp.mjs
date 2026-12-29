#!/usr/bin/env node
// The MCP server any tool can call. Plain JSON-RPC over stdin/stdout.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DIR, listSessions, isTrusted, appOf, findRoot, hasStore, pick, brief, search, open, historyText, saveReport } from './core.mjs';
import { currentChat, saveChat, getLink, catchUp, registerFromEnv, detectApp, linkResumed } from './live.mjs';

const plugin = process.argv.includes('--plugin');
const root = findRoot(process.env.CLAUDE_PROJECT_DIR || process.env.COPILOT_SESSION_CWD || process.cwd());
const standby = plugin && fs.existsSync(path.join(root, DIR, 'runtime', 'mcp.mjs')); // the project has its own copy
let harness = 'other', client = '';
const S = (description) => ({ type: 'string', description }), L = (description) => ({ type: 'array', items: { type: 'string' }, description });
const chat = S('Leave out. Filled in automatically.');
const TOOLS = [
  { name: 'wordkept_save', description: 'Save this work session so any AI tool can continue it. The transcript and every user message are stored automatically, word for word. You add the notes: be specific, include names, paths, numbers and reasons, and never include secrets.',
    inputSchema: { type: 'object', properties: {
      name: S('Session name, such as checkout-work. Leave out to update the session already in use.'), goal: S('What the user is trying to achieve.'), current_state: S('What works, what does not, and what is half done right now.'),
      next_steps: L('The exact next steps, in order.'), decisions: L('Each decision with its reason.'), user_feedback: L('Every preference, correction and like or dislike the user gave, quoted in their own words.'),
      failed_attempts: L('What was tried, and why it failed.'), important_context: L('Facts a new session could not find in the code: constraints, people, links, commands, environment details, running servers.'), open_questions: L('Anything still undecided.'),
      outdated: L('Text of earlier notes that are no longer true, to retire them.'), chat_id: chat }, required: ['goal', 'current_state', 'next_steps'] } },
  { name: 'wordkept_resume', description: 'Load a saved session, from this or any other AI tool, to continue the work. With no name, loads the newest.', inputSchema: { type: 'object', properties: { name: S('Session name.'), version: S('A version such as v2. Leave out for the newest.'), chat_id: chat } }, annotations: { readOnlyHint: true } },
  { name: 'wordkept_search', description: 'Search the full text of saved sessions: user messages, replies, commands and output. Use it before asking the user for something they may already have said.', inputSchema: { type: 'object', properties: { query: S('Words to find.'), name: S('Only this session.'), limit: { type: 'integer' } }, required: ['query'] }, annotations: { readOnlyHint: true } },
  { name: 'wordkept_open', description: 'Show one saved message in full by its ID, such as checkout-work@v2:14.', inputSchema: { type: 'object', properties: { id: S('The ID.'), offset: { type: 'integer', description: 'Start at this character.' }, around: { type: 'integer', description: 'Also show this many messages on each side, up to 5.' } }, required: ['id'] }, annotations: { readOnlyHint: true } },
  { name: 'wordkept_history', description: 'List the saved sessions, or the versions of one.', inputSchema: { type: 'object', properties: { name: S('Session name.') } }, annotations: { readOnlyHint: true } },
];
function call(name, a = {}) {
  const me = () => currentChat(root, harness, a.chat_id);
  if (name === 'wordkept_save') {
    const c = me(), { name: title, chat_id, ...handoff } = a;
    if (c.unclear) throw new Error('Two chats are open in this project and this tool did not say which one is calling. Close one and save again.');
    if (!title && !getLink(root, c.harness, c.chatId).name) throw new Error('Pass a short session name.');
    return saveReport(root, saveChat(root, c.harness, c.chatId, { name: title, handoff, app: detectApp(c.harness, client) }));
  }
  if (name === 'wordkept_resume') {
    const c = me(); catchUp(root, c);
    const m = pick(root, a.name, a.version, c);
    linkResumed(root, c, m);
    return brief(root, m) + '\n\nTell the user in two or three lines what you resumed: the state, what is next, and anything that changed since. Then continue.';
  }
  if (name !== 'wordkept_open') catchUp(root, me());
  if (name === 'wordkept_search') { const r = search(root, String(a.query || ''), a); return r.length ? r.map((x) => `[${x.id}] ${x.unverified ? '(unverified, not the user\'s words) ' : ''}${x.role}${x.ts ? ', ' + x.ts.slice(0, 10) : ''}: ${x.snippet}`).join('\n\n') : 'Nothing found. Try fewer or different words.'; }
  if (name === 'wordkept_open') return open(root, a.id, a);
  if (name === 'wordkept_history') return historyText(root, a.name);
  throw new Error(`Unknown tool ${name}`);
}
// Each named session is also a menu entry, so typing part of its name and pressing Tab completes it.
const entries = () => (standby ? [] : listSessions(root).filter((s) => !s.auto && isTrusted(root, s.last)).slice(0, 25).map((s) => ({ name: `resume-${s.name}`, description: `Resume ${s.name} (v${s.last.version}, ${appOf(s.last)}, ${s.last.savedAt.slice(0, 10)})` })));
let listed = '';
const refresh = () => { try { const now = JSON.stringify(entries()); if (listed && now !== listed) { listed = now; process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/prompts/list_changed' }) + '\n'); } } catch { /* the menu is only a convenience */ } };
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m; try { m = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Not valid JSON' } }); }
  if (m.id === undefined) return;
  if (m.method === 'initialize') {
    const who = `${m.params?.clientInfo?.name || ''}`.toLowerCase();
    client = m.params?.clientInfo?.title || m.params?.clientInfo?.name || '';
    harness = who.includes('copilot') ? 'copilot' : who.includes('opencode') ? 'opencode' : /claude|cowork|local-agent/.test(who) ? 'claude' : 'other';
    try { if (!standby && hasStore(root)) registerFromEnv(root, harness); } catch { /* saving still works when asked */ }
    return send({ id: m.id, result: { protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {}, prompts: { listChanged: true } }, serverInfo: { name: 'wordkept', version: '0.4.1' } } });
  }
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: standby ? [] : TOOLS } });
  if (m.method === 'prompts/list') { const prompts = entries(); listed = JSON.stringify(prompts); return send({ id: m.id, result: { prompts } }); }
  if (m.method === 'prompts/get') {
    const p = entries().find((x) => x.name === m.params?.name);
    if (!p) return send({ id: m.id, error: { code: -32602, message: 'That saved session is no longer here.' } });
    return send({ id: m.id, result: { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: `wordkept resume ${p.name.slice(7)} with the wordkept_resume tool` } }] } });
  }
  if (m.method === 'tools/call') {
    let text, isError = false;
    try { text = call(m.params.name, m.params.arguments); } catch (e) { text = e.message; isError = true; }
    send({ id: m.id, result: { content: [{ type: 'text', text }], isError } });
    return refresh();
  }
  send({ id: m.id, error: { code: -32601, message: `Unknown method ${m.method}` } });
});
