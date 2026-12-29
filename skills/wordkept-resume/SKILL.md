---
name: wordkept-resume
description: Resume a saved work session from any AI tool. With no name, resumes the newest.
argument-hint: "[name, or part of it]"
disable-model-invocation: true
---

Name: $ARGUMENTS

Call `wordkept_resume` with that name. With no name, leave it out to load the newest. Follow the user's saved preferences as if they had just said them. If the brief says files changed, read those files again. Never ask the user for something the save may hold: use `wordkept_search` first.

Use the wordkept MCP tools, finding them with tool search if needed. If they are not available, use the commands given with the user's message, and don't inspect wordkept's own code.
