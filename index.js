
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection
} = require("@discordjs/voice");

const commands = require("./commands");
const { activateJail, release, releaseAll, releaseMember } = require("./jail");
const { listen } = require("./listen");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers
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

// Leave the call once only bots are left in it.
function leaveIfEmpty(guild) {
  // Someone being bounced is only gone for a second.
  if (bouncing.size > 0) return;

  const connection = getVoiceConnection(guild.id);
  const channel = guild.members.me?.voice.channel;
  if (!connection || !channel) return;
  if (channel.members.some(member => !member.user.bot)) return;

  console.log(`Leaving ${channel.name}, nobody is left`);
  connection.destroy();
}

// Move someone to a random other voice channel and straight back.
async function bounce(channel, userId) {
  const member = channel.members.get(userId);
  if (!member || bouncing.has(userId)) return;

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
    await member.voice.setChannel(channel);
  } catch (error) {
    console.error("Could not move", userId, error.message);
  } finally {
    bouncing.delete(userId);
    // In case everyone else left while they were away.
    leaveIfEmpty(guild);
  }
}

client.once("ready", async () => {
  console.log(`PTT Jail online as ${client.user.tag}`);
  await Promise.all(client.guilds.cache.map(registerCommands));
});

client.on("guildCreate", registerCommands);

client.on("voiceStateUpdate", (oldState, newState) => leaveIfEmpty(newState.guild));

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

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false
    });

    connection.on("error", error => console.error("Voice error:", error.message));

    listen(connection, async (userId, keyword) => {
      // The bot may have been moved since /join, so look the channel up now.
      const current = channel.guild.channels.cache.get(connection.joinConfig.channelId);
      if (!current) return;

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
        if (!member) return;
        await current.send(`<@${userId}> that word is banned`)
          .catch(error => console.error("Could not announce:", error.message));
        await member.voice.disconnect("Said a banned word");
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

    await interaction.reply("PTT Jail joined and is listening. Say \"admin\" to put everyone else in push to talk.");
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

client.login(process.env.DISCORD_TOKEN);
