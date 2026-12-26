const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

module.exports = [
  new SlashCommandBuilder()
    .setName("join")
    .setDescription("Make PTT Jail join your voice channel"),

  new SlashCommandBuilder()
    .setName("speak")
    .setDescription("Make him say something"),

  new SlashCommandBuilder()
    .setName("jailtest")
    .setDescription("Test PTT Jail for 30 seconds")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
].map(command => command.toJSON());
