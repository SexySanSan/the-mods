
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  REST,
  Routes,
  ApplicationFlags
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  entersState,
  VoiceConnectionStatus
} = require("@discordjs/voice");

const commands = require("./commands");
const { OWNER_ID, isImmune, toggleImmune, tellImmune, restoreImmune } = require("./immune");
const { activateJail, release, releaseAll, releaseMember } = require("./jail");
const { listen } = require("./listen");
const { playSong } = require("./song");
const { haunt, sayScary } = require("./scary");
const { chat } = require("./chat");
const { donnie } = require("./donnie");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages
  ]
});

// Add the slash commands to a server, so no manual step is needed.
async function registerCommands(guild) {
  try {
    await guild.commands.set(commands);
    console.log(`Slash commands registered in ${guild.name}`);
  } catch (error) {
    console.error(`Could not register commands in ${guild.name}:`, error.message);
  }
}

// People being moved right now, so a second "stop" can't strand them.
const bouncing = new Set();
// People on their way back from a bounce, who aren't new to the call.
const returning = new Set();

// Move someone to a random other voice channel and straight back.
async function bounce(channel, userId) {
  const member = channel.members.get(userId);
  if (!member || bouncing.has(userId) || isImmune(userId)) return;

  const { guild } = channel;
  const needed = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.Connect,
    PermissionFlagsBits.MoveMembers
  ];
  const others = [...guild.channels.cache.values()].filter(other =>
    other.type === ChannelType.GuildVoice &&
    other.id !== channel.id &&
    other.id !== guild.afkChannelId &&
    other.permissionsFor(guild.members.me).has(needed) &&
    other.permissionsFor(member).has(PermissionFlagsBits.Connect)
  );
  if (others.length === 0) {
    console.log("No other voice channel to move to");
    return;
  }

  bouncing.add(userId);
  try {
    await member.voice.setChannel(others[Math.floor(Math.random() * others.length)]);
    await new Promise(resolve => setTimeout(resolve, 1000));
    returning.add(userId);
    await member.voice.setChannel(channel);
  } catch (error) {
    returning.delete(userId);
    console.error("Could not move", userId, error.message);
  } finally {
    bouncing.delete(userId);
  }
}

const wired = new WeakSet();

// Join (or move to) a voice channel and start listening.
function connect(channel) {
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false
  });

  // Moving reuses the connection, so only set it up once.
  if (wired.has(connection)) return;
  wired.add(connection);

  connection.on("error", error => console.error("Voice error:", error.message));

  // Tell a move apart from being disconnected, so it can join again later.
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000)
      ]);
    } catch {
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    }
  });

  listen(connection, async (userId, keyword) => {
    // The bot may have been moved since /join, so look the channel up now.
    const current = channel.guild.channels.cache.get(connection.joinConfig.channelId);
    if (!current) return;

    // Someone said "the mods", which is his name.
    if (keyword === "NAME") {
      console.log(`Name heard from ${userId}`);
      sayScary(connection, true);
      return;
    }

    if (keyword === "BOT") {
      console.log(`Bot heard from ${userId}`);
      const on = toggleImmune(userId);
      if (on === null) return;
      // Already in jail? Let them out now.
      if (on) await releaseMember(current.guild.id, userId);
      const member = current.members.get(userId);
      if (member) await tellImmune(member, on);
      return;
    }

    if (keyword === "STOP") {
      console.log(`Stop heard from ${userId}`);
      await releaseMember(current.guild.id, userId);
      // Everyone but the speaker (and bots) gets moved out and back.
      const others = [...current.members.values()].filter(m => !m.user.bot && m.id !== userId);
      await Promise.all(others.map(m => bounce(current, m.id)));
      return;
    }

    if (keyword === "JOB") {
      console.log(`Banned word heard from ${userId}`);
      const member = current.members.get(userId);
      if (!member || isImmune(userId)) return;
      await current.send(`<@${userId}> that word is banned`)
        .catch(error => console.error("Could not announce:", error.message));
      await member.voice.disconnect("Said a banned word");
      return;
    }

    if (keyword === "DONNIE") {
      console.log(`Donnie heard from ${userId}`);
      await donnie(client);
      return;
    }

    if (keyword === "SORRY") {
      console.log(`Sorry heard from ${userId}`);
      await release(current.guild.id);
      return;
    }

    console.log(`Jail phrase heard from ${userId}`);
    // Whoever said the trigger word stays free.
    const jailed = await activateJail(current, userId);
    if (jailed === 0) return;

    const people = jailed === 1 ? "1 person is" : `${jailed} people are`;
    await current.send(`Push to talk jail! ${people} in push to talk for 30 seconds. <@${userId}> is exempt.`)
      .catch(error => console.error("Could not announce:", error.message));
  });
}

const EMPTY_MS = 60000;

// Servers where the bot's channel is empty and it's waiting to leave.
const emptyTimers = new Map();

const peopleIn = channel => channel.members.filter(member => !member.user.bot).size;

