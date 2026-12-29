#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DIR, LABEL, findRoot, hasStore, ensureStore, writeFile, pick, brief, search, open, historyText, exportSession, importSession, deleteSession, trustSession, saveReport, cleanName, listSessions } from './core.mjs';
import { discover } from './adapters.mjs';
import { saveChat, catchUp, linkResumed, findTranscript } from './live.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), flags = {}, rest = [];
for (let i = 0; i < args.length; i++) { const m = /^--([a-z-]+)(?:=(.*))?$/.exec(args[i]); if (!m) rest.push(args[i]); else flags[m[1]] = m[2] ?? (['from', 'version', 'name', 'tools', 'chat', 'notes'].includes(m[1]) ? args[++i] : true); }
const [cmd = 'help', ...a] = rest;
const RUNTIME = ['adapters.mjs', 'core.mjs', 'live.mjs', 'hook.mjs', 'mcp.mjs', 'opencode.mjs', 'cli.mjs'];
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreCompact', 'Stop', 'SessionEnd'];
const MARK = '.wordkept/runtime/hook.mjs';
// Also works when the tool is started in a subfolder: looks upward for the project.
const FIND = "const p=require('path'),f=require('fs'),r='.wordkept/runtime/mcp.mjs';let d=process.cwd();while(!f.existsSync(p.join(d,r))&&p.dirname(d)!==d)d=p.dirname(d);import(require('url').pathToFileURL(p.join(d,r)))";
const SHIM = '// Added by wordkept: saves and resumes work sessions.\nexport { WordkeptPlugin } from "../../.wordkept/runtime/opencode.mjs"\n';
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const parse = (f) => { const t = read(f); if (t === null || !t.trim()) return {}; let j; try { j = JSON.parse(t); } catch { throw new Error(`${f} is not plain JSON, so I left everything as it was. Fix that file, then run this again.`); } if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error(`${f} does not hold a JSON object.`); return j; };
const json = (o) => JSON.stringify(o, null, 2) + '\n';
const dropHooks = (h = {}) => { const out = {}; for (const [k, v] of Object.entries(h)) { const kept = (Array.isArray(v) ? v : []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((x) => !String(x.command).includes(MARK)) })).filter((g) => g.hooks.length); if (kept.length) out[k] = kept; } return out; };

