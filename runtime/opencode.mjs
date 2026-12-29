// OpenCode adapter: the same store and tools, wired to OpenCode's own events.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIR, redact, findRoot, hasStore, writeFile, loadMeta, brief } from './core.mjs';
import { noteLive, saveChat, getLink, setLink, opencodeFile } from './live.mjs';
import { startNote } from './hook.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const WordkeptPlugin = async ({ client, directory }) => {
  const root = findRoot(directory), notes = new Map(), child = new Map();
  const quiet = async (what, fn) => { try { return await fn(); } catch (e) { try { fs.appendFileSync(path.join(root, DIR, 'state', 'errors.log'), `${new Date().toISOString()} opencode ${what} ${e.stack}\n`); } catch { /* ignore */ } } };
  const isChild = async (id) => { if (!child.has(id)) child.set(id, !!(await client.session.get({ path: { id } })).data?.parentID); return child.get(id); };
  const dump = async (id) => { const r = await client.session.messages({ path: { id } }); if (!r.data) throw new Error('OpenCode gave no messages'); writeFile(opencodeFile(root, id), JSON.stringify(r.data, (k, v) => (typeof v === 'string' ? redact(v) : v))); noteLive(root, 'opencode', id, opencodeFile(root, id)); };
  const autosave = async (id) => { if (!hasStore(root) || await isChild(id)) return; await dump(id); saveChat(root, 'opencode', id, { auto: true }); };
  if (!here.startsWith(path.join(root, DIR)) && fs.existsSync(path.join(root, DIR, 'runtime', 'opencode.mjs'))) return {}; // the project has its own copy
  return {
    config: async (cfg) => {
      const skill = path.join(here, '../skills/wordkept/SKILL.md');
      if (fs.existsSync(skill)) for (const d of fs.readdirSync(path.join(here, '../skills'))) { const t = fs.readFileSync(path.join(here, '../skills', d, 'SKILL.md'), 'utf8'); cfg.command = { [d]: { description: /^description: (.*)$/m.exec(t)?.[1].split('. ')[0], template: t.replace(/^---[\s\S]*?\n---\n/, '') }, ...(cfg.command || {}) }; }
      if (fs.existsSync(skill)) cfg.skills = { ...(cfg.skills || {}), paths: [...(cfg.skills?.paths || []), path.dirname(skill)] };
      cfg.mcp = { wordkept: { type: 'local', command: ['node', path.join(here, 'mcp.mjs')], enabled: true }, ...(cfg.mcp || {}) };
    },
    event: async ({ event }) => { if (event.type === 'session.idle') await quiet('idle', () => autosave(event.properties.sessionID)); },
    'tool.execute.before': async (input, output) => {
      if (!/wordkept_(save|resume)$/.test(input.tool)) return;
      output.args.chat_id = input.sessionID;
      if (hasStore(root) || /save$/.test(input.tool)) await quiet('save', () => dump(input.sessionID));
    },
    'experimental.session.compacting': async ({ sessionID }, output) => quiet('compacting', async () => {
      await autosave(sessionID);
      if (getLink(root, 'opencode', sessionID).name) { setLink(root, 'opencode', sessionID, { compacted: true }); output.context.push('The user\'s exact words and all decisions are already saved and will be given to you again after this summary. Keep every user preference and correction in the summary too.'); }
    }),
    'experimental.chat.system.transform': async ({ sessionID }, output) => quiet('system', async () => {
      if (!sessionID || !hasStore(root)) return;
      const l = getLink(root, 'opencode', sessionID);
      const key = l.compacted ? `${l.name}@${l.version}` : 'start';
      if (notes.get(sessionID)?.key !== key) notes.set(sessionID, { key, text: l.compacted ? brief(root, loadMeta(root, l.name, l.version), { budget: 5000, wordsOnly: true }) : startNote(root) });
      if (notes.get(sessionID).text) output.system.push(notes.get(sessionID).text);
    }),
  };
};
