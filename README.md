# ISD.utils

A Discord utility bot for the Internal Security Department community.

## Features

- `/ping` checks bot connectivity.
- `/config suggestions-channel` selects the suggestions channel.
- `/config top-suggestions-channel` selects the popular-suggestions destination.
- `/config top-suggestions enabled:true|false` enables or disables automatic posting.
- Suggestions are automatically registered and receive Upvote / Downvote reactions.
- At 15 upvotes, a suggestion is posted once in the configured popular-suggestions channel.
- At 10 downvotes, the original suggestion is deleted and removed from the database.
- `/infprosetup infraction perms|channel` configures infraction permissions and destination.
- `/infprosetup promotion perms|channel` configures promotion permissions and destination.
- `/infprosetup record perms` configures who can look up records.
- `/infraction` and `/promotion` create records and store both the target and issuing member.
- `/record user:<member>` privately displays that member's recent records.
- `/appeal` is available in the bot DM and opens a private moderator-only appeal channel.
- Appeal applicants can continue the conversation through DMs; moderator replies are relayed back to the applicant.
- Moderators can approve or deny an appeal with buttons; the appeal channel is deleted after a decision while the record remains in SQLite.
- Users can submit one appeal every 7 days.
- `/appealsetup role` and `/appealsetup category` configure the moderator role and appeal category.
- Records are visible in lookup for 14 days, retained in the database until day 20, then deleted.
- SQLite data is stored in `data/isd.sqlite`.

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
7. Configure channels and roles using `/config` and `/infprosetup`.

The bot needs permission to view channels, read message history, add reactions, send messages, embed links, and manage channels in the appeal category. Enable the **Direct Messages** gateway intent in code (already included) and configure `/appealsetup role` and `/appealsetup category` in the server. Keep your bot token private.
