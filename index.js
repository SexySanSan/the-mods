
require("dotenv").config();

const { Client, GatewayIntentBits } = require("discord.js");

const {
  joinVoiceChannel
} = require("@discordjs/voice");

const commands = require("./commands");
const { activateJail, releaseAll, releaseMember } = require("./jail");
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

// Kick every person out of the voice channel. The bot stays to keep listening.
async function disconnectEveryone(channel) {
  const people = [...channel.members.values()].filter(m => !m.user.bot);
  await Promise.all(people.map(member =>
    member.voice.disconnect()
      .catch(error => console.error("Could not disconnect", member.id, error.message))
  ));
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

    listen(connection, async (userId, keyword) => {
      // The bot may have been moved since /join, so look the channel up now.
      const current = channel.guild.channels.cache.get(connection.joinConfig.channelId);
      if (!current) return;

      if (keyword === "STOP") {
        console.log(`Stop heard from ${userId}`);
        await Promise.all([
          disconnectEveryone(current),
          releaseMember(current.guild.id, userId)
        ]);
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