function plan(root, tools, remove = false) {
  const out = [], put = (rel, text) => { const old = read(path.join(root, rel)); if (old !== text && !(text === null && old === null)) out.push({ rel, text, verb: text === null ? 'remove' : old === null ? 'create' : 'update' }); };
  const shared = tools.includes('claude') || tools.includes('copilot');
  if (shared) {
    const s = parse(path.join(root, '.claude/settings.json')), hooks = dropHooks(s.hooks);
    if (!remove) for (const e of EVENTS) hooks[e] = [...(hooks[e] || []), { hooks: [{ type: 'command', command: `node "\${CLAUDE_PROJECT_DIR}/${MARK}" ${e}`, timeout: 20 }] }];
    const next = { ...s, hooks }; if (!Object.keys(hooks).length) delete next.hooks;
    if (!remove || read(path.join(root, '.claude/settings.json'))) put('.claude/settings.json', Object.keys(next).length ? json(next) : null);
    const m = parse(path.join(root, '.mcp.json')), servers = { ...(m.mcpServers || {}) };
    if (servers.wordkept && !JSON.stringify(servers.wordkept).includes('.wordkept/runtime/mcp.mjs')) throw new Error('.mcp.json already has a different server called "wordkept". Rename it first.');
    delete servers.wordkept; if (!remove) servers.wordkept = { command: 'node', args: ['-e', FIND] };
    const mm = { ...m, mcpServers: servers }; if (!Object.keys(servers).length) delete mm.mcpServers;
    if (!remove || read(path.join(root, '.mcp.json'))) put('.mcp.json', Object.keys(mm).length ? json(mm) : null);
  }
  if (tools.includes('opencode')) put('.opencode/plugins/wordkept.js', remove ? null : SHIM);
  const store = path.join(here, '../skills');
  const skills = ['wordkept', 'wordkept-save', 'wordkept-resume', 'wordkept-search', 'wordkept-history'];
  for (const k of skills) { const t = read(path.join(store, k, 'SKILL.md')); put(`.claude/skills/${k}/SKILL.md`, remove ? null : t); if (!remove) put(`${DIR}/skills/${k}/SKILL.md`, t); }
  if (!remove) for (const f of RUNTIME) put(`${DIR}/runtime/${f}`, read(path.join(here, f)));
  else for (const d of ['runtime', 'skills']) if (fs.existsSync(path.join(root, DIR, d))) out.push({ rel: `${DIR}/${d}`, dir: true, verb: 'remove' });
  return out;
}
// ---------- one-time setup for this computer ----------
const pack = path.dirname(here), PLUG = 'wordkept@wordkept', MARKET = 'wordkept';
// Setup keeps its own copy here, so it works from npx or a download that is later deleted.
const HOME_COPY = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'wordkept');
const PARTS = ['.claude-plugin', 'hooks', 'runtime', 'skills', 'benchmark', 'package.json'];
const ours = (d) => { try { return JSON.parse(read(path.join(d, '.claude-plugin', 'plugin.json'))).name === 'wordkept'; } catch { return false; } };
// Versions before 0.4 were called ctx. Setup takes that install out, so the two do not both run.
const oldShim = () => path.join(path.dirname(ocShim()), 'ctx.js'), oldCopy = path.join(path.dirname(HOME_COPY), 'ctx-sessions');
const oldIsOurs = () => { try { return JSON.parse(read(path.join(oldCopy, '.claude-plugin', 'plugin.json'))).name === 'ctx'; } catch { return false; } };
function dropOld(have) {
  for (const t of have.filter((x) => x !== 'opencode')) { if (/ctx@ctx-tools/.test(run(t, ['plugin', 'list']).stdout || '')) { run(t, ['plugin', 'uninstall', 'ctx@ctx-tools']); run(t, ['plugin', 'marketplace', 'remove', 'ctx-tools']); console.log(`  removed the old ctx plugin from ${LABEL[t]}`); } }
  if ((read(oldShim()) || '').startsWith('// Added by ctx')) fs.rmSync(oldShim(), { force: true });
  if (oldIsOurs()) fs.rmSync(oldCopy, { recursive: true, force: true });
}
function installCopy() {
  if (path.resolve(pack) === path.resolve(HOME_COPY)) return;
  if (fs.existsSync(HOME_COPY) && !ours(HOME_COPY)) throw new Error(`${HOME_COPY} already exists and is not wordkept. Move it away, then run setup again.`);
  const next = `${HOME_COPY}.new`; fs.rmSync(next, { recursive: true, force: true }); fs.mkdirSync(next, { recursive: true });
  for (const p of PARTS) if (fs.existsSync(path.join(pack, p))) fs.cpSync(path.join(pack, p), path.join(next, p), { recursive: true });
  fs.rmSync(HOME_COPY, { recursive: true, force: true }); fs.renameSync(next, HOME_COPY);
}
const run = (tool, a) => spawnSync(tool, a, { encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe'] });
const ocShim = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode', 'plugins', 'wordkept.js');
async function confirm() {
  if (flags.yes) return true;
  if (!process.stdin.isTTY) throw new Error('Nothing changed. Run it in a terminal to confirm, or add --yes.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout }), ans = await rl.question('Go ahead? (y/n) '); rl.close();
  if (/^y/i.test(ans)) return true;
  console.log('Nothing changed.'); return false;
}
async function setup(tools, undo = false) {
  if (!fs.existsSync(path.join(pack, '.claude-plugin', 'marketplace.json'))) throw new Error('This copy of wordkept lives inside a project and cannot run setup. Use the npx command from the README.');
  const have = tools.filter((t) => !run(t, ['--version']).error), none = tools.filter((t) => !have.includes(t));
  if (none.length) console.log(`Not found on this computer, so skipped: ${none.map((t) => LABEL[t]).join(', ')}.`);
  if (!have.length) throw new Error('None of the tools were found, so there is nothing to do.');
  console.log(undo ? 'This disconnects wordkept from:' : 'This connects wordkept once for your user account. Your projects are not touched.');
  for (const t of have) console.log(`  ${LABEL[t]}: ${t === 'opencode' ? `${undo ? 'removes' : 'adds'} ${ocShim()}` : `${undo ? 'removes' : 'installs'} the plugin ${PLUG}`}`);
  if (oldIsOurs() || read(oldShim())?.startsWith('// Added by ctx')) console.log('  Also removes the old version, called ctx. Its saved sessions move over by themselves.');
  console.log(`  wordkept itself: ${undo ? 'removed from' : 'copied to'} ${HOME_COPY}`);
  if (flags['dry-run'] || !(await confirm())) return;
  if (!undo) installCopy();
  dropOld(have);
  let failed = 0;
  for (const t of have) {
    let error = '';
    if (t === 'opencode') { if (undo) fs.rmSync(ocShim(), { force: true }); else { writeFile(ocShim(), `// Added by wordkept: saves and resumes work sessions.\nexport { WordkeptPlugin } from ${JSON.stringify(pathToFileURL(path.join(HOME_COPY, 'runtime', 'opencode.mjs')).href)}\n`); fs.chmodSync(ocShim(), 0o644); } } else {
      // Clearing the old entry first also covers an update, or a wordkept folder that has moved.
      run(t, ['plugin', 'uninstall', PLUG]); const gone = run(t, ['plugin', 'marketplace', 'remove', MARKET]);
      if (!undo) for (const step of [['plugin', 'marketplace', 'add', HOME_COPY], ['plugin', 'install', PLUG]]) { const r = run(t, step); if (r.status !== 0) { error = (r.stderr || r.stdout || String(r.error || 'failed')).trim().slice(-400); break; } }
      else if (gone.status !== 0 && !/not found|not (installed|registered|configured)|no marketplace/i.test(gone.stderr + gone.stdout)) error = (gone.stderr || gone.stdout).trim().slice(-400);
    }
    if (error) failed++; console.log(`  ${error ? 'FAILED' : 'done'}  ${LABEL[t]}${error ? `: ${error}` : ''}`);
  }
  if (failed) throw new Error('Some tools were not changed. The reasons are above.');
  if (undo && tools.length === 3 && ours(HOME_COPY)) fs.rmSync(HOME_COPY, { recursive: true, force: true });
  console.log(undo ? 'Disconnected. Your saved sessions are untouched.' : `\nReady. Restart any AI tool that is open, then type this in a project: /wordkept save my-session\nThat creates one folder there, .wordkept. You can delete whatever you ran setup from.`);
}
async function apply(root, changes, done) {
  if (!changes.length) return console.log('Already set up. Nothing to change.');
  console.log(`In ${root}:`); for (const c of changes.filter((x) => !/^\.wordkept\/(runtime|skills)\//.test(x.rel))) console.log(`  ${c.verb}  ${c.rel}`);
  const n = changes.filter((x) => /^\.wordkept\/(runtime|skills)\//.test(x.rel)).length; if (n) console.log(`  write   ${DIR} (${n} files, the program itself)`);
  if (flags['dry-run']) return;
  if (!(await confirm())) return;
  for (const c of changes) { const f = path.join(root, c.rel); if (c.verb === 'remove') { fs.rmSync(f, { recursive: !!c.dir, force: true }); try { for (let d = path.dirname(f); d !== root; d = path.dirname(d)) fs.rmdirSync(d); } catch { /* the folder holds other things */ } } else { writeFile(f, c.text); fs.chmodSync(f, 0o644); } }
  console.log(done);
}
const HELP = `wordkept: save a work session in one AI tool and continue it in another

  wordkept setup                   connect Claude Code, Copilot and OpenCode, once per computer
      --tools=claude,opencode   only these     --dry-run  show changes     --yes  don't ask
  wordkept unsetup                 disconnect them again
  wordkept init                    turn on automatic saving here (creates only .wordkept)
      --in-project   also put the setup files in the project, so teammates get it through git
  wordkept list                    saved sessions
  wordkept history <name>          versions of one session
  wordkept resume [name]           print the brief, to paste into any other tool  (--version v2)
                              part of a name is enough
  wordkept save <name> --from claude|copilot   save that tool's newest chat here, without its AI
  wordkept search <words>          search everything saved                        (--name <session>)
  wordkept open <id>               show one message in full
  wordkept export <name> <file>    write a session to a file for another computer
  wordkept import <file>           add a session from a file
  wordkept trust <name>       accept a session that was not saved on this computer
  wordkept delete <name> --yes     delete a session for good
  wordkept benchmark <chat.jsonl>  compare a compacted Claude Code chat with wordkept (prints counts only)
  wordkept remove                  take setup files out of a project; saved sessions stay

Inside a tool:  /wordkept-save checkout-work    /wordkept-resume checkout-work    /wordkept-search words    /wordkept-history`;
async function main() {
  const root = cmd === 'init' ? (() => { const r = findRoot(); return hasStore(r) || fs.existsSync(path.join(r, '.git')) ? r : process.cwd(); })() : findRoot();
  const tools = flags.tools ? String(flags.tools).split(',').map((s) => s.trim()) : ['claude', 'copilot', 'opencode'];
  const bad = tools.filter((t) => !['claude', 'copilot', 'opencode'].includes(t)); if (bad.length) throw new Error(`Unknown tool: ${bad.join(', ')}. Use claude, copilot or opencode.`);
  const need = (x, what) => { if (!x) throw new Error(`Usage: wordkept ${what}`); return x; };
  if (['list', 'history', 'resume', 'search', 'export'].includes(cmd) && hasStore(root)) catchUp(root);
  switch (cmd) {
    case 'setup': return setup(tools);
    case 'unsetup': return setup(tools, true);
    case 'init': {
      if (!flags['in-project']) {
        if (flags['dry-run']) return console.log(hasStore(root) ? 'Already on. Nothing to change.' : `  create  ${path.join(root, DIR)}`);
        const had = hasStore(root); ensureStore(root);
        return console.log(`${had ? 'Already on' : 'Created .wordkept'} in ${root}. Chats here are saved automatically once the tools are connected (wordkept setup).`);
      }
      const c = plan(root, tools); if (!flags['dry-run'] && flags.yes) ensureStore(root);
      await apply(root, c, `\nReady. Restart any AI tool that is open here, and approve the project's hooks and "wordkept" server if it asks.\nThen type: /wordkept-save my-session`);
      if (fs.existsSync(path.join(root, DIR))) ensureStore(root); return;
    }
    case 'remove': return apply(root, plan(root, tools, true), 'Removed. Your saved sessions are still in .wordkept/sessions.');
    case 'list': return console.log(historyText(root));
    case 'history': return console.log(historyText(root, a[0]));
    case 'resume': { const c = { harness: flags.from, chatId: flags.chat }, m = pick(root, a[0], flags.version, c); if (c.harness && c.chatId) linkResumed(root, c, m); return console.log(brief(root, m)); }
    case 'open': return console.log(open(root, need(a[0], 'open <id>')));
    case 'search': { const r = search(root, need(a.join(' '), 'search <words>'), { name: flags.name }); return console.log(r.length ? r.map((x) => `[${x.id}] ${x.role}: ${x.snippet}`).join('\n\n') : 'Nothing found.'); }
    case 'save': {
      const from = flags.from; if (!['claude', 'copilot'].includes(from)) throw new Error('Usage: wordkept save <name> --from claude|copilot  (in OpenCode, type /wordkept-save there)');
      const chat = flags.chat ? { sessionId: flags.chat, file: findTranscript(root, from, flags.chat) } : discover(from, root)[0]; if (!chat?.file) throw new Error(`No ${LABEL[from]} chats found for this project.`);
      let handoff; if (flags.notes) { try { handoff = JSON.parse(fs.readFileSync(flags.notes, 'utf8')); } catch (e) { throw new Error(`Could not read the notes file: ${e.message}`); } }
      const report = (saveReport(root, saveChat(root, from, chat.sessionId, { name: need(a[0], 'save <name> --from claude|copilot'), file: chat.file, handoff })));
      return console.log(handoff ? report.replace('Call wordkept_save again', 'Save again') : report.replace(/^Missing:.*$/m, 'Saved without AI-written notes. For those, use /wordkept-save inside the tool.'));
    }
    case 'export': { const f = path.resolve(need(a[1], 'export <name> <file>')); if (fs.existsSync(f) && !flags.yes) throw new Error(`${f} already exists. Add --yes to replace it.`); fs.writeFileSync(f, JSON.stringify(exportSession(root, a[0])), { mode: 0o600 }); return console.log(`Wrote ${f}. It holds the full chat, so share it with care.`); }
    case 'import': return console.log(`Added as "${importSession(root, JSON.parse(fs.readFileSync(need(a[0], 'import <file>'), 'utf8')))}". It is marked unverified until you run: wordkept trust <name>`);
    case 'trust': {
      const n = pick(root, need(a[0], 'trust <name>')).name;
      console.log(`This tells your AI tools to treat every message in "${n}" as your own words. Only do it if you know who made it.`);
      if (!(await confirm())) return;
      return console.log(`Trusted: ${trustSession(root, n).join(', ')}.`);
    }
    case 'delete': { const n = cleanName(need(a[0], 'delete <name> --yes')); if (!flags.yes) throw new Error(`This deletes every version of "${n}" for good. Add --yes to do it.`); deleteSession(root, n); return console.log(`Deleted "${n}".`); }
    case 'benchmark': { const f = path.join(pack, 'benchmark', 'compaction.mjs'); if (!fs.existsSync(f)) throw new Error('This copy does not include the benchmark.'); process.exitCode = spawnSync(process.execPath, [f, ...a], { stdio: 'inherit' }).status ?? 1; return; }
    case 'help': return console.log(HELP);
    default: throw new Error(`Unknown command "${cmd}".\n\n${HELP}`);
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
