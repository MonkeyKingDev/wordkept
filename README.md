# wordkept

### Start in Claude Code. Finish in Copilot. Explain nothing twice.

You're two hours in. The AI finally gets it: the architecture, the dead ends, the thing you asked for three times. Then the chat compacts, or you switch tools, and you're back to *"So, let me give you some context..."*

**wordkept saves your AI coding session and picks it up anywhere:** a new chat, or a different tool.

```
/wordkept save checkout-work        in Claude Code
/wordkept resume checkout-work      in Copilot, OpenCode or a fresh chat
```

No account. No server. No dependencies. Just one folder in your project.

## What changes

Say you spent yesterday building a login page. Today you open a new chat.

**Without wordkept**

> **You:** Continue the login page.
>
> **AI:** Sure! Which framework are you using? I'll add a pop-up for errors.
>
> **You:** I told you yesterday. No pop-ups.

**With wordkept**

> **You:** `/wordkept resume login-page`
>
> **AI:** The login form works. Next is the password reset email. You said "no pop-ups", so errors stay on the page.

That works because wordkept saves **your exact words**, not just a summary. It also saves what's done, what's next, what was decided and what already failed.

## How it works

**1. Work as usual.** Open Claude Code and build something. After a while the chat is long, slow to steer, and close to its limit.

**2. Save it.** In that same chat, type:

```
/wordkept save login-page
```

wordkept stores the whole conversation in your project's `.wordkept/` folder. The AI adds short notes: the goal, what's done, what's next, what was decided and what failed.

**3. Open a new chat.** In Claude Code, Copilot or OpenCode, in the same project folder. It starts empty, so it has all its room free.

**4. Resume.** In the new chat, type:

```
/wordkept resume login-page
```

The new chat reads a short brief, up to about 6,000 tokens, instead of the whole old conversation. It knows where you left off, and nearly all of its space is free for new work.

**5. Need an old detail?** The AI searches the saved conversation and opens just that part. Nothing has to be loaded "just in case".

```mermaid
flowchart LR
  A["Long chat<br>in Claude Code"] -- "/wordkept save" --> S[(".wordkept/<br>full conversation + notes")]
  S -- "/wordkept resume<br>short brief" --> B["New chat<br>in any of the three tools"]
  B -. "looks up old details<br>when needed" .-> S
```

When the new chat fills up, save it and do the same again. Each save builds on the last, so your feedback from the first chat is still there in the fifth.

## Compaction forgets. wordkept doesn't.

**Every word you said, in less than half the tokens.**

When a chat fills up, your AI tool compacts it into a summary. Summaries reword things and drop things, and valuable feedback can go with them. wordkept keeps every message you typed, so it can always be brought back.

We measured it on one real Claude Code session, at the moment it compacted (about 121,000 tokens in):

| | Compaction summary | wordkept brief |
|---|---:|---:|
| **Tokens** | 3,461 | **1,554** (less than half) |
| **Your messages kept word for word** | 8 of 15 | **15 of 15** |
| **Your feedback kept word for word** | 3 of 9 | **9 of 9** |

By the end, that session held about 484,000 tokens. wordkept resumes it with a brief of **5,958**. 64 of the 70 messages fit in it word for word. The other six were shortened in the brief, starting with the longest, and all 70 stay saved in full.

<details>
<summary>How we measured, and what this doesn't show</summary>

- It's one session, not an average. Yours will differ.
- Token counts are estimates, made the same way for both columns.
- "Word for word" is strict. A summary can drop your wording and still keep the point.
- "Feedback" means messages wordkept marks with ★, which it does by looking for words like "never" or "I prefer".
- The two aren't the same thing. The compaction summary also described files and errors in more detail. The wordkept brief here is an automatic save, without the notes the AI adds when you run `/wordkept save`. Those notes make it longer.
- **The saving applies when you resume in a new chat.** If you stay in the same chat, wordkept adds a shorter brief (1,187 tokens here) on top of the compaction summary. You use more tokens, and get your exact words back.

Try it on your own compacted chat. It prints counts only:

```bash
npx github:MonkeyKingDev/wordkept benchmark ~/.claude/projects/<project>/<chat>.jsonl
```

</details>

## Get started

You need [Node.js](https://nodejs.org) 18 or newer, and at least one of Claude Code, GitHub Copilot CLI or OpenCode.

```bash
npx github:MonkeyKingDev/wordkept setup
```

That's the whole install. It finds your tools, shows what it will change, and asks first. You do it once per computer. Run the same command again to update.

<details>
<summary>Only use Claude Code? Install it from inside the chat</summary>

```
/plugin marketplace add MonkeyKingDev/wordkept
/plugin install wordkept@wordkept
```

</details>

Restart your AI tool, open a project, and type:

```
/wordkept save my-first-session
```

Now open a different tool in the same folder and type `/wordkept resume my-first-session`.

## What you get

- **Switch tools mid-task.** Save in any of the three, resume in any other, then go back again.
- **Survive compaction.** wordkept saves before the chat is compacted, then hands your exact words back to the AI.
- **Stop worrying about saving.** After a project's first save, its chats are saved automatically.
- **Find anything.** `/wordkept search webhook` looks through every message, command and output you've saved.
- **Go back.** Every session has versions. Continue one from two places and it branches, so nothing is overwritten.
- **Know what moved.** If files changed since the save, the AI is told to read them again.

## Is my data safe?

- **It stays on your computer.** wordkept has no server and sends nothing anywhere. The AI tool you resume in does send what it reads to its own provider, as always.
- **It stays out of git.** Saved chats are ignored by default.
- **Common secrets are removed** before saving: API keys, tokens, passwords. No filter catches everything, so treat `.wordkept/` as private.
- **Other people's sessions aren't trusted.** Each save is signed on your computer. If a downloaded project comes with saved sessions, the AI is warned that they aren't your words.

## Honest limits

wordkept is young. Here's what to expect today:

- Saving and resuming is tested between all three tools, in every direction, on Linux with a scripted stand-in for the AI model. Windows is untested.
- The new session gets the same facts, not the same personality. A different model may still work differently.
- Logins, permissions, images and running servers don't carry over.

Something didn't carry over that should have? [Open an issue](https://github.com/MonkeyKingDev/wordkept/issues) and say what you had to explain twice. That's the bug this project exists to fix.

## Learn more

[Every command, option and limit](docs/REFERENCE.md)

## Contributing

The most useful contribution is support for another tool. Each one needs a reader that turns its chats into the shared format: see [`runtime/adapters.mjs`](runtime/adapters.mjs). It's plain JavaScript with nothing to install.

```bash
npm test
```

## License

[MIT](LICENSE)

---

**If you've ever typed "as I said earlier" to an AI, give wordkept a ⭐ so the next person finds it.**
