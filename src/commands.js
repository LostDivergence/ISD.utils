const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");

module.exports = [
  new SlashCommandBuilder().setName("ping").setDescription("Check bot connectivity."),
  new SlashCommandBuilder().setName("topsuggestions").setDescription("Show the highest-rated suggestions."),
  new SlashCommandBuilder()
    .setName("config")
    .setDescription("Configure ISD.utils.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("suggestions-channel")
      .setDescription("Choose the suggestions channel.")
      .addChannelOption(o => o.setName("channel").setDescription("Suggestions channel.")
        .addChannelTypes(ChannelType.GuildText).setRequired(true)))
].map(command => command.toJSON());
