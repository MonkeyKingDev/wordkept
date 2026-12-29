---
name: wordkept-search
description: Search everything said and done in saved sessions.
argument-hint: "<words>"
disable-model-invocation: true
---

Words: $ARGUMENTS

Call `wordkept_search`, then `wordkept_open` for the full messages that matter. Answer from them, with their IDs.

Use the wordkept MCP tools, finding them with tool search if needed. If they are not available, use the commands given with the user's message, and don't inspect wordkept's own code.
