'use strict';

require('dotenv').config({ path: process.env.DOMAIN_ENV_FILE || undefined });

const {
  Client,
  GatewayIntentBits,
  Partials,
  PermissionFlagsBits,
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Routes,
  Events,
} = require('discord.js');

const brain = require('./brain');
const meme = require('./meme');
const { createChaosBurst } = require('./chaos-mode');

const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) {
  console.error('Missing DISCORD_TOKEN. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.GuildMember],
});

const RANDOM_REPLY_COOLDOWN_MS = 8000;
const channelCooldowns = new Map();
const chaosBurst = createChaosBurst();

const commands = [
  new SlashCommandBuilder()
    .setName('help')
    .setDescription('Learn what Domain is and see every command'),

  new SlashCommandBuilder()
    .setName('meme')
    .setDescription('Create an Impact-style meme using the server brain')
    .addUserOption((option) =>
      option.setName('user').setDescription('Use this user avatar as the background').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('generate')
    .setDescription('Generate a spliced Markov sentence from this server')
    .addStringOption((option) =>
      option.setName('seed').setDescription('Optional word to seed the sentence').setRequired(false),
    )
    .addStringOption((option) =>
      option.setName('begin').setDescription('Optional phrase the sentence should start with').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('event')
    .setDescription('Generate one message matching a mood or emotion')
    .addStringOption((option) =>
      option
        .setName('emotion')
        .setDescription('Which emotion to channel')
        .setRequired(true)
        .addChoices(
          { name: 'angry', value: 'angry' },
          { name: 'sad', value: 'sad' },
          { name: 'hyped', value: 'hyped' },
          { name: 'confused', value: 'confused' },
          { name: 'toxic', value: 'toxic' },
        ),
    )
    .addStringOption((option) =>
      option.setName('begin').setDescription('Optional phrase the message should start with').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('song')
    .setDescription('Generate a 4-line AABB rhyming verse from the server brain')
    .addStringOption((option) =>
      option.setName('seed').setDescription('Optional word to seed the verse').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('guesswho')
    .setDescription('Guess which member said the mystery quote — first correct guess wins'),

  new SlashCommandBuilder()
    .setName('context')
    .setDescription('Scan recent messages and reply with a chaotic on-topic line'),

  new SlashCommandBuilder()
    .setName('comic')
    .setDescription('Render a 2-panel server comic PNG from the brain'),

  new SlashCommandBuilder()
    .setName('wrapped')
    .setDescription('Render a Server Brain Wrapped leaderboard card'),

  new SlashCommandBuilder()
    .setName('tierlist')
    .setDescription('Render a TierMaker-style tier list of active server members'),

  new SlashCommandBuilder()
    .setName('story')
    .setDescription('Generate a 3-paragraph chaotic server lore story')
    .addStringOption((option) =>
      option.setName('seed').setDescription('Optional word to seed the story').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('chain')
    .setDescription('Start a multiplayer finish-the-sentence relay game'),

  new SlashCommandBuilder()
    .setName('filter')
    .setDescription('Manage the guild regex blocklist (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Block learning and generation matching a regex pattern')
        .addStringOption((option) =>
          option
            .setName('pattern')
            .setDescription('Case-insensitive regex pattern to block')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Delete a filter by its ID')
        .addIntegerOption((option) =>
          option.setName('id').setDescription('Filter ID to remove').setRequired(true).setMinValue(1),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List all active regex filters with their IDs'),
    )
    .addSubcommand((sub) =>
      sub.setName('clear').setDescription('Remove all filters for this server'),
    ),

  new SlashCommandBuilder()
    .setName('impersonate')
    .setDescription("Send one message generated in a user's style")
    .addUserOption((option) =>
      option.setName('user').setDescription('The user to impersonate').setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('seed').setDescription('Optional word to seed the sentence').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('quote')
    .setDescription('Render a dark Discord quote card from a user')
    .addUserOption((option) =>
      option.setName('user').setDescription('User to quote (defaults to you)').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('demotivate')
    .setDescription('Render a classic demotivational poster from the server brain')
    .addUserOption((option) =>
      option.setName('user').setDescription("Use this user's avatar as the background").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('gif')
    .setDescription('Send a random learned server GIF with a Markov caption')
    .addStringOption((option) =>
      option.setName('seed').setDescription('Optional word to seed the caption').setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName('roast')
    .setDescription('Generate a savage one-liner directed at a user')
    .addUserOption((option) =>
      option.setName('user').setDescription('The user to roast').setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('vs')
    .setDescription('Simulate a 4-line argument between two users')
    .addUserOption((option) =>
      option.setName('user1').setDescription('First user').setRequired(true),
    )
    .addUserOption((option) =>
      option.setName('user2').setDescription('Second user').setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('poll')
    .setDescription('Post a 2-option Markov-generated poll'),

  new SlashCommandBuilder()
    .setName('8ball')
    .setDescription('Ask the server brain a question')
    .addStringOption((option) =>
      option.setName('question').setDescription('Your question').setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Show brain, emoji, GIF, and channel statistics for this server'),

  new SlashCommandBuilder()
    .setName('learn')
    .setDescription('Authorize this channel and deep-learn its history (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption((option) =>
      option
        .setName('count')
        .setDescription('How many recent messages to learn (100-5000, default 2500)')
        .setRequired(false)
        .setMinValue(100)
        .setMaxValue(5000),
    ),

  new SlashCommandBuilder()
    .setName('unlearn')
    .setDescription('Revoke this channel from the bot and stop learning here (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('chance')
    .setDescription('Set random reply chance for this server (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption((option) =>
      option
        .setName('percent')
        .setDescription('Random reply chance from 0 to 25 (default 3)')
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(25),
    ),

  new SlashCommandBuilder()
    .setName('reactchance')
    .setDescription('Set random emoji reaction chance for this server (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption((option) =>
      option
        .setName('percent')
        .setDescription('Random reaction chance from 0 to 50 (default 3)')
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(50),
    ),

  new SlashCommandBuilder()
    .setName('chaos')
    .setDescription('Set the random synthetic message burst chance (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption((option) =>
      option
        .setName('percent')
        .setDescription('Burst chance from 0 (off) to 10 percent')
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(10),
    ),

  new SlashCommandBuilder()
    .setName('wipe')
    .setDescription('Erase all learned messages, media, GIFs, and emojis (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

const ROAST_OPENERS = [
  (name) => `${name} really out here`,
  (name) => `${name} woke up and chose`,
  (name) => `somebody tell ${name} that`,
  (name) => `${name} is the human embodiment of`,
  (name) => `${name} typed that with a straight face and`,
];

const VERDICTS = ['yes', 'no', 'maybe', 'definitely', 'nah'];

function isAdmin(ctx) {
  return Boolean(
    ctx.memberPermissions &&
      ctx.memberPermissions.has(PermissionFlagsBits.Administrator),
  );
}

function isChannelAllowed(ctx) {
  if (!ctx.guildId || !ctx.channelId) return false;
  return brain.isChannelAllowed(ctx.guildId, ctx.channelId);
}

function normalizePayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const { ephemeral, ...rest } = payload;
  if (!rest.allowedMentions) rest.allowedMentions = { repliedUser: false };
  return rest;
}

function wrapInteraction(interaction) {
  return {
    isPrefix: false,
    interaction,
    guild: interaction.guild,
    guildId: interaction.guildId,
    channel: interaction.channel,
    channelId: interaction.channelId,
    user: interaction.user,
    member: interaction.member,
    memberPermissions: interaction.memberPermissions,
    get deferred() {
      return interaction.deferred;
    },
    get replied() {
      return interaction.replied;
    },
    options: {
      getUser: (name, required) => interaction.options.getUser(name, required),
      getString: (name) => interaction.options.getString(name),
      getInteger: (name, required) => interaction.options.getInteger(name, required),
      getSubcommand: (required = true) => interaction.options.getSubcommand(required),
    },
    reply: (payload) => interaction.reply(payload),
    deferReply: (options) => interaction.deferReply(options),
    editReply: (payload) => interaction.editReply(payload),
    fetchReplyMessage: () => interaction.fetchReply(),
  };
}

function createPrefixContext(message, args) {
  const mentions = [...(message.mentions && message.mentions.users ? message.mentions.users.values() : [])];
  const cleanArgs = args.filter((arg) => !/^<@!?\d+>$/.test(arg));

  const options = {
    getUser(name) {
      if (name === 'user2') return mentions[1] || null;
      return mentions[0] || null;
    },
    getString() {
      return cleanArgs.join(' ').trim() || null;
    },
    getInteger() {
      const match = args.join(' ').match(/-?\d+/);
      return match ? Number(match[0]) : null;
    },
    getSubcommand(required = true) {
      if (cleanArgs.length === 0) {
        if (required) throw new Error('Subcommand required');
        return null;
      }
      return cleanArgs[0].toLowerCase();
    },
  };

  return {
    isPrefix: true,
    message,
    guild: message.guild,
    guildId: message.guild ? message.guild.id : null,
    channel: message.channel,
    channelId: message.channel ? message.channel.id : null,
    user: message.author,
    member: message.member,
    memberPermissions: message.member ? message.member.permissions : null,
    deferred: false,
    replied: false,
    lastMessage: null,
    options,
    async reply(payload) {
      this.replied = true;
      this.lastMessage = await message.reply(normalizePayload(payload));
      return this.lastMessage;
    },
    async deferReply() {
      this.deferred = true;
    },
    async editReply(payload) {
      this.replied = true;
      this.lastMessage = await message.reply(normalizePayload(payload));
      return this.lastMessage;
    },
    async fetchReplyMessage() {
      return this.lastMessage;
    },
  };
}

function collectImageUrls(message) {
  const urls = new Set();
  if (message.attachments) {
    for (const attachment of message.attachments.values()) {
      const contentType = attachment.contentType || '';
      const looksLikeImage =
        contentType.startsWith('image/') ||
        /\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(attachment.name || attachment.url || '');
      if (looksLikeImage && attachment.url) urls.add(attachment.url);
    }
  }
  for (const embed of message.embeds || []) {
    if (embed.image && embed.image.url) urls.add(embed.image.url);
    if (embed.thumbnail && embed.thumbnail.url) urls.add(embed.thumbnail.url);
  }
  if (message.content) {
    const matches = message.content.match(/https?:\/\/\S+?\.(?:png|jpe?g|gif|webp)(?:\?\S*)?/gi);
    if (matches) for (const url of matches) urls.add(url);
  }
  return [...urls];
}

async function collectGifUrls(message) {
  const candidates = new Set();

  if (message.attachments) {
    for (const attachment of message.attachments.values()) {
      if (attachment.url) candidates.add(attachment.url);
    }
  }

  for (const embed of message.embeds || []) {
    const direct = brain.extractGifFromEmbed(embed);
    if (direct) candidates.add(direct);
    const embedCandidates = [
      embed.thumbnail && embed.thumbnail.url,
      embed.video && embed.video.url,
      embed.image && embed.image.url,
      embed.url,
    ];
    for (const candidate of embedCandidates) {
      if (candidate) candidates.add(candidate);
    }
  }

  if (message.content) {
    const matches = message.content.match(/https?:\/\/\S+/gi);
    if (matches) for (const url of matches) candidates.add(url);
  }

  const resolved = await Promise.all(
    [...candidates].map(async (candidate) => {
      try {
        return await brain.resolveGifUrl(candidate);
      } catch {
        return null;
      }
    }),
  );

  const urls = new Set();
  for (const url of resolved) {
    if (url && brain.isGifUrl(url)) urls.add(url);
  }
  return [...urls];
}

function saveMediaFromMessage(message) {
  if (!message.guildId || !message.channelId || !message.author) return 0;
  let saved = 0;
  for (const url of collectImageUrls(message)) {
    if (brain.saveMedia(message.guildId, message.channelId, url, message.author.id, message.createdTimestamp)) {
      saved += 1;
    }
  }
  return saved;
}

async function saveGifFromMessage(message) {
  if (!message.guildId || !message.channelId || !message.author) return 0;
  let saved = 0;
  for (const url of await collectGifUrls(message)) {
    if (brain.saveGif(message.guildId, message.channelId, url, message.author.id, message.createdTimestamp)) {
      saved += 1;
    }
  }
  return saved;
}

async function fetchRecentMessages(channel, limit) {
  const collected = [];
  let before;
  while (collected.length < limit) {
    const batchSize = Math.min(100, limit - collected.length);
    const options = { limit: batchSize };
    if (before) options.before = before;
    const batch = await channel.messages.fetch(options);
    if (batch.size === 0) break;
    for (const message of batch.values()) collected.push(message);
    before = batch.last().id;
    if (batch.size < batchSize) break;
  }
  return collected.slice(0, limit);
}

async function pickRandomMemberAvatar(guild) {
  let members = [...guild.members.cache.values()].filter((m) => !m.user.bot);
  if (members.length === 0) {
    try {
      await guild.members.fetch({ limit: 100 });
    } catch {
      /* ignore */
    }
    members = [...guild.members.cache.values()].filter((m) => !m.user.bot);
  }
  if (members.length === 0) return null;
  const member = members[Math.floor(Math.random() * members.length)];
  return member.user.displayAvatarURL({ size: 1024, extension: 'png' });
}

async function fetchGuildMembers(guild) {
  let members = [...guild.members.cache.values()].filter((member) => !member.user.bot);
  if (members.length < 4) {
    try {
      await guild.members.fetch({ limit: 100 });
    } catch {
      /* ignore */
    }
    members = [...guild.members.cache.values()].filter((member) => !member.user.bot);
  }
  return members;
}

function shuffle(list) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function memberDisplayName(member) {
  if (!member) return 'Unknown';
  return member.displayName || (member.user && (member.user.displayName || member.user.username)) || 'Unknown';
}

function buildGuessButtons(members, { disabled = false, winningId = null } = {}) {
  return new ActionRowBuilder().addComponents(
    members.map((member) =>
      new ButtonBuilder()
        .setCustomId(`guesswho:${member.id}`)
        .setLabel(truncate(memberDisplayName(member), 80))
        .setStyle(member.id === winningId ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(disabled),
    ),
  );
}

function buildGuessEmbed(quote, revealed = null) {
  return new EmbedBuilder()
    .setTitle(revealed ? 'Case closed' : 'Who said this?')
    .setColor(revealed ? 0x57f287 : 0x5865f2)
    .setDescription(`> ${quote}`)
    .setFooter({
      text: revealed
        ? `It was ${revealed.displayName}`
        : 'First to click the right name wins \u2022 45 seconds',
    });
}

async function resolveMember(guild, userId) {
  const cached = guild.members.cache.get(userId);
  if (cached) return cached;
  try {
    return await guild.members.fetch(userId);
  } catch {
    return null;
  }
}

async function resolveMemeBackground(ctx) {
  const target = ctx.options.getUser('user');
  if (target) {
    return target.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: true });
  }

  const learned = brain.getRandomMedia(ctx.guildId);
  if (learned) return learned;

  const memberAvatar = await pickRandomMemberAvatar(ctx.guild);
  if (memberAvatar) return memberAvatar;

  return ctx.user.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: true });
}

function formatTimestamp(date) {
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function truncate(value, max) {
  const text = String(value || '').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}\u2026`;
}

async function handleLearn(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/learn`.',
      ephemeral: true,
    });
  }

  await ctx.deferReply({ ephemeral: true });

  const guildId = ctx.guildId;
  const channelId = ctx.channelId;
  const rawCount = ctx.options.getInteger('count');
  const requested = rawCount === null || rawCount === undefined ? 2500 : rawCount;
  const limit = Math.min(5000, Math.max(100, requested));

  brain.addAllowedChannel(guildId, channelId);

  const recent = await fetchRecentMessages(ctx.channel, limit);
  const entries = [];
  let mediaSaved = 0;
  let gifsSaved = 0;

  for (const message of recent) {
    if (!message.author || message.author.bot) continue;
    const isPrefixCommand = /^d\./i.test((message.content || '').trim());
    if (!isPrefixCommand && message.content && message.content.trim()) {
      entries.push({
        messageId: message.id,
        authorId: message.author.id,
        content: message.content,
        createdAt: message.createdTimestamp,
      });
    }
    mediaSaved += saveMediaFromMessage(message);
    gifsSaved += await saveGifFromMessage(message);
  }

  const learned = brain.learnMessages(guildId, channelId, entries);

  await ctx.editReply({
    content: [
      `Authorized <#${channelId}> for the Markov brain.`,
      `Deep-learned **${learned}** new human messages from the last ${recent.length} fetched (requested ${limit}).`,
      `Saved **${mediaSaved}** new image reference(s) and **${gifsSaved}** new GIF(s).`,
    ].join('\n'),
  });
}

async function handleUnlearn(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/unlearn`.',
      ephemeral: true,
    });
  }

  const removed = brain.removeAllowedChannel(ctx.guildId, ctx.channelId);
  await ctx.reply({
    content: removed
      ? `Revoked <#${ctx.channelId}>. The bot will ignore it from now on.`
      : `<#${ctx.channelId}> was not authorized.`,
    ephemeral: true,
  });
}

async function handleGenerate(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  let seed = ctx.options.getString('seed') || undefined;
  let begin = ctx.options.getString('begin') || undefined;

  if (ctx.isPrefix) {
    const raw = (begin || seed || '').trim();
    if (/^seed:/i.test(raw)) {
      seed = raw.slice(5).trim() || undefined;
      begin = undefined;
    } else if (raw) {
      begin = raw;
      seed = undefined;
    }
  } else if (begin) {
    seed = undefined;
  }

  const text = brain.generateText(ctx.guildId, seed, begin);

  await ctx.editReply(
    text || 'I have not learned enough from this server yet. An admin should run `/learn` in an active channel.',
  );
}

async function handleEvent(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const emotion = (ctx.options.getString('emotion') || '').trim();
  if (!emotion) {
    return ctx.reply({ content: 'Usage: `d.event <emotion>`', ephemeral: true });
  }

  await ctx.deferReply();

  const begin = ctx.isPrefix ? undefined : ctx.options.getString('begin') || undefined;
  const text =
    brain.generateEventText(ctx.guildId, emotion, begin) ||
    brain.generateText(ctx.guildId);

  await ctx.editReply(
    text || 'The brain has not learned enough to feel that yet.',
  );
}

async function handleSong(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const seed = ctx.options.getString('seed') || undefined;

  await ctx.deferReply();

  const song = brain.generateSong(ctx.guildId, seed);
  await ctx.editReply(
    song
      ? `-# server verse\n${song}`
      : 'I have not learned enough from this server to rhyme yet. An admin should run `/learn`.',
  );
}

async function handleContext(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  let texts = [];
  try {
    const fetched = await ctx.channel.messages.fetch({ limit: 100 });
    texts = [...fetched.values()]
      .filter((message) => message.author && !message.author.bot && message.content && message.content.trim())
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
      .slice(0, 15)
      .map((message) => message.content);
  } catch {
    texts = [];
  }

  const keywords = brain.extractTopicKeywords(texts, 3);
  const seed = keywords[0];
  const text =
    brain.generateText(ctx.guildId, seed) ||
    brain.generateText(ctx.guildId) ||
    'the channel is quiet but the vibe is loud';

  const header = keywords.length ? `-# topic: ${keywords.join(', ')}` : '-# topic: whatever is happening';

  await ctx.editReply({
    content: `${header}\n${text}`,
    allowedMentions: { parse: [] },
  });
}

async function handleGuessWho(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const allMembers = await fetchGuildMembers(ctx.guild);
  if (allMembers.length < 4) {
    return ctx.editReply('I need at least 4 human members to run this game.');
  }

  const active = shuffle(brain.getActiveAuthors(ctx.guildId, 15));
  let targetMember = null;
  for (const entry of active) {
    const member = await resolveMember(ctx.guild, entry.authorId);
    if (member && !member.user.bot) {
      targetMember = member;
      break;
    }
  }
  if (!targetMember) {
    targetMember = allMembers[Math.floor(Math.random() * allMembers.length)];
  }

  const decoys = shuffle(allMembers.filter((member) => member.id !== targetMember.id)).slice(0, 3);
  if (decoys.length < 3) {
    return ctx.editReply('I need at least 4 human members to run this game.');
  }

  const options = shuffle([targetMember, ...decoys]);
  const quote =
    brain.generateForUser(ctx.guildId, targetMember.id) ||
    brain.generateText(ctx.guildId) ||
    'the brain is empty, but the mystery remains';

  const embed = buildGuessEmbed(quote);
  const row = buildGuessButtons(options);

  await ctx.editReply({ embeds: [embed], components: [row] });

  const gameMessage = await ctx.fetchReplyMessage();
  if (!gameMessage) return;

  let won = false;
  const collector = gameMessage.createMessageComponentCollector({ time: 45000 });

  collector.on('collect', async (interaction) => {
    if (!interaction.isButton()) return;

    const clickedId = interaction.customId.slice('guesswho:'.length);
    if (clickedId !== targetMember.id) {
      try {
        await interaction.reply({ content: 'Nope, not that one. Keep guessing!', ephemeral: true });
      } catch {
        /* ignore */
      }
      return;
    }

    if (won) return;
    won = true;
    collector.stop('won');

    const updatedRow = buildGuessButtons(options, { disabled: true, winningId: targetMember.id });
    try {
      await interaction.update({
        content: `<@${interaction.user.id}> guessed it first! It was <@${targetMember.id}>!`,
        embeds: [buildGuessEmbed(quote, targetMember)],
        components: [updatedRow],
      });
    } catch {
      /* ignore */
    }
  });

  collector.on('end', async (collected, reason) => {
    if (reason === 'won' || won) return;

    const updatedRow = buildGuessButtons(options, { disabled: true, winningId: targetMember.id });
    try {
      await gameMessage.edit({
        content: `Nobody guessed it in time. It was <@${targetMember.id}>!`,
        embeds: [buildGuessEmbed(quote, targetMember)],
        components: [updatedRow],
      });
    } catch {
      /* ignore */
    }
  });
}

async function handleComic(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const members = await fetchGuildMembers(ctx.guild);
  const [leftMember, rightMember] = shuffle(members);

  const left = leftMember || ctx.member;
  const right = rightMember || left || ctx.member;

  const setup =
    (left && brain.generateForUser(ctx.guildId, left.id)) ||
    brain.generateText(ctx.guildId) ||
    'when the server finally opens up';
  let punchline =
    (right && brain.generateForUser(ctx.guildId, right.id)) ||
    brain.generateText(ctx.guildId) ||
    'and nobody knows what to say next';
  if (punchline === setup) {
    punchline = brain.generateText(ctx.guildId) || 'and then it got worse';
  }

  const buffer = await meme.generateComic({
    left: {
      avatarUrl: left
        ? left.user.displayAvatarURL({ size: 256, extension: 'png', forceStatic: true })
        : null,
      displayName: memberDisplayName(left),
      text: setup,
    },
    right: {
      avatarUrl: right
        ? right.user.displayAvatarURL({ size: 256, extension: 'png', forceStatic: true })
        : null,
      displayName: memberDisplayName(right),
      text: punchline,
    },
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'comic.png' });
  await ctx.editReply({ files: [attachment] });
}

async function handleWrapped(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const top = brain.getTopAuthors(ctx.guildId, 5);
  if (top.length === 0) {
    return ctx.editReply('I have not learned enough from this server yet. An admin should run `/learn`.');
  }

  const emojis = brain.getTopEmojis(ctx.guildId, 8).map((entry) => entry.emoji);
  const totalMessages = brain.getStats(ctx.guildId).messages;

  const leaderboard = [];
  for (let index = 0; index < top.length; index += 1) {
    const entry = top[index];
    const member = await resolveMember(ctx.guild, entry.authorId);
    const user = member ? member.user : null;
    leaderboard.push({
      rank: index + 1,
      displayName: member ? memberDisplayName(member) : `user ${String(entry.authorId).slice(-4)}`,
      avatarUrl: user
        ? user.displayAvatarURL({ size: 256, extension: 'png', forceStatic: true })
        : null,
      count: entry.count,
    });
  }

  const buffer = await meme.generateWrapped({
    guildName: ctx.guild.name,
    totalMessages,
    topEmojis: emojis,
    leaderboard,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'wrapped.png' });
  await ctx.editReply({ files: [attachment] });
}

const CHAIN_REPLIES_MS = 25_000;
const CHAIN_VOTE_MS = 10_000;

async function resolveActiveMembers(guild, limit) {
  const active = brain.getActiveAuthors(guild.id, 15, 500);
  const entries = [];
  const seen = new Set();
  for (const entry of active) {
    const key = String(entry.authorId);
    if (seen.has(key)) continue;
    seen.add(key);
    const member = await resolveMember(guild, entry.authorId);
    if (!member || member.user.bot) continue;
    entries.push(member);
    if (entries.length >= limit) break;
  }
  return entries;
}

async function handleTierlist(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const members = await resolveActiveMembers(ctx.guild, 8);
  if (members.length === 0) {
    return ctx.editReply(
      'I have not learned enough from this server yet. An admin should run `/learn`.',
    );
  }

  const entries = [];
  for (const member of members) {
    entries.push({
      displayName: memberDisplayName(member),
      avatarUrl: member.user.displayAvatarURL({ size: 256, extension: 'png', forceStatic: true }),
    });
  }

  const verdict =
    brain.generateText(ctx.guildId) ||
    brain.generateForUser(ctx.guildId, members[0].id) ||
    'the tiers have been spoken and nobody can argue with them';

  const buffer = await meme.generateTierlist({
    entries,
    caption: verdict,
    guildName: ctx.guild.name,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'tierlist.png' });
  await ctx.editReply({ files: [attachment] });
}

async function handleStory(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const seed = ctx.options.getString('seed') || undefined;
  const members = await resolveActiveMembers(ctx.guild, 100);
  if (members.length === 0) {
    return ctx.editReply(
      'I have not learned enough from this server yet. An admin should run `/learn`.',
    );
  }

  const story = brain.generateStory(ctx.guildId, members, seed);
  await ctx.editReply(
    story || 'The brain could not spin a story from this server yet. An admin should run `/learn`.',
  );
}

function pickChainWinner(submissions) {
  const scored = [...submissions].map((message) => {
    const content = message.content.trim();
    let score = content.length;
    if (/!|\?|lol|lmao|💀|😭|🔥/i.test(content)) score += 10;
    if (content.split(/\s+/).length >= 4) score += 5;
    return { message, score };
  });
  scored.sort((a, b) => b.score - a.score || Math.random() - 0.5);
  return scored[0].message;
}

async function collectChainSubmissions(channel, guildId, durationMs) {
  const collector = channel.createMessageCollector({
    filter: (message) => message.author && !message.author.bot && message.content && message.content.trim(),
    time: durationMs,
    errors: ['time'],
  });

  const submissions = [];
  collector.on('collect', (message) => submissions.push(message));

  await new Promise((resolve) => collector.once('end', resolve));
  return submissions.filter((message) => !brain.matchesFilter(guildId, message.content));
}

async function runChainVote(channel, submissions) {
  const voteMessages = [];
  for (const message of submissions.slice(0, 6)) {
    try {
      const voteMsg = await channel.send({
        content: `${truncate(message.content, 190)}\n— <@${message.author.id}> • react 🔥 to vote`,
        allowedMentions: { parse: [] },
      });
      voteMessages.push({ message, voteMsg });
    } catch {
      /* ignore vote message failures */
    }
  }
  if (voteMessages.length === 0) return null;

  const votes = new Map(voteMessages.map(({ message }) => [message.id, 0]));
  const collectors = voteMessages.map(({ voteMsg }) => {
    const collector = voteMsg.createReactionCollector({
      filter: (reaction, user) => reaction.emoji.name === '🔥' && !user.bot,
      time: CHAIN_VOTE_MS,
      errors: ['time'],
    });
    collector.on('collect', (reaction) => {
      const entry = voteMessages.find(({ voteMsg: msg }) => msg.id === reaction.message.id);
      if (entry) votes.set(entry.message.id, (votes.get(entry.message.id) || 0) + 1);
    });
    return collector;
  });

  for (const { voteMsg } of voteMessages) {
    try {
      await voteMsg.react('🔥');
    } catch {
      /* ignore reaction failures */
    }
  }

  await Promise.all(
    collectors.map((collector) => new Promise((resolve) => collector.once('end', resolve))),
  );

  for (const { voteMsg } of voteMessages) {
    try {
      await voteMsg.delete();
    } catch {
      /* ignore cleanup failures */
    }
  }

  let winner = null;
  let best = 0;
  for (const [messageId, count] of votes) {
    if (count > best) {
      best = count;
      winner = messageId;
    }
  }
  if (!winner) return null;
  return submissions.find((message) => message.id === winner) || null;
}

async function handleChain(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  let starter = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = brain.generateText(ctx.guildId);
    if (!candidate) break;
    const words = candidate.split(/\s+/).filter(Boolean);
    if (words.length < 4 || words.length > 8) continue;
    if (brain.matchesFilter(ctx.guildId, candidate)) continue;
    starter = candidate.replace(/[.,!?;:]+$/, '').trim();
    break;
  }
  if (!starter) {
    return ctx.editReply(
      'I have not learned enough from this server yet. An admin should run `/learn`.',
    );
  }

  const embed = new EmbedBuilder()
    .setTitle('Finish the sentence')
    .setColor(0x5865f2)
    .setDescription(`> **${starter}...**`)
    .setFooter({ text: 'Reply in this channel with your funniest ending • 25 seconds' });

  const gameMessage = await ctx.editReply({ embeds: [embed], allowedMentions: { parse: [] } });

  const submissions = await collectChainSubmissions(ctx.channel, ctx.guildId, CHAIN_REPLIES_MS);

  if (submissions.length === 0) {
    return gameMessage.edit({
      content: `Nobody finished the sentence. The full chaos version: **${starter}...**`,
      embeds: [],
      components: [],
    });
  }

  const uniqueAuthors = new Set(submissions.map((message) => message.author.id));
  let winner = null;

  if (uniqueAuthors.size >= 2) {
    winner = await runChainVote(ctx.channel, submissions);
  }

  if (!winner) winner = pickChainWinner(submissions);

  const ending = truncate(winner.content, 200);
  await gameMessage.edit({
    content: `**${starter} ${ending}** — by <@${winner.author.id}>`,
    embeds: [],
    components: [],
    allowedMentions: { users: [winner.author.id], repliedUser: false },
  });
}

async function handleFilter(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/filter`.',
      ephemeral: true,
    });
  }

  let subcommand = null;
  let prefixArgs = [];

  if (ctx.isPrefix) {
    const raw = ctx.options.getString() || '';
    const [first = '', ...rest] = raw.split(/\s+/).filter(Boolean);
    const known = ['add', 'remove', 'list', 'clear'];
    if (known.includes(first.toLowerCase())) {
      subcommand = first.toLowerCase();
      prefixArgs = rest;
    }
  } else {
    try {
      subcommand = ctx.options.getSubcommand(false);
    } catch {
      subcommand = null;
    }
  }

  if (!subcommand) {
    return ctx.reply({
      content: 'Usage: `/filter add|remove|list|clear` or `d.filter <subcommand>`.',
      ephemeral: true,
    });
  }

  if (subcommand === 'add') {
    const pattern = ctx.isPrefix
      ? prefixArgs.join(' ') || null
      : ctx.options.getString('pattern', true);
    if (!pattern) {
      return ctx.reply({ content: 'Usage: `/filter add <pattern>`.', ephemeral: true });
    }
    const check = brain.validateFilterPattern(pattern);
    if (!check.ok) {
      return ctx.reply({ content: check.error, ephemeral: true });
    }
    brain.addFilter(ctx.guildId, check.pattern);
    const filters = brain.listFilters(ctx.guildId);
    const latest = filters[filters.length - 1];
    return ctx.reply({
      content: `Added filter${latest ? ` #${latest.id}` : ''} — messages and generation matching \`${check.pattern}\` are now blocked.`,
      ephemeral: true,
    });
  }

  if (subcommand === 'remove') {
    let filterId = null;
    if (ctx.isPrefix) {
      const parsed = Number(prefixArgs[0]);
      if (Number.isInteger(parsed) && parsed > 0) filterId = parsed;
    } else {
      filterId = ctx.options.getInteger('id', true);
    }
    if (!filterId) {
      return ctx.reply({ content: 'Usage: `/filter remove <id>`.', ephemeral: true });
    }
    const removed = brain.removeFilter(ctx.guildId, filterId);
    return ctx.reply({
      content: removed ? `Removed filter #${filterId}.` : `No filter with ID ${filterId} found.`,
      ephemeral: true,
    });
  }

  if (subcommand === 'list') {
    const filters = brain.listFilters(ctx.guildId);
    if (filters.length === 0) {
      return ctx.reply({
        content: 'No filters are active for this server. Add one with `/filter add <pattern>`.',
        ephemeral: true,
      });
    }
    const lines = filters.map((filter) => `#${filter.id}: \`${truncate(filter.pattern, 100)}\``);
    return ctx.reply({
      content: `**Active regex filters (${filters.length}):**\n${lines.join('\n')}`.slice(0, 2000),
      ephemeral: true,
    });
  }

  if (subcommand === 'clear') {
    const removed = brain.clearFilters(ctx.guildId);
    return ctx.reply({
      content: removed
        ? `Cleared all ${removed} filter(s) for this server.`
        : 'No filters to clear for this server.',
      ephemeral: true,
    });
  }

  return ctx.reply({
    content: 'Usage: `/filter add|remove|list|clear`.',
    ephemeral: true,
  });
}

async function handleMeme(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const topText = brain.generateText(ctx.guildId) || 'WHEN THE BRAIN IS EMPTY';
  const bottomText = brain.generateText(ctx.guildId) || 'AND THE MEMES RUN DRY';
  const imageUrl = await resolveMemeBackground(ctx);

  const buffer = await meme.generateMeme({
    imageUrl,
    topText,
    bottomText,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'meme.png' });
  await ctx.editReply({ files: [attachment] });
}

async function handleImpersonate(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const target = ctx.options.getUser('user', true);
  if (!target) {
    return ctx.reply({ content: 'Usage: `d.impersonate @user [seed]`', ephemeral: true });
  }

  await ctx.deferReply();

  const seed = ctx.options.getString('seed');
  const text = brain.generateForUser(ctx.guildId, target.id, seed || undefined);

  await ctx.editReply(
    text ||
      `I have not learned enough from ${target.username} yet. An admin should run \`/learn\` in an active channel.`,
  );
}

async function handleQuote(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const target = ctx.options.getUser('user') || ctx.user;
  const member = ctx.guild.members.cache.get(target.id);
  const displayName = member ? member.displayName : target.displayName || target.username;
  const quote =
    brain.generateForUser(ctx.guildId, target.id) ||
    brain.generateText(ctx.guildId) ||
    'the brain is empty, but the vibe is not';

  const buffer = await meme.generateQuoteCard({
    avatarUrl: target.displayAvatarURL({ size: 256, extension: 'png', forceStatic: true }),
    displayName,
    timestamp: formatTimestamp(new Date()),
    quote,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'quote.png' });
  await ctx.editReply({ files: [attachment] });
}

async function handleDemotivate(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const target = ctx.options.getUser('user');
  let imageUrl = target
    ? target.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: true })
    : brain.getRandomMedia(ctx.guildId);

  if (!imageUrl) {
    imageUrl = ctx.user.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: true });
  }

  const title = brain.generateText(ctx.guildId) || 'WHEN THE SERVER LEARNS NOTHING';
  const subtitle = brain.generateText(ctx.guildId) || 'AND THE MEMES STILL FLOW';

  const buffer = await meme.generateDemotivational({ imageUrl, title, subtitle });
  const attachment = new AttachmentBuilder(buffer, { name: 'demotivate.png' });
  await ctx.editReply({ files: [attachment] });
}

