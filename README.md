<div align="center">

# DOMAIN 🥶

### a discord bot that learns off of your conversations


![Node.js](https://img.shields.io/badge/Node.js-22%2B-9370DB?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Discord.js](https://img.shields.io/badge/Discord.js-v14-5865F2?style=for-the-badge&logo=discord&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Storage-9370DB?style=for-the-badge&logo=sqlite&logoColor=white)
![Canvas](https://img.shields.io/badge/Canvas-Native_Rendering-5865F2?style=for-the-badge)

![Commands](https://img.shields.io/badge/Commands-24-9370DB?style=flat-square)
![Model](https://img.shields.io/badge/Model-Order--2_Markov-9370DB?style=flat-square)
![Hosting](https://img.shields.io/badge/Hosting-Self--hosted-9370DB?style=flat-square)

[Features](#-what-can-it-do) · [Quick start](#quick-start) · [Commands](#commands) · [Architecture](#architecture) · [Data & privacy](#data--privacy)

</div>

---

## what is Domain?

Domain learns off of the messages sent in your discord server, and uses markox to generate new ones, 
it can also make memes, generate conversations between users, write songs, and reuse images (and gifs) sent in the server 

No api key required, server has its own brain, stored locally using sqlite

## ✦ what can it do?

| feature | description |
| :--- | :--- |
| **server-trained brain** | Learns how your server talks, down to individual members’ vocabulary. |
| **native image rendering** | Makes Impact memes, quote cards, fake arguments, comics and more. |
| **interactive games** | Think you know your friends? Guess who actually said a quote. |
| **creative generation** | Make it angry, confused, write a verse or respond to the current conversation. |
| **media library** | Remembers image and GIF links for future meme material. |
| **automatic interaction** | Talks back when pinged and occasionally joins in unprompted. |
| **unicode rendering** | Bundled multilingual fonts and emoji image rendering for consistent text across platforms. |
| **two command interfaces** | Slash commands and `d.` prefix commands. |
| **channel-level controls** | Choose where it learns, how often it speaks and when to reset its brain. |
| **persistent storage** | SQLite-backed messages, media, emojis and settings. |

## quick start

### 01 — requirements

- node.js **22 or newer** and npm
- no system font package or graphical session is required; Domain registers its bundled fonts before rendering
- bundled fonts are in `assets/fonts`; Noto Sans Linear A and the other Noto faces are redistributable under the SIL Open Font License 1.1, with notices in `assets/fonts/OFL.txt` and `assets/fonts/NotoSansLinearA-OFL.txt`
- a discord application with a bot token 

### 02 — installation

#### source 

```bash
git clone https://github.com/VladimirDude/Discord_AI.git
cd Discord_AI
npm install
cp .env.example .env
```


### 03 — give it your token

open the `.env` and fill these in:

```dotenv
DISCORD_TOKEN=your_bot_token
CLIENT_ID=your_application_id
```

`DISCORD_TOKEN` is required, the example config also includes `CLIENT_ID`

in the [discord developer portal](https://discord.com/developers/applications), enable **Message Content Intent** and **Server Members Intent**. Invite the bot with the `bot` and `applications.commands` scopes.

Grant the bot `View Channels`, `Send Messages`, `Read Message History`, `Attach Files`, `Embed Links` and `Add Reactions`. 
> poll creation also requires permission to send polls

### 04 — starting the bot

```bash
npm start
```

Domain registers slash commands per guild at startup and when joining a new guild.

### 05 — give it a brain

In a channel you want domain to learn from run:

```text
/learn 
```

And youre done, try running `/generate`, `/meme`
> you can also type `d.` to see what else it can do

## commands

> all 24 slash commands have `d.` prefix counterparts.
> member commands require an authorized channel. 

### text and creativity

| command | description |
| :--- | :--- |
| `/generate [seed] [begin]` | generate text with an optional seed word or opening phrase. |
| `/event <emotion> [begin]` | generate a mood based message. |
| `/song [seed]` | generate a four-line verse using an AABB rhyme scheme. |
| `/context` | use recent channel conversation to guide a generated reply. |
| `/impersonate <user> [seed]` | generate a synthetic message based on a member's learned vocabulary. |
| `/roast <user>` | generate a humorous one-liner directed at a member. |
| `/8ball <question>` | Ask the brain a question and receive a generated response with a verdict. |

> available event moods: `angry`, `sad`, `hyped`, `confused`, `toxic`.

### images and media

| command | description |
| :--- | :--- |
| `/meme [user]` | generates a meme using learned media or pfps |
| `/quote [user]` | Render a discord style quote card. |
| `/demotivate [user]` | create a demotivational poster. |
| `/vs <user1> <user2>` | render a fictional four message argument between two members. |
| `/comic` | generate a two panel comic as a png. |
| `/wrapped` | render a server brain leaderboard card. |
| `/gif [seed]` | send a learned gif with a generated caption. |

### games and utilities

| command | description |
| :--- | :--- |
| `/guesswho` | guess who authored a learned quote in a 45 seconds. |
| `/poll` | create a native discord poll with two generated answers and a 24 hour duration. |
| `/stats` | view vocabulary, learned content, authorized channels and probabilities. |
| `/help` | self explanatory |

### administration

| command | description |
| :--- | :--- |
| `/learn [count]` | authorize the current channel and import 100–5,000 recent messages (default: 2,500). |
| `/unlearn` | unauthorize the current channel. |
| `/chance <percent>` | set random reply probability (0–25%; default: 3%). |
| `/reactchance <percent>` | set random reaction probability (0–50%; default: 3%). |
| `/chaos <percent>` | set synthetic burst chance (0–10%; default: off). Admin only; bursts run only in `/learn`-authorized channels. |
| `/wipe` | delete learned server content while retaining authorized channels and settings. |

## atlas automatic deployment

The optional Atlas updater checks `origin/main` every 60 seconds. It archives the fetched commit into `/home/aren/domain-deploy`, runs `npm ci`, `npm test`, and `npm run check` there as `aren`, then atomically switches the service to that validated release. The existing checkout, `.env`, and `/home/aren/Discord_AI/data` stay in place; each release links its `data` directory to that persistent data directory. Failed validation leaves the running bot alone. A failed startup health check switches back to the previous release.

Install from the current upstream `main` without checking it out over Atlas's existing working tree:

```bash
cd /home/aren/Discord_AI
git fetch --quiet origin main
bundle=$(mktemp -d)
git archive origin/main deploy | tar -x -C "$bundle"
sudo bash "$bundle/deploy/install-atlas.sh"
rm -rf "$bundle"
```

The installer deliberately leaves the timer disabled. Verify one manual deployment first:

```bash
sudo systemctl start domain-deploy.service
sudo systemctl status domain.service domain-deploy.service --no-pager
sudo journalctl -u domain-deploy.service -n 80 --no-pager
readlink -f /home/aren/domain-deploy/current
```

Only after the deploy service reports that the release passed its startup health check, enable automatic checks:

```bash
sudo systemctl enable --now domain-deploy.timer
systemctl list-timers domain-deploy.timer
```

To deploy manually later, use `sudo systemctl start domain-deploy.service`. Git and npm run inside the deploy service as `aren`; npm output is kept in mode-0600 files under `/home/aren/domain-deploy/logs` rather than copied into journald. Deployment status messages in journald contain commit IDs and phase results, not `.env` contents.

Troubleshooting:

```bash
sudo journalctl -u domain-deploy.service -n 120 --no-pager
sudo journalctl -u domain.service -n 100 --no-pager
sudo -u aren ls -l /home/aren/domain-deploy/logs
sudo systemctl show domain.service -p User -p WorkingDirectory -p ExecStart --no-pager
sudo -u aren git -C /home/aren/Discord_AI status --short --branch
```

Remove the updater while keeping all validated releases and SQLite data:

```bash
sudo /usr/local/lib/domain-deploy/remove-atlas.sh
```

Removal disables the timer, restores the original `domain.service` checkout path, and preserves `/home/aren/domain-deploy` releases plus `/home/aren/Discord_AI/data`.

<details>
<summary><b>prefix command examples</b></summary>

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

</details>

## architecture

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

### how does the brain actually work?

```text
__START__ __START__ the server speaks __END__
```

| Token pair | Next token |
| :--- | :--- |
| `__START__ __START__` | `the` |
| `__START__ the` | `server` |
| `the server` | `speaks` |
| `server speaks` | `__END__` |


### automatic interaction

Domain learns from human messages in authorized channels, can reply when mentioned, and can randomly reply or react according to guild settings. Random replies have an eight-second per-channel cooldown. Prefix commands are excluded from ordinary text learning.

### Project structure

```text
Discord_AI/
├── assets/
│   └── fonts/          # Bundled fonts and SIL Open Font License notices
├── src/
│   ├── index.js        # Discord client, commands and events
│   ├── brain.js        # SQLite, learning and generation
│   └── meme.js         # Canvas rendering and emoji handling
├── data/               # Runtime database (created automatically)
├── .env.example
├── package.json
└── README.md
```

### fonts and licensing

Image text uses bundled Anton and Noto fonts, so rendering is consistent across Linux, macOS and Windows and does not depend on system fonts or font downloads at startup. `@napi-rs/canvas` registers these files synchronously; character coverage data selects a face for each script when the primary face does not contain a glyph. The existing custom Discord emoji and Twemoji image rendering remains in place.

Anton, Noto Sans, Noto Sans Armenian, Noto Sans Symbols, Noto Sans Symbols 2, and Noto Sans Math are distributed under the SIL Open Font License 1.1. Copyright notices and the full license are in [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt).

## data and privacy

a bot that learns from chat should be clear about what it remembers.

Domain stores learned content locally in sqlite at `./data/brain.db` by default, override the location with `BRAIN_DB_PATH`.

| data | purpose |
| :--- | :--- |
| messages and associated ids | server and author specific generation, quote games and statistics. |
| image and gif urls | media reuse and rendering. |
| emojis | learned reactions and statistics. |
| channel allowlist | controls where ordinary learning and member commands operate. |
| guild settings | stores reply and reaction probabilities. |

---

<div align="center">

[Source code](https://github.com/VladimirDude/Discord_AI) · [Issues](https://github.com/VladimirDude/Discord_AI/issues)

</div>
