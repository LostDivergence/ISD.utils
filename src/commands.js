const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType
} = require("discord.js");

const roleOption = (option, name, description) =>
  option.setName(name).setDescription(description).setRequired(true);

const channelOption = (option, name, description) =>
  option.setName(name).setDescription(description)
    .addChannelTypes(ChannelType.GuildText).setRequired(true);

module.exports = [
  new SlashCommandBuilder()
    .setName("deploy")
    .setDescription("Create a deployment announcement.")
    .addStringOption(o => o.setName("operation").setDescription("Operation name.").setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName("server").setDescription("Server name.").setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName("time").setDescription("YYYY-MM-DD HH:mm (Korea time).").setRequired(true).setMaxLength(16))
    .addRoleOption(o => o.setName("role").setDescription("Optional role required to join.")),

  new SlashCommandBuilder()
    .setName("depsetup")
    .setDescription("Configure deployment announcements.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("channel").setDescription("Set deployment announcement channel.")
      .addChannelOption(o => channelOption(o, "channel", "Deployment channel.")))
    .addSubcommand(s => s.setName("permission").setDescription("Set authorized deployment role.")
      .addRoleOption(o => roleOption(o, "role", "Authorized role.")))
    .addSubcommand(s => s.setName("ping").setDescription("Set default ping role.")
      .addRoleOption(o => roleOption(o, "role", "Ping role.")))
    .addSubcommand(s => s.setName("view").setDescription("View deployment configuration."))
    .addSubcommand(s => s.setName("reset").setDescription("Reset deployment configuration.")),


  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check bot connectivity."),

  new SlashCommandBuilder()
    .setName("infprosetup")
    .setDescription("Configure personnel record permissions and channels.")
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
    .setName("recordcancel")
    .setDescription("Cancel an incorrect record without undoing role changes.")
    .addIntegerOption(o => o.setName("id").setDescription("Record ID.").setRequired(true).setMinValue(1))
    .addStringOption(o => o.setName("reason").setDescription("Cancellation reason.").setRequired(true).setMaxLength(1000)),

  new SlashCommandBuilder()
    .setName("demotion")
    .setDescription("Remove a role and grant a lower rank.")
    .addUserOption(o => o.setName("user").setDescription("Member receiving the demotion.").setRequired(true))
    .addRoleOption(o => roleOption(o, "remove", "Current rank to remove."))
    .addRoleOption(o => roleOption(o, "grant", "Lower rank to grant."))
    .addStringOption(o => o.setName("reason").setDescription("Reason for demotion.").setRequired(true).setMaxLength(1000)),

  new SlashCommandBuilder()
    .setName("infraction")
    .setDescription("Issue an infraction record.")
    .addUserOption(o => o.setName("user").setDescription("Member receiving the infraction.").setRequired(true))
    .addStringOption(o => o.setName("type").setDescription("Infraction type.").setRequired(true).addChoices(
      { name: "Warned", value: "Warned" },
      { name: "Striked", value: "Striked" },
      { name: "Demoted", value: "Demoted" },
      { name: "Suspended", value: "Suspended" },
      { name: "Terminated", value: "Terminated" },
      { name: "Blacklisted", value: "Blacklisted" }
    ))
    .addStringOption(o => o.setName("reason").setDescription("Reason for the infraction.").setRequired(true).setMaxLength(1000))
    .addRoleOption(o => o.setName("remove").setDescription("Optional role to remove from the member.")),

  new SlashCommandBuilder()
    .setName("promotion")
    .setDescription("Issue a promotion record.")
    .addUserOption(o => o.setName("user").setDescription("Member receiving the promotion.").setRequired(true))
    .addRoleOption(o => roleOption(o, "role", "Role to grant for the promotion."))
    .addStringOption(o => o.setName("reason").setDescription("Reason for the promotion.").setRequired(true).setMaxLength(1000)),

  new SlashCommandBuilder()
    .setName("record")
    .setDescription("Privately view a member's infraction and promotion records.")
    .addUserOption(o => o.setName("user").setDescription("Member whose records you want to view.").setRequired(true))
].map(command => command.toJSON());