async function downloadGifBuffer(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'DiscordMemeBot/1.0 (+https://discord.com)' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

async function handleGif(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  await ctx.deferReply();

  const seed = ctx.options.getString('seed');
  const caption =
    brain.generateText(ctx.guildId, seed || undefined) ||
    'the archives are empty, but the gif speaks for itself';

  const gif = brain.getRandomGif(ctx.guildId);
  if (gif && brain.isGifUrl(gif)) {
    const buffer = await downloadGifBuffer(gif);
    if (buffer) {
      const attachment = new AttachmentBuilder(buffer, {
        name: 'meme.gif',
        description: caption,
      });
      await ctx.editReply({ content: caption, files: [attachment] });
    } else {
      await ctx.editReply({ content: `${caption}\n${gif}` });
    }
    return;
  }

  await ctx.editReply({
    content: `${caption}\nNo GIFs have been learned yet — an admin can run \`/learn\` in a channel where GIFs are shared.`,
  });
}

async function handleRoast(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const target = ctx.options.getUser('user', true);
  if (!target) {
    return ctx.reply({ content: 'Usage: `d.roast @user`', ephemeral: true });
  }

  await ctx.deferReply();

  const userLine = brain.generateForUser(ctx.guildId, target.id);
  const serverLine = brain.generateText(ctx.guildId);
  const opener = ROAST_OPENERS[Math.floor(Math.random() * ROAST_OPENERS.length)](target.username);
  const body = userLine || serverLine || 'pure unfiltered nonsense';
  const tail = serverLine && serverLine !== body ? ` ${serverLine}` : '';

  await ctx.editReply({
    content: `${opener} ${body}${tail}`,
    allowedMentions: { users: [target.id], repliedUser: false },
  });
}

async function handleVs(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const user1 = ctx.options.getUser('user1', true);
  const user2 = ctx.options.getUser('user2', true);
  if (!user1 || !user2) {
    return ctx.reply({ content: 'Usage: `d.vs @user1 @user2`', ephemeral: true });
  }

  await ctx.deferReply();

  const colors = ['#57f287', '#eb459e'];
  const messages = [];
  for (let index = 0; index < 4; index += 1) {
    const user = index % 2 === 0 ? user1 : user2;
    const member = ctx.guild.members.cache.get(user.id);
    const displayName = member ? member.displayName : user.displayName || user.username;
    const line =
      brain.generateForUser(ctx.guildId, user.id) ||
      brain.generateText(ctx.guildId) ||
      '...';
    messages.push({
      displayName,
      avatarUrl: user.displayAvatarURL({ size: 128, extension: 'png', forceStatic: true }),
      content: line,
      color: colors[index % 2],
      timestamp: formatTimestamp(new Date(Date.now() + index * 60 * 1000)),
    });
  }

  const buffer = await meme.generateChatScreenshot({
    messages,
    channelName: `${user1.username} vs ${user2.username}`,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'vs.png' });
  await ctx.editReply({ files: [attachment] });
}

async function handlePoll(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const question = truncate(
    brain.generateText(ctx.guildId) || 'what does the server think',
    300,
  );
  let optionA = truncate(brain.generateText(ctx.guildId) || 'yes, obviously', 55);
  let optionB = truncate(brain.generateText(ctx.guildId) || 'no, absolutely not', 55);

  if (optionA.toLowerCase() === optionB.toLowerCase()) {
    optionB = optionA.toLowerCase() === 'yes, obviously' ? 'no, absolutely not' : 'yes, obviously';
  }

  await ctx.reply({
    poll: {
      question: { text: question },
      answers: [{ text: optionA }, { text: optionB }],
      duration: 24,
      allowMultiselect: false,
    },
    allowedMentions: { parse: [] },
  });
}

async function handle8ball(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const question = ctx.options.getString('question');
  if (!question) {
    return ctx.reply({ content: 'Usage: `d.8ball <question>`', ephemeral: true });
  }

  await ctx.deferReply();

  const text =
    brain.generateText(ctx.guildId, question) ||
    brain.generateText(ctx.guildId) ||
    'the server has no thoughts on that';
  const verdict = VERDICTS[Math.floor(Math.random() * VERDICTS.length)];

  await ctx.editReply({
    content: `> ${question}\n${text} — ${verdict}`,
    allowedMentions: { parse: [] },
  });
}

async function handleChance(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/chance`.',
      ephemeral: true,
    });
  }

  const percent = ctx.options.getInteger('percent', true);
  if (percent === null || percent === undefined || percent < 0 || percent > 25) {
    return ctx.reply({
      content: 'Chance must be between 0% and 25%.',
      ephemeral: true,
    });
  }

  brain.setChance(ctx.guildId, percent);
  await ctx.reply({
    content: `Random reply chance set to **${percent}%**.`,
    ephemeral: true,
  });
}

async function handleReactChance(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/reactchance`.',
      ephemeral: true,
    });
  }

  const percent = ctx.options.getInteger('percent', true);
  if (percent === null || percent === undefined || percent < 0 || percent > 50) {
    return ctx.reply({
      content: 'React chance must be between 0% and 50%.',
      ephemeral: true,
    });
  }

  brain.setReactChance(ctx.guildId, percent);
  await ctx.reply({
    content: `Random emoji reaction chance set to **${percent}%**.`,
    ephemeral: true,
  });
}

