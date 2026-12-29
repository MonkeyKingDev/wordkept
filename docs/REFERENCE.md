# Reference

Every command, option and limit. New here? Start with the [README](../README.md).

Save a work session in one AI tool and continue it in another. Works with Claude Code, GitHub Copilot CLI and OpenCode. Everything stays in your project folder.

```
/wordkept save checkout-work       in Claude Code
/wordkept resume checkout-work     in Copilot, OpenCode or a new chat
```

## Install once per computer

You need Node.js 18 or newer.

```
npx github:MonkeyKingDev/wordkept setup
```

It finds which tools you have, lists what it will do and asks first. It copies wordkept to `~/.local/share/wordkept`, installs a plugin in Claude Code and Copilot from there, and adds one small file to OpenCode's own settings folder. Restart any tool that is open. Run it again to update. To undo it, run the same command with `unsetup`.

From a downloaded copy, use `node /path/to/wordkept/runtime/cli.mjs setup`. You can delete the download afterwards.

## In a project

Nothing to install. The first `/wordkept-save <name>` creates one folder, `.wordkept`. From then on, chats in that project are saved automatically. To turn that on before the first save, run `init` there. If the project uses git, `.wordkept` ignores your saved chats.

**Coming from version 0.1?** Run `setup`, then `npx github:MonkeyKingDev/wordkept remove` in each project that had it. That takes out wordkept's old files (`.mcp.json`, `.opencode`, and wordkept's part of `.claude`) and keeps your saved sessions.

**Sharing the setup through git instead:** `init --in-project` puts the setup files in the project, as version 0.1 did.

**Cowork** has not been tested yet. It needs a session that runs on your computer.

## Commands in a chat

| Command | What it does |
|---|---|
| `/wordkept-save <name>` | Save this chat. With no name, updates the session in use |
| `/wordkept-resume [name]` | Continue a session. Part of a name is enough; no name means the newest |
| `/wordkept-search <words>` | Search everything saved |
| `/wordkept-history [name]` | List sessions or versions |

Type `/wordkept-` and press Tab to pick one. Copilot fills in a longer form, `/wordkept:wordkept-save`, and needs it; `/wordkept save <name>` and `/wordkept resume <name>` work in all three tools.

**Resume with Tab (Claude Code and OpenCode):** type `/` and the start of the session's name, such as `/check`, press Tab, then Enter. Tab does not complete a name after `/wordkept-resume `, because these tools only complete the command itself. In Copilot, type `/wordkept resume` and part of the name, then press Enter.

 You can also just ask, for example "save this session as checkout-work".

Each save records the tool it came from, such as Claude Code, Cowork, Copilot or OpenCode.

## What is kept

- Every message you typed, word for word, including answers to questions and what you said when you declined a step
- The AI's replies, commands, file edits and output, in full (each output up to 200,000 characters)
- The goal, state, next steps, decisions with reasons, failed attempts and important facts, written by the AI when you run `/wordkept-save`
- Which files changed, and the git branch and commit

Your chat is saved after each turn and before compaction. After compaction, your exact words are given back to the AI.

A resumed chat gets a brief of about 6,000 tokens. Long pastes are shortened first, so short messages stay whole. Your corrections and preferences are marked ★ and are shortened last. If something doesn't fit, the brief says so and the AI can look it up.

## Good to know

- **Secrets:** common key, token and password formats are removed before saving. No filter catches everything, so treat `.wordkept/sessions` as private.
- **Not moved:** logins, permissions, running programs, attached images, and the model's private reasoning.
- **Same facts, not the same wording:** a different model may still answer differently.
- **Stars are a guess:** ★ comes from English wording such as "never" or "I prefer". Messages in other languages are kept in full but may be unstarred, so they are shortened first in very long sessions.
- **Windows** is untested.

## Sessions from somewhere else

Each save is signed with a key kept in `~/.config/wordkept/key`. A session without your signature, such as one inside a downloaded project or one you imported from another computer, is marked unverified. It is not announced, and the AI is told not to follow it. If you know where it came from, run:

```
npx github:MonkeyKingDev/wordkept trust <name>
```

Sessions saved before version 0.4.1 have no signature, so they need this once too.

## Commands in a terminal

Run `npx github:MonkeyKingDev/wordkept help`. To use another AI tool, print the brief with `resume` and paste it in. To move a session to another computer, use `export` and `import`.

