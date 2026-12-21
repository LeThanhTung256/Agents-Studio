# AgentsStudio

**A desktop workspace for running your Claude Code agents as a team.**

AgentsStudio opens any folder that defines [Claude Code subagents](https://code.claude.com/docs/en/sub-agents) (`.claude/agents/*.md`), called a *studio*, and presents them as a staff directory. You can chat with one agent or a group, hold meetings that end in written minutes, assign tasks, and let several agents work on the project at the same time. Every tool call that needs your approval goes to a single approval inbox.

[![Latest release](https://img.shields.io/github/v/release/LeThanhTung256/Agents-Studio?label=download)](https://github.com/LeThanhTung256/Agents-Studio/releases/latest)
![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)

---

## Features

- **Team directory.** Agents are grouped into departments. Each agent has a profile with an AI-written summary, and you can set a model and effort level per agent.
- **Conversations.** Chat one-to-one, in groups, or with a whole department. Only the agent you `@mention` replies, and replies are short by default.
- **Meetings.** The host invites the people it needs, then closes the meeting with minutes: decisions, action items and open questions.
- **Tasks.** Turn an action item into a task. The task runs in its own working session and its status is read from the agent's report.
- **One studio, many projects.** Link existing code folders anywhere on disk, or create new ones, and use the same agents and skills on all of them without copying `.claude`. Switch with the tabs or ⌘1–9. Each project has its own chats, tasks and agent memory; the memory is stored in the studio folder (`.claude/project-memory/`, git-ignored). A project's own `.claude` (agents, skills, hooks) can be added on top of the studio's, per project, off by default.
- **Parallel work.** Agents can work in the project at the same time. Each file is locked while an agent edits it, or each conversation can work in its own isolated git worktree that you merge back when ready.
- **Manager bot.** Describe the change in plain language and the bot creates agents, reorganizes departments, and sets up conversations or meeting rooms.
- **Cost visibility.** Token usage and cost are shown per message and per conversation, along with your 5-hour and weekly plan limits.
- **Approval inbox.** Review tool calls before they run, or set the app to auto-approve file edits or all actions.

## Download

Download the installer for your platform from the **[latest release](https://github.com/LeThanhTung256/Agents-Studio/releases/latest)**:

| Platform | File |
|---|---|
| macOS, Apple Silicon (M1 and later) | `AgentsStudio-<version>-arm64.dmg` |
| macOS, Intel | `AgentsStudio-<version>.dmg` |
| Windows 10/11 (x64) | `AgentsStudio-Setup-<version>.exe` |

### Requirements

- A Claude subscription (Pro or Max) or a Claude API account.
- Claude Code 2.1.326 or newer, signed in on the same machine. Install [Claude Code](https://claude.com/claude-code), run `claude`, then run `/login`. AgentsStudio runs that installation and uses its sign-in (Claude Code is not bundled in the app); it does not ask for your credentials itself.

### First launch

The builds are not code-signed yet, so your operating system will warn you the first time you open the app.

- **macOS:** open the app once and dismiss the warning. Then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to AgentsStudio. You only need to do this once. If macOS reports that the app is *damaged* (builds up to 0.1.3), run:
  ```bash
  xattr -cr /Applications/AgentsStudio.app
  ```
- **Windows:** when SmartScreen appears, click **More info**, then **Run anyway**.

## Getting started

> The interface is currently in Vietnamese. English labels are shown below next to the original text.

1. Launch AgentsStudio and open a studio: a folder that contains `.claude/agents/`.
2. Browse the **Nhân sự** (People) tab. Click **💬 Nhắn tin cả phòng** (Message department) under a department, or open an agent's profile and start a direct message.
3. Open **🤖 Bot quản lý** (Manager bot) and describe the setup you want, for example *"Create a meeting room on combat design with the game designer and QA lead."*

## Building from source

The application lives in [`app/`](app/). It is built with Electron, React and Vite, and uses a Node server that runs agents through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview).

```bash
cd app
npm install
npm run dev      # run in development mode
npm test         # run the test suite
npm run dist     # build an installer for the current platform into app/release/
```

Releases are built by GitHub Actions. Pushing a `v*` tag that matches the `version` in `app/package.json` builds the macOS (arm64 and x64) and Windows installers and attaches them to a draft release. See [`.github/workflows/release.yml`](.github/workflows/release.yml).

## Notes

- AgentsStudio stores its data (conversations, settings, sessions) in the operating system's application data folder. Agent memory for linked projects is kept in the studio folder, under `.claude/project-memory/`. It never modifies your studio's agent files, except when you ask the manager bot to create a new agent or delete one from its profile.
- The installers bundle the Claude Agent SDK, which is subject to Anthropic's [legal agreements](https://code.claude.com/docs/en/legal-and-compliance).
- Windows support is new and has had limited testing. Please [open an issue](https://github.com/LeThanhTung256/Agents-Studio/issues) if something does not work.