async function handleChaos(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/chaos`.',
      ephemeral: true,
    });
  }

  const supplied = ctx.isPrefix ? ctx.options.getString() : ctx.options.getInteger('percent', true);
  if (supplied === null || supplied === undefined || supplied === '') {
    const current = brain.getChaosChance(ctx.guildId);
    return ctx.reply({
      content: `Chaos mode is **${current > 0 ? 'on' : 'off'}** (${current}%). It only runs in authorized channels. Set it with \`d.chaos <0-10>\`.`,
      ephemeral: true,
    });
  }

  const percent = Number(supplied);
  if (!Number.isInteger(percent) || percent < 0 || percent > 10) {
    return ctx.reply({
      content: 'Chaos chance must be a whole number from 0% to 10% (0 disables chaos mode).',
      ephemeral: true,
    });
  }

  brain.setChaosChance(ctx.guildId, percent);
  await ctx.reply({
    content: percent === 0
      ? 'Chaos mode is now **off**.'
      : `Chaos mode is now **${percent}%**. Bursts only run in channels authorized with `/learn`.`,
    ephemeral: true,
  });
}

async function handleWipe(ctx) {
  if (!isAdmin(ctx)) {
    return ctx.reply({
      content: 'Only server administrators can use `/wipe`.',
      ephemeral: true,
    });
  }

  const result = brain.wipeGuild(ctx.guildId);
  await ctx.reply({
    content: [
      'Server brain wiped for a clean reset.',
      `Deleted **${result.messages}** message(s), **${result.media}** media, **${result.gifs}** GIF(s), and **${result.emojis}** emoji(s).`,
      'Authorized channels and settings were kept.',
    ].join('\n'),
    ephemeral: true,
  });
}

