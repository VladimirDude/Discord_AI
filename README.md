<div align="center">

# DOMAIN

### your server, but it talks back.

A Discord bot that learns how your server talks and turns it into<br>
memes, questionable sentences, comics, games and absolute nonsense.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-9370DB?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Discord.js](https://img.shields.io/badge/Discord.js-v14-5865F2?style=for-the-badge&logo=discord&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Storage-9370DB?style=for-the-badge&logo=sqlite&logoColor=white)
![Canvas](https://img.shields.io/badge/Canvas-Native_Rendering-5865F2?style=for-the-badge)

![Commands](https://img.shields.io/badge/Commands-23-9370DB?style=flat-square)
![Model](https://img.shields.io/badge/Model-Order--2_Markov-9370DB?style=flat-square)
![Hosting](https://img.shields.io/badge/Hosting-Self--hosted-9370DB?style=flat-square)

[Features](#-what-can-it-do) · [Quick start](#quick-start) · [Commands](#commands) · [Architecture](#architecture) · [Data & privacy](#data--privacy)

</div>

---

## What is Domain?

Ever wondered what would happen if your entire Discord server became a bot? That’s Domain. Give it a channel to learn from and it starts picking up your server’s vocabulary, inside jokes and wonderfully questionable grammar. It can make memes, generate arguments, write verses and occasionally say something that actually makes sense.

No OpenAI API key, no LLM subscription. Just Markov chains, SQLite and whatever your server has been saying. Every server gets its own brain.

## ✦ What can it do?

| | Feature | Description |
| :---: | :--- | :--- |
| 🧠 | **Server-trained brain** | Learns how your server talks, down to individual members’ vocabulary. |
| 🎨 | **Native image rendering** | Makes Impact memes, quote cards, fake arguments, comics and more. |
| 🎮 | **Interactive games** | Think you know your friends? Guess who actually said a quote. |
| 🎵 | **Creative generation** | Make it angry, confused, write a verse or respond to the current conversation. |
| 🎞️ | **Media library** | Remembers image and GIF links for future meme material. |
| 💬 | **Automatic interaction** | Talks back when pinged and occasionally joins in unprompted. |
| 🌐 | **Unicode rendering** | Bundled Armenian and symbol fallback fonts, with emoji image rendering. |
| ⚙️ | **Two command interfaces** | Slash commands and `d.` prefix commands. |
| 🔒 | **Channel-level controls** | Choose where it learns, how often it speaks and when to reset its brain. |
| 💾 | **Persistent storage** | SQLite-backed messages, media, emojis and settings. |

## Quick start

### 01 — What you need

- Node.js **22 or newer** and npm
- A Discord application with a bot token
- Permission to add the bot to a server

### 02 — Grab the code

```bash
git clone https://github.com/VladimirDude/Discord_AI.git
cd Discord_AI
npm install
cp .env.example .env
```

### 03 — Give it a token

Open `.env` and fill these in:

```dotenv
DISCORD_TOKEN=your_bot_token
CLIENT_ID=your_application_id
```

`DISCORD_TOKEN` is required at runtime. The example configuration also includes `CLIENT_ID`; current command registration uses the logged-in bot's ID.

> [!IMPORTANT]
> Keep your bot token private. Never commit a populated `.env` file.

In the [Discord Developer Portal](https://discord.com/developers/applications), enable **Message Content Intent** and **Server Members Intent**. Invite the bot with the `bot` and `applications.commands` scopes.

Grant the bot View Channels, Send Messages, Read Message History, Attach Files, Embed Links and Add Reactions as needed for its features. Poll creation also requires permission to send polls.

### 04 — Bring it to life

```bash
npm start
```

Domain registers slash commands per guild at startup and when joining a new guild.

### 05 — Give it a brain

In a channel you want Domain to learn from, run:

```text
/learn count:2500
```

That’s it. Try `/generate`, `/meme`, or just type `d.` to see what else it can do.

## Commands

23 ways to make your server a little more chaotic.

All 23 slash commands have `d.` prefix counterparts. Member commands require an authorized channel. Square brackets indicate optional arguments; angle brackets indicate required arguments.

### 🧠 Text & creativity

| Command | Description |
| :--- | :--- |
| `/generate [seed] [begin]` | Generate text with an optional seed word or opening phrase. |
| `/event <emotion> [begin]` | Generate a mood-based message. |
| `/song [seed]` | Generate a four-line verse using an AABB rhyme scheme. |
| `/context` | Use recent channel conversation to guide a generated reply. |
| `/impersonate <user> [seed]` | Generate a synthetic message based on a member's learned vocabulary. |
| `/roast <user>` | Generate a humorous one-liner directed at a member. |
| `/8ball <question>` | Ask the brain a question and receive a generated response with a verdict. |

Available event moods: `angry`, `sad`, `hyped`, `confused`, `toxic`.

### 🎨 Images & media

| Command | Description |
| :--- | :--- |
| `/meme [user]` | Create an Impact-style meme using learned media or an avatar. |
| `/quote [user]` | Render a dark Discord-style quote card. |
| `/demotivate [user]` | Create a classic demotivational poster. |
| `/vs <user1> <user2>` | Render a fictional four-message argument between two members. |
| `/comic` | Generate a two-panel comic as a PNG. |
| `/wrapped` | Render a server brain leaderboard card. |
| `/gif [seed]` | Send a learned GIF with a generated caption. |

### 🎮 Games & utilities

| Command | Description |
| :--- | :--- |
| `/guesswho` | Guess who authored a learned quote in a 45-second button-based game. |
| `/poll` | Create a native Discord poll with two generated answers and a 24-hour duration. |
| `/stats` | View vocabulary, learned content, authorized channels and probabilities. |
| `/help` | Display the command reference. |

### 🛡️ Administration

| Command | Description |
| :--- | :--- |
| `/learn [count]` | Authorize the current channel and import 100–5,000 recent messages (default: 2,500). |
| `/unlearn` | Revoke authorization for the current channel. |
| `/chance <percent>` | Set random reply probability (0–25%; default: 3%). |
| `/reactchance <percent>` | Set random reaction probability (0–50%; default: 3%). |
| `/wipe` | Delete learned server content while retaining authorized channels and settings. |

<details>
<summary><b>Prefix command examples</b></summary>

```text
d.
d.generate when the
d.generate seed:linux
d.event confused
d.song linux
d.meme
d.guesswho
d.wrapped
d.8ball are we cooked?
d.learn 2500
d.chance 5
d.reactchance 10
```

Prefix argument parsing differs from slash command options. Use slash commands when you need separate named arguments.

</details>

## Architecture

For the nerds (hi). Here’s what happens between someone sending a message and Domain replying.

```mermaid
flowchart TD
    A[Discord messages] --> B{Authorized channel?}
    B -->|No| C[Ignore ordinary messages]
    B -->|Yes| D[Text and media ingestion]
    D --> E[(SQLite)]
    E --> F[Markov brain]
    F --> G[Generated text]
    E --> H[Media and statistics]
    G --> I[Native Canvas renderer]
    H --> I
    G --> J[Discord response]
    I --> J
```

### How does the brain actually work?

Domain builds weighted transitions from pairs of consecutive tokens to their possible successors. Sentence boundaries are represented by special start and end tokens:

```text
__START__ __START__ the server speaks __END__
```

| Token pair | Next token |
| :--- | :--- |
| `__START__ __START__` | `the` |
| `__START__ the` | `server` |
| `the server` | `speaks` |
| `server speaks` | `__END__` |

Generation walks these transitions, with first-order fallback and optional seed or opening phrase support. Author-specific models, emotion scoring, rhyme heuristics and topic extraction power additional commands. Output checks attempt to reduce repetition and verbatim reuse, but novelty and grammatical correctness are not guaranteed.

### Automatic interaction

Domain learns from human messages in authorized channels, can reply when mentioned, and can randomly reply or react according to guild settings. Random replies have an eight-second per-channel cooldown. Prefix commands are excluded from ordinary text learning.

### Project structure

```text
Discord_AI/
├── assets/
│   └── fonts/          # Bundled fallback fonts
├── src/
│   ├── index.js        # Discord client, commands and events
│   ├── brain.js        # SQLite, learning and generation
│   └── meme.js         # Canvas rendering and emoji handling
├── data/               # Runtime database (created automatically)
├── .env.example
├── package.json
└── README.md
```

## Data & privacy

A bot that learns from chat should be clear about what it remembers.

Domain stores learned content locally in SQLite at `./data/brain.db` by default. Override the location with `BRAIN_DB_PATH`.

| Data | Purpose |
| :--- | :--- |
| Messages and associated IDs | Server and author-specific generation, quote games and statistics. |
| Image and GIF URLs | Media reuse and rendering. |
| Emojis | Learned reactions and statistics. |
| Channel allowlist | Controls where ordinary learning and member commands operate. |
| Guild settings | Stores reply and reaction probabilities. |

> [!WARNING]
> `/unlearn` stops future learning in a channel; it is not a deletion command. `/wipe` deletes learned messages, media, GIFs and emojis for the server, but preserves its allowlist and settings. Authorized channels can therefore begin accumulating data again.

Inform members before enabling learning. Learned quotes may reproduce actual messages, while generated arguments and impersonations are synthetic and should not be presented as authentic statements. Media rendering and GIF resolution may contact external image or GIF hosts.

## Hacking on Domain

Changed something? Check that the JavaScript still parses:

```bash
npm run check
```

This checks the three main source files for syntax errors; it is not an integration test.

| Technology | Role |
| :--- | :--- |
| [Node.js](https://nodejs.org/) | JavaScript runtime |
| [discord.js](https://discord.js.org/) | Discord gateway and API |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | Persistent database |
| [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) | Native image generation |
| [dotenv](https://github.com/motdotla/dotenv) | Environment configuration |

---

<div align="center">

**D O M A I N**

*no thoughts, just weighted probabilities.*

[Source code](https://github.com/VladimirDude/Discord_AI) · [Issues](https://github.com/VladimirDude/Discord_AI/issues)

</div>
