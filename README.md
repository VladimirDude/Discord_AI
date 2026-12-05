# Discord nMarkov + GenAI Meme Bot

A production-minded Discord bot that learns an **order-2 trigram Markov chain** from server chat and generates grammatical sentences, then renders them as classic **Impact-style memes** with `@napi-rs/canvas`.

## Features

- **Grammatical order-2 Markov brain** stored in SQLite (`./data/brain.db`).
  - Learns per `guild_id` from a `messages` table.
  - Uses explicit `__START__` sentence-opening bigrams and `__END__` boundaries so sentences start naturally and finish with punctuation instead of cutting off.
  - Optional `seed` word support in `/generate`.
  - Strips URLs, mentions, channel links, custom emojis, and code before learning.
- **Strict admin channel allowlist** (`allowed_channels` table).
  - `/learn` requires `Administrator` both in the command builder and at runtime.
  - `/learn` authorizes the current channel and imports up to the last 500 human messages.
  - `/unlearn` revokes the current channel.
  - The bot **only** learns, replies randomly, answers mentions, and runs `/generate` or `/meme` inside allowed channels. Everywhere else it stays silent.
- **Meme generator** (`src/meme.js`).
  - Saves image attachments, embed images, and image URLs posted in allowed channels (`media` table).
  - `/meme` uses a random learned image, optionally a mentioned user's avatar, or a member avatar fallback.
  - White Impact text with a crisp black outline and automatic wrapping.
- **Admin controls**.
  - `/chance <0-25>` sets the random reply chance (default `3%`).
  - `/stats` shows learned messages, vocabulary size, authorized channels, media count, and current reply chance.

## Requirements

- Node.js 22+ (uses global `fetch`; `better-sqlite3` v13 requires Node 22+)
- A Discord application with a bot token
- Privileged gateway intents enabled in the Discord Developer Portal:
  - **Message Content Intent**
  - **Server Members Intent**

## Setup

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```env
DISCORD_TOKEN=your-bot-token
CLIENT_ID=your-application-client-id
```

Invite the bot with the `bot` and `applications.commands` scopes. It needs at least:

- Read Messages / View Channels
- Send Messages
- Add Reactions (optional)
- Read Message History
- Attach Files

Then start it:

```bash
npm start
```

Global slash commands can take a few minutes to appear the first time.

## Commands

| Command | Who | Description |
| --- | --- | --- |
| `/learn` | Administrator | Authorizes the current channel and learns the last 500 human messages. |
| `/unlearn` | Administrator | Removes the current channel from the allowlist. |
| `/generate [seed] [begin]` | Allowed channels | Generates a grammatical Markov sentence, optionally seeded or started with a phrase. |
| `/event <emotion> [begin]` | Allowed channels | Generates one message matching a mood, blended with server vocabulary. |
| `/meme [user]` | Allowed channels | Renders an Impact meme using the server brain and media/user avatar. |
| `/vs <user1> <user2>` | Allowed channels | Renders a Discord-style chat screenshot of a generated argument. |
| `/poll` | Allowed channels | Posts a native Discord poll with two Markov-generated answers. |
| `/gif [seed]` | Allowed channels | Sends a learned GIF (`.gif` only) with a Markov caption. |
| `/chance <percent>` | Administrator | Sets random reply chance from `0%` to `25%` (default `3%`). |
| `/stats` | Everyone | Shows brain and allowlist statistics. |

## How the Markov model works

Learning tokenizes each sentence (lowercased, noise removed) and pads it as:

```
__START__ __START__ word1 word2 ... wordN __END__
```

Every consecutive bigram maps to its following token, producing true order-2 transitions. Generation starts at `__START__ __START__` (or a bigram containing the seed word), walks weighted transitions, and stops at `__END__` or after a sensible word limit. A terminal period is added only when needed, so replies never trail off.

## Data

SQLite database: `./data/brain.db` (created automatically).

Tables:
 
- `messages` — learned chat per guild/channel/author
- `allowed_channels` — strict channel allowlist
- `media` — learned image URLs
- `guild_settings` — per-guild random reply chance

Set `BRAIN_DB_PATH` to override the database location.

## Syntax check

```bash
npm run check
# or
node --check src/index.js && node --check src/brain.js && node --check src/meme.js
```