async function handleStats(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const stats = brain.getStats(ctx.guildId);
  const channels = brain.getAllowedChannels(ctx.guildId);

  const embed = new EmbedBuilder()
    .setTitle('Domain Brain Stats')
    .setColor(0x2b2d31)
    .addFields(
      { name: 'Learned messages', value: String(stats.messages), inline: true },
      { name: 'Vocabulary size', value: String(stats.vocabulary), inline: true },
      { name: 'Authorized channels', value: String(stats.channels), inline: true },
      { name: 'Saved media', value: String(stats.media), inline: true },
      { name: 'Saved GIFs', value: String(stats.gifs), inline: true },
      { name: 'Learned emojis', value: String(stats.emojis), inline: true },
      { name: 'Random reply chance', value: `${stats.chance}%`, inline: true },
      { name: 'Random react chance', value: `${stats.reactChance}%`, inline: true },
      { name: 'Chaos burst chance', value: `${stats.chaosChance}%`, inline: true },
    );

  if (channels.length > 0) {
    embed.addFields({
      name: 'Channel allowlist',
      value: channels.map((id) => `<#${id}>`).join(', ').slice(0, 1024),
    });
  }

  await ctx.reply({ embeds: [embed], ephemeral: true });
}

async function handleHelp(ctx) {
  if (!isChannelAllowed(ctx)) {
    return ctx.reply({
      content: 'This channel is not authorized. An administrator must run `/learn` here first.',
      ephemeral: true,
    });
  }

  const memberCommands = [
    '`/meme [user]` / `d.meme` — Impact meme from the brain',
    '`/generate [seed] [begin]` / `d.generate [phrase]` — spliced Markov sentence',
    '`/impersonate <user> [seed]` / `d.impersonate @user` — one message in their voice',
    '`/quote [user]` / `d.quote @user` — dark quote card',
    '`/demotivate [user]` / `d.demotivate` — demotivational poster',
    '`/gif [seed]` / `d.gif` — learned GIF + caption',
    '`/roast <user>` / `d.roast @user` — savage one-liner',
    '`/vs <user1> <user2>` / `d.vs @a @b` — fake argument screenshot',
    '`/poll` / `d.poll` — native Discord poll from the brain',
    '`/8ball <question>` / `d.8ball` — verdict from the brain',
    '`/stats` / `d.stats` — server brain stats',
    '`/help` / `d.` — this menu',
  ].join('\n');

  const creativeCommands = [
    '`/event <emotion> [begin]` / `d.event <emotion>` — angry, sad, hyped, confused, or toxic',
    '`/song [seed]` / `d.song [seed]` — 4-line AABB rhyming server verse',
    '`/story [seed]` / `d.story [seed]` — 3-paragraph chaotic server lore story',
    '`/guesswho` / `d.guesswho` — first-to-guess quote game with buttons',
    '`/chain` / `d.chain` — finish-the-sentence relay game',
    '`/context` / `d.context` — scan the channel, chaotic on-topic reply',
    '`/comic` / `d.comic` — 2-panel server comic PNG',
    '`/tierlist` / `d.tierlist` — TierMaker-style member tier list PNG',
    '`/wrapped` / `d.wrapped` — Server Brain Wrapped leaderboard card',
  ].join('\n');

  const adminCommands = [
    '`/learn [count]` / `d.learn [count]` — authorize + deep learn this channel',
    '`/unlearn` / `d.unlearn` — revoke this channel',
    '`/chance <percent>` / `d.chance 5` — random reply chance (0-25%)',
    '`/reactchance <percent>` / `d.reactchance 10` — random reaction chance (0-50%)',
    '`/chaos <percent>` / `d.chaos [0-10]` — synthetic message burst chance (0 disables)',
    '`/filter add <pattern>` / `d.filter add <pattern>` — block regex-matching messages & generation',
    '`/filter remove <id>` / `d.filter remove <id>` — delete a filter by ID',
    '`/filter list` / `d.filter list` — list active filters',
    '`/filter clear` / `d.filter clear` — remove all filters for this server',
    '`/wipe` / `d.wipe` — erase learned messages, media, GIFs, emojis',
  ].join('\n');

  const embed = new EmbedBuilder()
    .setTitle('Domain')
    .setColor(0x2b2d31)
    .setThumbnail(client.user.displayAvatarURL())
    .setDescription(
      '**Domain** is a server-trained Markov & meme brain. It learns how your server talks, then splices it into fresh sentences, images, roasts, and chaos.\n\nEverything works inside `/learn`-authorized channels, and every command has a `d.` prefix twin.',
    )
    .addFields(
      { name: 'Member Commands', value: memberCommands },
      { name: 'Events, Games & Canvas', value: creativeCommands },
      { name: 'Admin Commands', value: adminCommands },
      {
        name: 'd. Prefix',
        value:
          'Use `d.` in an authorized channel: `d.meme`, `d.8ball are we cooked?`, `d.quote @user`, `d.song`, `d.event toxic`, or just `d.` for this menu. `d.generate when the` starts the sentence with that phrase (use `d.generate seed:<word>` to seed instead).',
      },
    )
    .setFooter({ text: 'Domain • trained on your server' });

  await ctx.reply({ embeds: [embed] });
}

