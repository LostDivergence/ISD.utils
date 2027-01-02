# ISD.utils Project Specification

This document records the agreed direction for ISD.utils. It is a specification, not a claim that every item is already implemented.

## Project direction

- Discord utility and personnel-management bot for Foundation Special Operations.
- Keep the bot focused on useful management functions.
- Remove the Appeal, Welcome, and Suggestions systems from the intended feature set.
- Keep `src/deploy-commands.js`; it must register only the commands that remain enabled.
- Keep SQLite persistence in `data/isd.sqlite`.

## Retained personnel functions

### Infractions
- `/infraction`: create an infraction record for a member.
- Use the configured permission role and posting channel.
- Optional role removal remains supported where applicable.
- `/demotion`: remove the current rank role and grant the lower rank role, then create an infraction-type record.
- `/recordcancel`: cancel an incorrect record without automatically undoing role changes.

### Promotions
- `/promotion`: grant the selected promotion role and create a record.
- Use the configured permission role and posting channel.
- Promotion announcement embed:
  - Title/heading: Promotion Notice
  - Personnel: target member mention
  - Previous Rank: previous rank (if supplied/known)
  - New Rank: granted role
  - Reason: promotion reason
  - Signed: command invoker mention
  - Date: Discord timestamp mention
- Use a Discord timestamp such as `<t:UNIX_SECONDS:F>` for display. Store the Unix timestamp value in SQLite, not the formatted mention string.

### Records
- `/record`: privately display a member's recent records.
- Store event timestamps as Unix seconds where practical.
- Render dates using Discord timestamp syntax (for example, `<t:1234567890:F>`) so each viewer sees their local timezone.
- Existing retention policy currently documented in the code is 14 days visible and 20 days stored; review before changing it.

## Deployment system

### `/deploy`
Create a deployment directly; no `create` subcommand.

Required options:
- `operation`: operation name.
- `server`: free-text server name entered by the command user.
- `time`: planned start date/time.

Optional option:
- `role`: Discord role required to join. If omitted, anyone in the server may join.

Behavior:
- Post the deployment announcement in the configured deployment channel.
- Automatically create a dedicated thread for that deployment.
- Mention the configured default ping role when creating the deployment.
- Show the command invoker as **Started by**.
- Show server, operation, start time, optional required role, status, and participant count.
- Include **Join**, **Leave**, **Participants**, and **End Deployment** buttons.
- Join must enforce the optional required role when one is configured.
- Keep the participant list and deployment state in SQLite.

### `/depsetup`
Deployment configuration subcommands:
- `channel`: set the fixed channel where deployment announcements are posted.
- `permission`: configure the role(s) allowed to run `/deploy` and end deployments.
- `ping`: set the default role mentioned in deployment announcements.
- `view`: display the current deployment configuration.
- `reset`: reset deployment settings; use a confirmation step.

### Ending a deployment
- The **End Deployment** button is available to members with a role configured through `/depsetup permission`, not only the deployment creator.
- Require a confirmation step.
- On confirmation, mark the deployment as ended, record the end time and the member who ended it, and lock/archive its thread.
- Save a deployment record automatically.

### Deployment records
Store enough information to audit the deployment:
- deployment ID and guild ID
- operation and server
- creator / Started by
- planned start timestamp
- final participant list
- status
- end timestamp
- thread and announcement message IDs
- member who ended the deployment

## AFK
- AFK members should be identifiable with an `[AFK]` prefix in the relevant user display/name output.
- Exact command and return behavior still needs to be specified before implementation.

## Implementation notes / decisions still needed
- Discord slash commands do not provide a native date-time picker. The `/deploy time` option needs a defined text format (recommended ISO 8601) or a Unix timestamp input.
- Confirm whether deployment end statuses should be `Completed`, `Cancelled`, or a single `Ended` status.
- Define the exact source/format for Previous Rank in promotion embeds if it cannot be inferred from role changes.
- Define whether `/depsetup permission` supports one role or multiple roles.
- Define AFK command behavior and expiry/clear rules.
