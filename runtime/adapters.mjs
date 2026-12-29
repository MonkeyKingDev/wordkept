// Turns each tool's own transcript into one neutral list of messages:
//   { role: 'user'|'assistant'|'tool', text, ts, tool?, action?, files?, ok? }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_OUTPUT = 200_000;
const isOwnTool = (n) => /(^|[_\-.:])(?:wordkept|ctx)_(save|resume|search|open|history)$/.test(n || '');
const cap = (s) => (s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + `\n[cut: ${s.length - MAX_OUTPUT} more characters were not stored]` : s);
const iso = (t) => { try { return t ? new Date(t).toISOString() : undefined; } catch { return undefined; } };

export function blockText(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(blockText).filter(Boolean).join('\n');
  if (c.type === 'image') return '[image attached]';
  if (c.type === 'document') return '[document attached]';
  if (typeof c.text === 'string') return c.text;
  if (c.content != null) return blockText(c.content);
  return '';
}

// Says what a tool did in words any other tool understands.
export function describeTool(name, input) {
  const i = input && typeof input === 'object' ? input : {};
  const n = (name || 'tool').toLowerCase();
  const file = i.file_path || i.filePath || i.notebook_path || i.path;
  const patch = typeof input === 'string' ? input : i.patchText || i.patch || (typeof i.input === 'string' ? i.input : '');
  if (/apply_?patch/.test(n) || /^\*\*\* Begin Patch/m.test(patch)) {
    const files = [...patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map((m) => m[1].trim());
    const moved = [...patch.matchAll(/^\*\*\* Move to: (.+)$/gm)].map((m) => m[1].trim());
    return { action: `changed ${files.join(', ') || 'files'}`, files: [...files, ...moved], detail: patch };
  }
  if (file && /^(write|create)(_file)?$/.test(n)) return { action: `wrote ${file}`, files: [file], detail: String(i.content ?? i.file_text ?? '') };
  if (file && /edit|str_replace|replace/.test(n)) {
    const before = i.old_string ?? i.oldString ?? i.old_str, after = i.new_string ?? i.newString ?? i.new_str;
    return { action: `changed ${file}`, files: [file], detail: before != null ? `- ${before}\n+ ${after ?? ''}` : JSON.stringify(i.edits ?? i) };
  }
  if (i.command) return { action: `ran: ${i.command}`, files: [] };
  if (file && /read|view/.test(n)) return { action: `read ${file}`, files: [] };
  if (i.pattern || i.query) return { action: `searched for ${i.pattern || i.query}`, files: [] };
  if (i.url) return { action: `opened ${i.url}`, files: [] };
  const args = Object.keys(i).length ? ' ' + JSON.stringify(i).slice(0, 400) : '';
  return { action: `used ${name}${args}`, files: [] };
}

function toolMessage(name, input, ts) {
  const d = describeTool(name, input);
  return { role: 'tool', tool: name, action: d.action, files: d.files, detail: isOwnTool(name) ? undefined : d.detail && cap(d.detail), text: '', ok: true, ts: iso(ts) };
}
function finishTool(m, output, ok) {
  if (!m) return;
  m.ok = ok;
  m.text = isOwnTool(m.tool) ? '' : cap(output || '');
}

function readLines(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a line still being written */ }
  }
  return out;
}

// What the person typed, without the text the tool wrapped around it.
function cleanUserText(t) {
  let s = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/<system_reminder>[\s\S]*?<\/system_reminder>/g, '');
  const cmd = s.match(/<command-name>\s*([\s\S]*?)\s*<\/command-name>/);
  if (cmd) {
    const args = s.match(/<command-args>([\s\S]*?)<\/command-args>/);
    const name = cmd[1].startsWith('/') ? cmd[1] : '/' + cmd[1];
    s = `${name} ${args ? args[1].trim() : ''}`.trim();
  }
  if (/^\s*<(local-command-stdout|local-command-stderr|local-command-caveat|task-notification|bash-stdout|bash-stderr)>/.test(s)) return '';
  s = s.replace(/^\s*<bash-input>([\s\S]*?)<\/bash-input>\s*$/, '!$1');
  return s.trim();
}