const COMMAND_HANDLERS = {
  help: handleHelp,
  meme: handleMeme,
  generate: handleGenerate,
  event: handleEvent,
  song: handleSong,
  story: handleStory,
  tierlist: handleTierlist,
  chain: handleChain,
  guesswho: handleGuessWho,
  context: handleContext,
  comic: handleComic,
  wrapped: handleWrapped,
  impersonate: handleImpersonate,
  quote: handleQuote,
  demotivate: handleDemotivate,
  gif: handleGif,
  roast: handleRoast,
  vs: handleVs,
  poll: handlePoll,
  '8ball': handle8ball,
  stats: handleStats,
  learn: handleLearn,
  unlearn: handleUnlearn,
  chance: handleChance,
  reactchance: handleReactChance,
  chaos: handleChaos,
  filter: handleFilter,
  wipe: handleWipe,
};

const ADMIN_COMMANDS = new Set([
  'learn',
  'unlearn',
  'chance',
  'reactchance',
  'chaos',
  'filter',
  'wipe',
]);
const VALID_PREFIX_COMMANDS = new Set(Object.keys(COMMAND_HANDLERS));

async function handleUnknownPrefix(ctx, command) {
  const template = ROAST_OPENERS[Math.floor(Math.random() * ROAST_OPENERS.length)];
  const line = brain.generateText(ctx.guildId);
  const base = template(ctx.user.username);
  const content = line
    ? `${base} \`d.${command}\` and then ${line}`
    : `${base} \`d.${command}\` like that is a real command. it is not.`;
  await ctx.reply({ content, allowedMentions: { repliedUser: false } });
}

