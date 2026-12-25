
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  ChannelType
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection
} = require("@discordjs/voice");

const commands = require("./commands");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers
  ]
});

const jailTimers = new Map();

// Add the slash commands to a server, so no manual step is needed.
async function registerCommands(guild) {
  try {
    await guild.commands.set(commands);
    console.log(`Slash commands registered in ${guild.name}`);
  } catch (error) {
    console.error(`Could not register commands in ${guild.name}:`, error.message);
  }
}

client.once("ready", async () => {
  console.log(`PTT Jail online as ${client.user.tag}`);
  await Promise.all(client.guilds.cache.map(registerCommands));
});

client.on("guildCreate", registerCommands);

// Temporary restriction: mute everyone in the voice channel.
// This does not remove roles or change server-wide permissions.
async function activateJail(channel) {
  if (jailTimers.has(channel.id)) return;

  const members = [...channel.members.values()]
    .filter(member => !member.user.bot);

  const changed = [];

  for (const member of members) {
    if (member.voice.serverMute) continue;

    try {
      await member.voice.setMute(true, "PTT Jail activated");
      changed.push(member.id);
    } catch (error) {
      console.error("Could not mute", member.id, error.message);
    }
  }

  console.log("PTT Jail activated!");

  const timer = setTimeout(async () => {
    for (const id of changed) {
      const member = await channel.guild.members.fetch(id)
        .catch(() => null);

      if (!member || !member.voice.channelId) continue;

      try {
        await member.voice.setMute(false, "PTT Jail released");
      } catch (error) {
        console.error(error.message);
      }
    }

    jailTimers.delete(channel.id);
    console.log("PTT Jail released!");
  }, 30000);

  jailTimers.set(channel.id, timer);
}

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

    joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false
    });

    await interaction.reply("PTT Jail joined your voice channel!");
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
    await activateJail(channel);
  }
});

client.login(process.env.DISCORD_TOKEN);
