
require("dotenv").config();

const { Client, GatewayIntentBits } = require("discord.js");

const {
  joinVoiceChannel
} = require("@discordjs/voice");

const commands = require("./commands");
const { activateJail, releaseAll } = require("./jail");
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

client.once("ready", async () => {
  console.log(`PTT Jail online as ${client.user.tag}`);
  await Promise.all(client.guilds.cache.map(registerCommands));
});

client.on("guildCreate", registerCommands);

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

    const hearing = listen(connection, async userId => {
      // The bot may have been moved since /join, so look the channel up now.
      const current = channel.guild.channels.cache.get(connection.joinConfig.channelId);
      if (!current) return;

      console.log(`Jail phrase heard from ${userId}`);
      current.send("Push to talk jail! Roles are gone for 30 seconds.")
        .catch(error => console.error("Could not announce:", error.message));
      await activateJail(current);
    });

    await interaction.reply(hearing
      ? "PTT Jail joined and is listening. Say \"mods push to talk jail\"."
      : "PTT Jail joined, but can't listen: OPENAI_API_KEY is not set.");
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

// Give roles back before a restart or redeploy stops the bot.
process.once("SIGTERM", async () => {
  await releaseAll();
  await client.destroy();
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);