async function handlePrefixMessage(message) {
  const raw = (message.content || '').trim();
  if (!/^d\./i.test(raw)) return false;

  const guildId = message.guild.id;
  const channelId = message.channel.id;
  const allowed = brain.isChannelAllowed(guildId, channelId);

  const rest = raw.slice(2).trim();
  const spaceIndex = rest.search(/\s/);
  const commandRaw = spaceIndex === -1 ? rest : rest.slice(0, spaceIndex);
  const argString = spaceIndex === -1 ? '' : rest.slice(spaceIndex + 1).trim();
  const command = commandRaw.toLowerCase();
  const args = argString ? argString.split(/\s+/).filter(Boolean) : [];
  const ctx = createPrefixContext(message, args);

  if (!command) {
    if (allowed) await handleHelp(ctx);
    return true;
  }

  if (!VALID_PREFIX_COMMANDS.has(command)) {
    if (allowed) await handleUnknownPrefix(ctx, command);
    return true;
  }

  if (!allowed && command !== 'learn' && command !== 'chaos') return true;

  if (ADMIN_COMMANDS.has(command) && !isAdmin(ctx)) {
    await ctx.reply({
      content: `Only server administrators can use \`d.${command}\`.`,
      ephemeral: true,
    });
    return true;
  }

  try {
    await COMMAND_HANDLERS[command](ctx);
  } catch (error) {
    console.error(`Error handling d.${command}:`, error);
    try {
      await ctx.reply({ content: 'Something went wrong while running that command.', ephemeral: true });
    } catch {
      /* ignore */
    }
  }

  return true;
}

