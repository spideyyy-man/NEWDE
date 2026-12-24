# Agent board

The agent board sorts your chats by what they need next. Open **Agent board** in the
sidebar, or run **Open agent board** from the command palette.

- **Needs you**: the agent asks something, wants permission, has a plan to approve,
  or failed.
- **Working**: the agent is running, or waits for work it started.
- **Ready to review**: the agent finished. Open the chat to check the result, then
  choose **Mark done**.
- **Done**: chats you finished with. **Reopen** moves one back.

Chats move between the columns by themselves. Snoozed and archived chats, and chats
that never ran, are not shown. **Mark done** is the same as settling a chat in the
[sidebar](./thread-sidebar.md).

## See proof that it works

When an agent finishes work that changed files, the end of the chat shows **Proof of
work**. **Show me it works** asks the agent to try the result and reply with
screenshots, which then appear there. Asking counts as a normal message, so it uses
your plan with that provider.
