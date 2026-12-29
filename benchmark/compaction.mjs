#!/usr/bin/env node
// Compares Claude Code's own compaction summary with the brief wordkept makes from the same messages.
// Usage: node benchmark/compaction.mjs ~/.claude/projects/<project>/<chat>.jsonl
// Prints counts only, never your messages. Nothing leaves your computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseClaude } from '../runtime/adapters.mjs';
import { save, brief, userWords, tokens } from '../runtime/core.mjs';

const file = process.argv[2];
if (!file) { console.error('Usage: node benchmark/compaction.mjs <chat.jsonl>'); process.exit(1); }
const norm = (t) => t.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
const at = lines.findIndex((l) => { try { return JSON.parse(l).isCompactSummary; } catch { return false; } });
if (at < 0) { console.error('This chat was never compacted, so there is nothing to compare.'); process.exit(1); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordkept-bench-'));
try {
  const upTo = path.join(dir, 'chat.jsonl');
  fs.writeFileSync(upTo, lines.slice(0, at + 1).join('\n') + '\n'); // the first compaction, and only what came before it
  const chat = parseClaude(upTo), summary = chat.nativeSummary;
  const meta = save(dir, { harness: 'claude', chatId: 'bench', name: 'bench', transcript: { messages: chat.messages } }); // no AI notes, like an autosave
  const text = brief(dir, meta), words = userWords(dir, meta), feedback = words.filter((w) => w.star);
  const kept = (where, list) => `${list.filter((w) => norm(where).includes(norm(w.text))).length} of ${list.length}`;
  const full = chat.messages.reduce((n, m) => n + tokens([m.action, m.detail, m.text].filter(Boolean).join('\n')), 0);
  console.log(`Chat before compaction: about ${full.toLocaleString('en-US')} tokens\n`);
  console.table({ 'Tokens (estimated)': { Compaction: tokens(summary), wordkept: tokens(text) }, 'Messages kept word for word': { Compaction: kept(summary, words), wordkept: kept(text, words) }, 'Feedback kept word for word': { Compaction: kept(summary, feedback), wordkept: kept(text, feedback) } });
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