async function registerGuildCommands() {
  const body = commands.map((command) => command.toJSON());
  let registered = 0;

  for (const guild of client.guilds.cache.values()) {
    try {
      await client.rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), { body });
      registered += 1;
    } catch (error) {
      console.error(`Failed to register guild commands for ${guild.id}:`, error.message);
    }
  }

  console.log(`Registered ${body.length} slash commands in ${registered} guild(s).`);
}

let readyHandled = false;

async function onClientReady() {
  if (readyHandled) return;
  readyHandled = true;

  console.log(`Logged in as ${client.user.tag}`);
  if (process.env.DOMAIN_HEALTH_FILE) {
    const fs = require('node:fs');
    const path = require('node:path');
    const healthFile = path.resolve(process.env.DOMAIN_HEALTH_FILE);
    fs.mkdirSync(path.dirname(healthFile), { recursive: true });
    fs.writeFileSync(healthFile, `${process.pid}\n`, { mode: 0o600 });
  }

  const purgedGifs = brain.purgeGifUrls();
  if (purgedGifs > 0) {
    console.log(`Purged ${purgedGifs} non-GIF/search URL(s) from the learned GIF library.`);
  }

  try {
    await client.application.commands.set([]);
  } catch (error) {
    console.error('Failed to clear global slash commands:', error.message);
  }

  await registerGuildCommands();
}

