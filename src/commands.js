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
        .addChannelTypes(ChannelType.GuildText).setRequired(true))),
  new SlashCommandBuilder()
    .setName("infprosetup")
    .setDescription("Configure which roles can issue infractions and promotions.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("infraction")
      .setDescription("Set the role allowed to issue infractions.")
      .addRoleOption(o => o.setName("role").setDescription("Authorized infraction role.").setRequired(true)))
    .addSubcommand(s => s.setName("promotion")
      .setDescription("Set the role allowed to issue promotions.")
      .addRoleOption(o => o.setName("role").setDescription("Authorized promotion role.").setRequired(true)))
].map(command => command.toJSON());
