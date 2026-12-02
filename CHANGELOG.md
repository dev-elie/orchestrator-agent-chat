# Changelog

## Unreleased

## 0.2.3

- `ask` lets the host ask on the person's behalf, such as a button on its page: a new `id` opens the popup on the
  chat and sends `text`, in a new chat with `newChat`. A new chat's question waits until that chat is on screen,
  and a reply in progress is waited out. The same `id` is asked once, across renders and remounts.
- `actions` offers the host's lines as chips above the input; a click sends one into the chat on screen. They
  are disabled while a reply is on its way or a form waits for an answer, which a message would end.
- `WfoChatAsk` and `WfoChatAction` are exported for both.
- The package has tests: `npm test` (Vitest, jsdom), part of `npm run check`.

## 0.2.2

- An export downloads: the step's button fetches the chat's export from the agent, as the person asking, and
  saves the CSV file. The reference used to be a link to core's own path, which no page could follow.

## 0.2.1

- No change to the package. The first version published by CI, through npm's trusted publishing.

## 0.2.0

- `colors` hands the popup a host's own theme, for the mode `theme` names: each colour given wins over the
  popup's own, in light and dark alike. The WFO UI passes EUI's theme through it.
- The theme follows the WFO UI: its colours in light and dark, Inter, and its 4px corners on controls and
  cards. `--color-wfo-accent-text` is new, for words and icons in the accent.
- The popup wears the Workflow Orchestrator logo, in its header, its empty chats list and its launcher, and
  the launcher is a speech bubble.
- The popup renders in a shadow root and carries its stylesheet: a page's own styles no longer reach it, and
  there is no `style.css` to import. A page retunes it on `.wfo-chat-host` instead of `:root`.
- Moved out of orchestrator-agent's `demos/web` into this repository; the demo page stays there and
  installs this package.
- First version: the popup with its chats list, the transcript with the agent's steps and artifacts, charts
  drawn from the agent's chart data, and workflow forms as AG-UI interrupts.