client.once(Events.ClientReady, onClientReady);

client.on(Events.GuildCreate, async (guild) => {
  if (!client.user) return;
  try {
    await client.rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), {
      body: commands.map((command) => command.toJSON()),
    });
  } catch (error) {
    console.error(`Failed to register commands for new guild ${guild.id}:`, error.message);
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const handler = COMMAND_HANDLERS[interaction.commandName];
  if (!handler) return;

  const ctx = wrapInteraction(interaction);

  try {
    await handler(ctx);
  } catch (error) {
    console.error(`Error handling /${interaction.commandName}:`, error);

    const payload = { content: 'Something went wrong while running that command.', ephemeral: true };
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply(payload);
      }
    } catch {
      /* ignore */
    }
  }
});

client.on('messageCreate', async (message) => {
  try {
    if (!message.guild || !message.channel || message.author.bot) return;

    const allowed = brain.isChannelAllowed(message.guild.id, message.channel.id);

    if (allowed) {
      const reactChance = brain.getReactChance(message.guild.id);
      if (reactChance > 0 && Math.random() * 100 < reactChance) {
        try {
          await message.react(brain.getRandomEmoji(message.guild.id));
        } catch {
          /* ignore reaction failures */
        }
      }
    }

    const handledPrefix = await handlePrefixMessage(message);
    if (handledPrefix) return;

    if (!allowed) return;

    if (message.content && message.content.trim()) {
      brain.learnMessage(
        message.guild.id,
        message.channel.id,
        message.author.id,
        message.content,
        message.createdTimestamp,
        message.id,
      );
    }
    saveMediaFromMessage(message);
    await saveGifFromMessage(message);

    const mentioned = message.mentions && message.mentions.users.has(client.user.id);
    if (mentioned) {
      const reply = brain.generateText(message.guild.id);
      await message.reply({
        content: reply || 'I have not learned enough from this channel yet.',
        allowedMentions: { repliedUser: false },
      });
      return;
    }

    const chaosResult = await chaosBurst.trigger({
      message,
      chance: brain.getChaosChance(message.guild.id),
      channelAllowed: allowed,
      generateText: (guildId) => brain.generateText(guildId),
      send: (content) => message.channel.send({ content, allowedMentions: { parse: [] } }),
    });
    if (chaosResult.triggered) return;

    const chance = brain.getChance(message.guild.id);
    if (chance <= 0) return;

    const lastReply = channelCooldowns.get(message.channel.id) || 0;
    if (Date.now() - lastReply < RANDOM_REPLY_COOLDOWN_MS) return;
    if (Math.random() * 100 >= chance) return;

    const reply = brain.generateText(message.guild.id);
    if (!reply) return;

    channelCooldowns.set(message.channel.id, Date.now());
    await message.reply({ content: reply, allowedMentions: { parse: [] } });
  } catch (error) {
    console.error('messageCreate error:', error.message);
  }
});

client.on('error', (error) => console.error('Client error:', error));
process.on('unhandledRejection', (error) => console.error('Unhandled rejection:', error));

client.login(TOKEN);
