# ISD.utils

A Discord utility bot for the Internal Security Department community.

## Current foundation

- `/ping` checks bot connectivity.
- `/config suggestions-channel` selects the channel monitored for suggestions.\n- `/infprosetup infraction role:<role>` sets the role authorized to issue infractions.\n- `/infprosetup promotion role:<role>` sets the role authorized to issue promotions.\n- Only members with Manage Server permission can change these role settings.
- Messages posted in that channel are automatically registered as suggestions.
- The bot reacts with the application's Upvote and Downvote emojis.
- Votes and suggestions are stored in SQLite.
- `/topsuggestions` displays the ten highest-scoring suggestions.
- Suggestion edits and deletions are reflected in the database.

## Requirements

- Node.js 20+
- A Discord application and bot

## Setup

1. Run `npm install`.
2. Copy `.env.example` to `.env` and fill in the values.
3. Enable **Message Content Intent** in the Discord Developer Portal.
4. Invite the bot with `bot` and `applications.commands` scopes.
5. Run `npm run deploy-commands`.
6. Run `npm start`.
7. Use `/config suggestions-channel` to select the suggestions channel.

The bot needs permission to view the channel, read message history, add reactions, and send messages. Keep your bot token private.

Application emoji IDs are configured in `src/index.js`. The SQLite database is created automatically in `data/isd.sqlite`.

The infraction and promotion authorization roles are stored per server in SQLite. The actual `/infraction` and `/promotion` record-creation commands are not implemented yet. Deployment management, general records, welcome messages, and Starboard are also not implemented yet.