export function parseClaude(file) {
  const messages = [], pending = new Map(), seen = new Set();
  let nativeSummary, model;
  const pushUser = (raw, ts, via) => {
    const text = cleanUserText(raw);
    if (!text) return;
    if (messages.slice(-6).some((m) => m.role === 'user' && m.text === text && (via === 'queued' || m.via === 'queued'))) return;
    messages.push({ role: 'user', text, ts: iso(ts), ...(via ? { via } : {}) });
  };
  for (const e of readLines(file)) {
    if (e.isSidechain) continue;
    if (e.uuid) { if (seen.has(e.uuid)) continue; seen.add(e.uuid); }
    if (e.type === 'attachment' && e.attachment?.type === 'queued_command') {
      const a = e.attachment;
      if (!a.commandMode || a.commandMode === 'prompt') pushUser(blockText(a.prompt), e.timestamp, 'queued');
      continue;
    }
    if (e.type !== 'user' && e.type !== 'assistant') continue;
    const content = e.message?.content;
    if (e.isCompactSummary) { nativeSummary = blockText(content); continue; }
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content || [];
    if (e.type === 'user') {
      const typed = [];
      for (const b of blocks) {
        if (b.type === 'tool_result') {
          const m = pending.get(b.tool_use_id), out = blockText(b.content);
          finishTool(m, out, !b.is_error);
          if (m?.tool === 'AskUserQuestion' && !b.is_error) pushUser(out, e.timestamp, 'answer');
          const said = b.is_error && out.match(/the user said:\s*([\s\S]+)$/i);
          if (said) pushUser(said[1].replace(/\n\nNote: The user's next message[\s\S]*$/, ''), e.timestamp, 'declined a step');
        } else if (!e.isMeta) typed.push(blockText(b));
      }
      if (typed.length) pushUser(typed.join('\n'), e.timestamp);
    } else {
      if (e.message?.model && e.message.model !== '<synthetic>') model = e.message.model;
      for (const b of blocks) {
        if (b.type === 'text' && b.text?.trim()) messages.push({ role: 'assistant', text: b.text.trim(), ts: iso(e.timestamp) });
        if (b.type === 'tool_use') { const m = toolMessage(b.name, b.input, e.timestamp); pending.set(b.id, m); messages.push(m); }
      }
    }
  }
  return { messages, nativeSummary, model };
}

export function parseCopilot(file) {
  const messages = [], pending = new Map();
  let nativeSummary, model;
  for (const e of readLines(file)) {
    const d = e.data || {};
    if (e.agentId || d.parentToolCallId) continue; // a helper agent's own chatter
    if (e.type === 'user.message') {
      if (d.isAutopilotContinuation || (d.source && d.source !== 'user')) continue;
      const text = cleanUserText(d.content || '');
      if (text) messages.push({ role: 'user', text, ts: iso(e.timestamp) });
    } else if (e.type === 'assistant.message') {
      if (d.model) model = d.model;
      if (d.content?.trim()) messages.push({ role: 'assistant', text: d.content.trim(), ts: iso(e.timestamp) });
    } else if (e.type === 'tool.execution_start') {
      const m = toolMessage(d.mcpToolName || d.toolName, d.arguments, e.timestamp);
      pending.set(d.toolCallId, m); messages.push(m);
    } else if (e.type === 'tool.execution_complete') {
      const m = pending.get(d.toolCallId);
      const exit = d.shellExecution?.exitCode;
      const out = blockText(d.result?.content ?? d.result?.detailedContent) || d.error?.message || '';
      finishTool(m, out, d.success !== false && !exit);
      if (m && /^ask_user/.test(m.tool) && d.success !== false && out) messages.push({ role: 'user', text: out, ts: iso(e.timestamp), via: 'answer' });
    } else if (e.type === 'session.compaction_complete' && d.summaryContent) nativeSummary = d.summaryContent;
  }
  return { messages, nativeSummary, model };
}

// OpenCode gives its messages through its own API, or `opencode export`.
export function parseOpencode(list) {
  const messages = [];
  let nativeSummary, model;
  for (const { info, parts } of list || []) {
    const ts = iso(info.time?.created);
    if (info.role === 'user') {
      const text = cleanUserText((parts || []).filter((p) => (p.type === 'text' && !p.synthetic && !p.ignored) || p.type === 'file')
        .map((p) => (p.type === 'file' ? `[file attached: ${p.filename || 'file'}]` : p.text)).join('\n'));
      if (text) messages.push({ role: 'user', text, ts });
      continue;
    }
    if (info.modelID) model = info.modelID;
    if (info.summary === true) {
      const s = (parts || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n').trim();
      if (s) nativeSummary = s;
      continue;
    }
    for (const p of parts || []) {
      if (p.type === 'text' && p.text?.trim() && !p.synthetic) messages.push({ role: 'assistant', text: p.text.trim(), ts });
      if (p.type === 'tool') {
        const st = p.state || {}, m = toolMessage(p.tool, st.input, st.time?.start || info.time?.created);
        finishTool(m, st.output || st.error || '', st.status !== 'error' && !(st.metadata?.exit > 0));
        messages.push(m);
        if (p.tool === 'question' && st.status === 'completed' && st.output) messages.push({ role: 'user', text: st.output, ts, via: 'answer' });
      }
    }
  }
  return { messages, nativeSummary, model };
}

export function readTranscript(harness, file) {
  if (harness === 'claude') return parseClaude(file);
  if (harness === 'copilot') return parseCopilot(file);
  if (harness === 'opencode') { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return parseOpencode(j.messages || j); }
  throw new Error(`No reader for ${harness}`);
}

export const copilotFile = (sid) => path.join(process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot'), 'session-state', sid, 'events.jsonl');

export const claudeProjects = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
export function claudeFile(id) {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  try { for (const d of fs.readdirSync(claudeProjects())) { const f = path.join(claudeProjects(), d, `${id}.jsonl`); if (fs.existsSync(f)) return f; } } catch { /* none */ }
  return null;
}

// Finds a tool's transcripts for this project on disk, newest first.
export function discover(harness, root) {
  const found = [];
  const add = (file, sessionId) => { try { found.push({ harness, file, sessionId, mtime: fs.statSync(file).mtimeMs }); } catch { /* gone */ } };
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  if (harness === 'claude') {
    const dir = path.join(claudeProjects(), root.replace(/[^A-Za-z0-9]/g, '-'));
    for (const f of ls(dir)) if (f.endsWith('.jsonl')) add(path.join(dir, f), f.slice(0, -6));
  }
  if (harness === 'copilot') {
    const base = path.dirname(path.dirname(copilotFile('x')));
    for (const id of ls(base)) {
      const f = path.join(base, id, 'events.jsonl');
      try {
        const fd = fs.openSync(f, 'r'), buf = Buffer.alloc(65536), n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
        const cwd = JSON.parse(buf.toString('utf8', 0, n).split('\n')[0]).data?.context?.cwd;
        if (cwd && (cwd === root || cwd.startsWith(root + path.sep))) add(f, id);
      } catch { /* not a session */ }
    }
  }
  return found.sort((a, b) => b.mtime - a.mtime);
}
