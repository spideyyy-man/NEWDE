# Apps

Open **Apps** under **More** in the sidebar to let your agents work in services such as Figma, Notion or Linear.
Adding an app gives it to every connected agent that supports it: Claude, Codex, Cursor, Grok, Kiro
and OpenCode.

## The built-in browser

Every agent already has a browser, driven by Playwright, to open pages, click, type and take
screenshots. There is nothing to add: ask an agent to look at a page. Its options are in
**Settings → Browser**.

## Add an app

Select **Add** next to a popular app. For any other app, enter a name and its MCP link, which starts
with `https://`. Agents share what they read with the apps you add, so only add ones you trust.

If an agent already has an app with the same name, that one is left alone.

## Sign in

Each agent signs in on its own. Start a new chat and ask for something in the app.

- **Claude and Codex** show a **Sign in** button in the chat.
- **Cursor** needs `agent mcp login <app>` in a terminal.
- **OpenCode** needs `opencode mcp auth <app>` in a terminal.
- **Grok** and **Kiro** sign in from their own terminal: type `/mcps` in Grok or `/mcp` in Kiro.

Chats that are already open need **Restart agent session** before they see a new app.

Figma only lets in agents it has approved, such as Claude and Codex.

## Apps that need more setup

Slack, GitHub and Asana only accept agents that are registered with them, so a link is not enough.
Use the agent's own plugin or setup for those.

## Remove an app

**Your apps** lists the apps your agents have. **Remove** takes one away from all of them. An app you
set up yourself with a key or other options is not listed and never changed.

An agent you connect later does not get the apps you added before. Add them again and only the new
agent gets them.
