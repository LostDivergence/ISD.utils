# ISD.utils

A Discord utility and personnel-management bot for Foundation Special Operations.

## Project status

The current implementation and the agreed next direction are documented separately:
- See [PROJECT_SPEC.md](PROJECT_SPEC.md) for the current agreed feature requirements and unresolved implementation decisions.
- The project specification is not a claim that all listed features have already been implemented.

## Core direction

- Personnel records: infractions, promotions, demotions, and record cancellation.
- Deployment management: create deployments, manage participants in a dedicated thread, and automatically retain deployment records.
- SQLite persistence in `data/isd.sqlite`.

Appeal, Welcome, and Suggestions are not part of the intended feature set and are marked for removal from the implementation.

## Requirements

- Node.js 20+
- A Discord application and bot

## Setup

1. Run `npm.cmd install` in Windows PowerShell.
2. Copy `.env.example` to `.env` and fill in the values.
3. Enable the gateway intents required by the enabled features in the Discord Developer Portal.
4. Invite the bot with `bot` and `applications.commands` scopes.
5. Run `npm.cmd run deploy-commands`.
6. Run `npm.cmd start`.

Keep your bot token private.