// The voice channel with the most people, if anyone is in one.
function busiestChannel(guild) {
  return [...guild.channels.cache.values()]
    .filter(channel =>
      channel.type === ChannelType.GuildVoice &&
      channel.id !== guild.afkChannelId &&
      channel.joinable &&
      peopleIn(channel) > 0
    )
    .sort((a, b) => peopleIn(b) - peopleIn(a))[0];
}

// Join when not in a call, and leave once the call has been empty for a minute.
function updateVoice(guild) {
  if (!getVoiceConnection(guild.id)) {
    clearTimeout(emptyTimers.get(guild.id));
    emptyTimers.delete(guild.id);

    const target = busiestChannel(guild);
    if (target) {
      console.log(`Joining ${target.name}`);
      connect(target);
    }
    return;
  }

  const channel = guild.members.me?.voice.channel;
  if (!channel) return;

  if (peopleIn(channel) > 0) {
    clearTimeout(emptyTimers.get(guild.id));
    emptyTimers.delete(guild.id);
  } else if (!emptyTimers.has(guild.id)) {
    emptyTimers.set(guild.id, setTimeout(() => leaveEmpty(guild), EMPTY_MS));
  }
}

function leaveEmpty(guild) {
  emptyTimers.delete(guild.id);

  const connection = getVoiceConnection(guild.id);
  const channel = guild.members.me?.voice.channel;
  if (!connection || !channel || peopleIn(channel) > 0) return;

  // Go straight to another call if there is one.
  const target = busiestChannel(guild);
  if (target) {
    console.log(`Moving from empty ${channel.name} to ${target.name}`);
    connect(target);
  } else {
    console.log(`Leaving ${channel.name}, empty for a minute`);
    connection.destroy();
  }
}

// Calls the bot is in that have someone to hear it.
const occupiedCalls = () => client.guilds.cache
  .filter(guild => {
    const channel = guild.members.me?.voice.channel;
    return channel && peopleIn(channel) > 0;
  })
  .map(guild => getVoiceConnection(guild.id))
  .filter(Boolean);

client.once("ready", async () => {
  console.log(`PTT Jail online as ${client.user.tag}`);
  await restoreImmune(client);
  client.guilds.cache.forEach(updateVoice);
  haunt(occupiedCalls);
  await Promise.all(client.guilds.cache.map(registerCommands));
});

client.on("guildCreate", registerCommands);

client.on("messageCreate", chat);

client.on("voiceStateUpdate", (oldState, newState) => {
  updateVoice(newState.guild);

  // Muting and the like also land here, so only count a change of channel.
  if (!newState.channelId || oldState.channelId === newState.channelId) return;
  if (newState.member?.user.bot || returning.delete(newState.id)) return;
  if (isImmune(newState.id)) return;

  const connection = getVoiceConnection(newState.guild.id);
  if (connection?.joinConfig.channelId === newState.channelId) playSong(connection);
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "join") {
    const channel = interaction.member.voice.channel;

    if (!channel) {
      return interaction.reply({
        content: "Join a voice channel first!",
        ephemeral: true
      });
    }

    connect(channel);

    await interaction.reply("PTT Jail joined and is listening. Say \"admin\" to put everyone else in push to talk.");
  }

  // Only sexysansan09 can use this. The replies are private.
  if (interaction.commandName === "speak") {
    const reply = content => interaction.reply({ content, ephemeral: true });
    if (interaction.user.id !== OWNER_ID) return reply("He doesn't answer to you.");

    // Speak in the call he's already in, or else join yours.
    let connection = getVoiceConnection(interaction.guildId);
    if (!connection) {
      const channel = interaction.member.voice.channel;
      if (!channel) return reply("Join a voice channel first!");
      connect(channel);
      connection = getVoiceConnection(interaction.guildId);
    }

    sayScary(connection, true);
    return reply("He speaks.");
  }

  if (interaction.commandName === "jailtest") {
    const channel = interaction.member.voice.channel;

    if (!channel) {
      return interaction.reply({
        content: "Join a voice channel first!",
        ephemeral: true
      });
    }

    await interaction.reply("Testing PTT Jail for 30 seconds!");
    await activateJail(channel, interaction.user.id);
  }
});

// Give roles back before a restart or redeploy stops the bot.
process.once("SIGTERM", async () => {
  await releaseAll();
  await client.destroy();
  process.exit(0);
});

// Reading every message needs the "Message Content Intent" switch in Discord's
// developer portal. Asking for it while it's off stops the bot logging in, so
// check first. Without it he only hears messages that @mention him.
async function start() {
  try {
    const app = await new REST().setToken(process.env.DISCORD_TOKEN).get(Routes.currentApplication());
    const allowed = ApplicationFlags.GatewayMessageContent | ApplicationFlags.GatewayMessageContentLimited;
    if (app.flags & allowed) {
      client.options.intents = client.options.intents.add(GatewayIntentBits.MessageContent);
    } else {
      console.log("Message Content Intent is off, so he only answers @mentions");
    }
  } catch (error) {
    console.error("Could not check the Message Content Intent:", error.message);
  }
  if (!process.env.GEMINI_API_KEY) console.log("GEMINI_API_KEY is missing, so he won't chat in text");
  await client.login(process.env.DISCORD_TOKEN);
}

start();
