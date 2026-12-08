const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType,
  InteractionContextType, ApplicationIntegrationType
} = require("discord.js");

const roleOption = (option, name, description) =>
  option.setName(name).setDescription(description).setRequired(true);

const channelOption = (option, name, description) =>
  option.setName(name).setDescription(description)
    .addChannelTypes(ChannelType.GuildText).setRequired(true);

const setupGroup = (name, description, includeChannel = true) => {
  const group = new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .addSubcommand(s => s.setName("perms")
      .setDescription("Set the role allowed to use this record command.")
      .addRoleOption(o => roleOption(o, "role", "Authorized role.")));
  if (includeChannel) {
    group.addSubcommand(s => s.setName("channel")
      .setDescription("Set the channel where records are posted.")
      .addChannelOption(o => channelOption(o, "channel", "Record channel.")));
  }
  return group;
};

module.exports = [
  new SlashCommandBuilder().setName("ping").setDescription("Check bot connectivity."),
  new SlashCommandBuilder()
    .setName("appeal")
    .setDescription("Submit an appeal to the ISD.")
    .setContexts(InteractionContextType.BotDM)
    .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    .addStringOption(o => o.setName("reason").setDescription("Explain why you are appealing.").setRequired(true).setMaxLength(1500)),
  new SlashCommandBuilder()
    .setName("appealsetup")
    .setDescription("Configure the appeal system.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("role").setDescription("Set the Moderator role for appeals.")
      .addRoleOption(o => roleOption(o, "role", "Role allowed to view and handle appeals.")))
    .addSubcommand(s => s.setName("category").setDescription("Set the private category for appeal channels.")
      .addChannelOption(o => o.setName("category").setDescription("Appeal category.").addChannelTypes(ChannelType.GuildCategory).setRequired(true))),
  new SlashCommandBuilder()
    .setName("config")
    .setDescription("Configure ISD.utils.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("suggestions-channel")
      .setDescription("Choose the suggestions channel.")
      .addChannelOption(o => channelOption(o, "channel", "Suggestions channel.")))
    .addSubcommand(s => s.setName("top-suggestions-channel")
      .setDescription("Choose where popular suggestions are posted.")
      .addChannelOption(o => channelOption(o, "channel", "Top suggestions channel.")))
    .addSubcommand(s => s.setName("top-suggestions")
      .setDescription("Enable or disable automatic top-suggestion posts.")
      .addBooleanOption(o => o.setName("enabled").setDescription("Enable automatic posting.").setRequired(true))),
  new SlashCommandBuilder()
    .setName("infprosetup")
    .setDescription("Configure record permissions and posting channels.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommandGroup(g => g.setName("infraction").setDescription("Infraction settings.")
      .addSubcommand(s => s.setName("perms").setDescription("Set who can issue infractions.")
        .addRoleOption(o => roleOption(o, "role", "Authorized role.")))
      .addSubcommand(s => s.setName("channel").setDescription("Set where infractions are posted.")
        .addChannelOption(o => channelOption(o, "channel", "Infraction channel."))))
    .addSubcommandGroup(g => g.setName("promotion").setDescription("Promotion settings.")
      .addSubcommand(s => s.setName("perms").setDescription("Set who can issue promotions.")
        .addRoleOption(o => roleOption(o, "role", "Authorized role.")))
      .addSubcommand(s => s.setName("channel").setDescription("Set where promotions are posted.")
        .addChannelOption(o => channelOption(o, "channel", "Promotion channel."))))
    .addSubcommandGroup(g => g.setName("record").setDescription("Record lookup settings.")
      .addSubcommand(s => s.setName("perms").setDescription("Set who can look up records.")
        .addRoleOption(o => roleOption(o, "role", "Authorized role.")))),
  new SlashCommandBuilder()
    .setName("infraction")
    .setDescription("Issue an infraction record.")
    .addUserOption(o => o.setName("user").setDescription("Member receiving the infraction.").setRequired(true))
    .addStringOption(o => o.setName("type").setDescription("Infraction type.")
      .setRequired(true).addChoices(
        { name: "Warned", value: "Warned" },
        { name: "Striked", value: "Striked" },
        { name: "Demoted", value: "Demoted" },
        { name: "Suspended", value: "Suspended" },
        { name: "Terminated", value: "Terminated" },
        { name: "Blacklisted", value: "Blacklisted" }
      ))
    .addStringOption(o => o.setName("reason").setDescription("Reason for the infraction.").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder()
    .setName("promotion")
    .setDescription("Issue a promotion record.")
    .addUserOption(o => o.setName("user").setDescription("Member receiving the promotion.").setRequired(true))
    .addStringOption(o => o.setName("rank").setDescription("New rank or position.").setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName("reason").setDescription("Reason for the promotion.").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder()
    .setName("record")
    .setDescription("Privately view a member's infraction and promotion records.")
    .addUserOption(o => o.setName("user").setDescription("Member whose records you want to view.").setRequired(true))
].map(command => command.toJSON());
