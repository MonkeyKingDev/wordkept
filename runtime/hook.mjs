#!/usr/bin/env node
// Runs on session events in Claude Code, Cowork and Copilot. It must never break or slow the chat, so every error only goes to a log.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIR, findRoot, hasStore, listSessions, loadMeta, brief, appOf, isControl, isTrusted, logError } from './core.mjs';
import { noteLive, notePrompt, catchUp, saveChat, getLink, setLink, findTranscript } from './live.mjs';

export function startNote(root) {
  const all = listSessions(root).filter((s) => isTrusted(root, s.last)); if (!all.length) return ''; // never announce sessions that came with a downloaded project
  const named = all.filter((s) => !s.auto).slice(0, 5), show = named.length ? named : all.slice(0, 1);
  return `This project has saved work sessions (wordkept). Newest: ${show.map((s) => `"${s.name}" (v${s.last.version}, ${appOf(s.last)}, ${s.last.savedAt.slice(0, 16).replace('T', ' ')} UTC)`).join(', ')}. If the user wants to continue earlier work, call wordkept_resume before doing anything else. Otherwise ignore this.`;
}
// Lets the AI save and resume with a plain command if this chat has no wordkept tools (switched off, or still starting).
export function commandNote(harness, id) {
  const cli = `node ${JSON.stringify(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.mjs'))}`, who = `--from ${harness} --chat ${String(id).replace(/[^A-Za-z0-9_-]/g, '')}`;
  return `Prefer the wordkept_* tools. If this chat does not have them, do the same with these commands, without asking the user or reading wordkept's code. Resume: ${cli} resume <name> ${who}. Search: ${cli} search <words>. Show a message: ${cli} open <id>. List: ${cli} list. Save: write a JSON file outside the project with the keys goal, current_state (strings) and next_steps, decisions, user_feedback, failed_attempts, important_context, open_questions, outdated (lists of strings), then run: ${cli} save <name> ${who} --notes <that file>.`;
}
function main() {
  const event = process.argv[2], plugin = process.argv.includes('--plugin');
  let root;
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    root = findRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
    const input_ = input.prompt || '', asked = event === 'UserPromptSubmit' && (isControl(input_) || /^\/(wordkept:)?wordkept\b/.test(input_) || /<command-name>\/?(wordkept:)?wordkept/.test(input_));
    if (!hasStore(root) && event === 'SessionStart' && input.session_id && input.transcript_path) return noteLive(root, /events\.jsonl$/.test(input.transcript_path) ? 'copilot' : 'claude', input.session_id, input.transcript_path);
    if ((!hasStore(root) && !asked) || (plugin && fs.existsSync(path.join(root, DIR, 'runtime', 'hook.mjs')))) return;
    const id = input.session_id || input.sessionId, where = input.transcript_path || input.transcriptPath || '';
    // The transcript's location is the surest sign. Environment variables leak when one tool is started from inside another.
    const harness = /events\.jsonl$/.test(where) ? 'copilot' : /\.jsonl$/.test(where) ? 'claude' : process.env.COPILOT_CLI || process.env.COPILOT_PROJECT_DIR ? 'copilot' : 'claude';
    if (!id) return;
    const transcript = input.transcript_path || input.transcriptPath || findTranscript(root, harness, id);
    const say = (text) => { if (text) process.stdout.write(JSON.stringify(harness === 'copilot' ? { additionalContext: text } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } })); };
    const recall = () => { const l = getLink(root, harness, id); const m = l.name && loadMeta(root, l.name, l.version); return m && isTrusted(root, m) ? brief(root, m, { budget: 5000, wordsOnly: true }) : ''; };
    if (event === 'SessionStart') {
      noteLive(root, harness, id, transcript);
      catchUp(root, input.source === 'compact' ? undefined : { harness, chatId: id });
      return say(input.source === 'compact' ? recall() : input.source === 'resume' ? '' : startNote(root));
    }
    if (event === 'UserPromptSubmit') {
      const note = asked ? commandNote(harness, id) : '';
      if (harness !== 'copilot' || !hasStore(root)) return say(note);
      noteLive(root, harness, id, transcript);
      notePrompt(root, harness, id, input.prompt);
      if (getLink(root, harness, id).compacted) { say([recall(), note].filter(Boolean).join('\n\n')); setLink(root, harness, id, { compacted: false }); } else say(note);
      return;
    }
    if (transcript && fs.existsSync(transcript)) saveChat(root, harness, id, { auto: true, file: transcript }, input.last_assistant_message);
    if (event === 'PreCompact' && harness === 'copilot') setLink(root, harness, id, { compacted: true });
  } catch (e) {
    if (root) logError(root, `${event} ${e.stack}`);
  }
}
if (process.argv[1] && path.basename(process.argv[1]) === 'hook.mjs') main();
