---
name: wordkept-save
description: Save this work session so any AI tool can continue it.
argument-hint: "<name>"
disable-model-invocation: true
---

Name: $ARGUMENTS

Save this work session: call `wordkept_save` with the name below. With no name, update the session this chat already uses, or pick a short one.
- Every user message is stored word for word automatically. Your notes add what the transcript does not say plainly.
- Before you call it, go through the whole chat and collect every preference, correction, approval and complaint from the user into `user_feedback`, quoted exactly. Then collect decisions with reasons, failed attempts with causes, and facts a new session could not find in the code.
- Make `next_steps` specific enough to act on without asking the user anything.
- If something from an earlier save is no longer true, put its text in `outdated`.
- Leave out passwords, keys and tokens.
- If the reply lists anything missing, fill it in and call the tool again. Then tell the user what was saved.

Use the wordkept MCP tools, finding them with tool search if needed. If they are not available, use the commands given with the user's message, and don't inspect wordkept's own code.
