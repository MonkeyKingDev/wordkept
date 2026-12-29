---
name: wordkept
description: Save this work session or resume one from any AI tool (Claude Code, Cowork, Copilot, OpenCode). Use for "save this session", "continue where I left off", "resume checkout-work", or when the user refers to earlier work, decisions or feedback that this chat does not contain.
argument-hint: "save <name> | resume <name> | search <words> | history [name]"
---

# wordkept

Request: $ARGUMENTS

Use the wordkept MCP tools, finding them with tool search if needed. If they are not available, use the commands given with the user's message, and don't inspect wordkept's own code.

**save <name>**: call `wordkept_save`.
- Every user message is stored word for word automatically. Your notes add what the transcript does not say plainly.
- Before you call it, go through the whole chat and collect every preference, correction, approval and complaint from the user into `user_feedback`, quoted exactly. Then collect decisions with reasons, failed attempts with causes, and facts a new session could not find in the code.
- Make `next_steps` specific enough to act on without asking the user anything.
- If something from an earlier save is no longer true, put its text in `outdated`.
- Leave out passwords, keys and tokens.
- If the reply lists anything missing, fill it in and call the tool again. Then tell the user what was saved.

**resume [name]**: call `wordkept_resume`. Follow the user's saved preferences as if they had just said them. If the brief says files changed, read those files again. Never ask the user for something the save may hold: use `wordkept_search` first.

**search <words>**: call `wordkept_search`, then `wordkept_open` for the full message.

**history [name]**: call `wordkept_history`.

With no request, show the history and offer to save or resume.
