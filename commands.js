const { SlashCommandBuilder } = require("discord.js");

module.exports = [
  new SlashCommandBuilder()
    .setName("join")
    .setDescription("Make PTT Jail join your voice channel"),

  new SlashCommandBuilder()
    .setName("jailtest")
    .setDescription("Test PTT Jail for 30 seconds")
].map(command => command.toJSON());
