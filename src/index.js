require("dotenv").config();
const {
  Client, Events, GatewayIntentBits, EmbedBuilder, MessageFlags, PermissionFlagsBits
} = require("discord.js");
const db = require("./database");

if (!process.env.DISCORD_TOKEN) throw new Error("DISCORD_TOKEN is missing from .env");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
});

client.once(Events.ClientReady, c => {
  db.cleanupRecords();
  setInterval(() => db.cleanupRecords(), 60 * 60 * 1000);
  console.log(`Ready: ${c.user.tag}`);
});

function memberHasRole(interaction, roleId) {
  if (!roleId) return false;
  const roles = interaction.member?.roles;
  return Array.isArray(roles) ? roles.includes(roleId) : Boolean(roles?.cache?.has(roleId));
}

async function canChangeRoles(guild, member, roles) {
  const me = await guild.members.fetchMe();
  return me.permissions.has(PermissionFlagsBits.ManageRoles) &&
    member.id !== guild.ownerId &&
    member.roles.highest.comparePositionTo(me.roles.highest) < 0 &&
    roles.every(role => role && role.id !== guild.id && !role.managed &&
      role.comparePositionTo(me.roles.highest) < 0);
}

function makeRecordEmbed({ isInfraction, targetId, issuerId, category, reason, previousRank }) {
  const now = Math.floor(Date.now() / 1000);
  const embed = new EmbedBuilder()
    .setTitle(isInfraction ? "Infraction Record" : "Promotion Notice")
    .setColor(isInfraction ? 0xD97706 : 0x16A34A)
    .addFields(
      { name: "Personnel", value: `<@${targetId}>`, inline: true },
      ...(isInfraction ? [{ name: "Type", value: category, inline: true }] : [
        ...(previousRank ? [{ name: "Previous Rank", value: previousRank, inline: true }] : []),
        { name: "New Rank", value: category, inline: true }
      ]),
      { name: "Reason", value: reason },
      { name: "Signed", value: `<@${issuerId}>`, inline: true },
      { name: "Date", value: `<t:${now}:F>`, inline: true }
    );
  return { embed, timestamp: now };
}

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  try {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "This command can only be used in a server.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "ping") {
      await interaction.reply({ content: "Pong!", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "infprosetup") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Manage Server permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const group = interaction.options.getSubcommandGroup();
      const action = interaction.options.getSubcommand();
      if (action === "perms") {
        const role = interaction.options.getRole("role", true);
        if (group === "infraction") db.setInfractionRole(interaction.guildId, role.id);
        if (group === "promotion") db.setPromotionRole(interaction.guildId, role.id);
        if (group === "record") db.setRecordRole(interaction.guildId, role.id);
        await interaction.reply({ content: `${group} permissions assigned to ${role}.`, flags: MessageFlags.Ephemeral });
      } else {
        const channel = interaction.options.getChannel("channel", true);
        if (group === "infraction") db.setInfractionChannel(interaction.guildId, channel.id);
        if (group === "promotion") db.setPromotionChannel(interaction.guildId, channel.id);
        await interaction.reply({ content: `${group} records will be posted in <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (interaction.commandName === "recordcancel") {
      const roleId = db.getRecordRole(interaction.guildId);
      if (!memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "Record permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const id = interaction.options.getInteger("id", true);
      const reason = interaction.options.getString("reason", true);
      const result = db.cancelRecord(interaction.guildId, id, interaction.user.id, reason);
      await interaction.reply({
        content: result.changes ? `Record #${id} cancelled. Roles were not changed.` : "Record not found or already cancelled.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.commandName === "demotion") {
      const roleId = db.getInfractionRole(interaction.guildId);
      if (!memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "Infraction permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const channelId = db.getInfractionChannel(interaction.guildId);
      const channel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || !channel.send) {
        await interaction.reply({ content: "Infraction channel unavailable.", flags: MessageFlags.Ephemeral });
        return;
      }
      const target = interaction.options.getUser("user", true);
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      const remove = interaction.options.getRole("remove", true);
      const grant = interaction.options.getRole("grant", true);
      const reason = interaction.options.getString("reason", true);
      if (!member || remove.id === grant.id || !member.roles.cache.has(remove.id) ||
          !(await canChangeRoles(interaction.guild, member, [remove, grant]))) {
        await interaction.reply({ content: "Cannot change these roles. Check role hierarchy and the current role.", flags: MessageFlags.Ephemeral });
        return;
      }
      try {
        await member.roles.add(grant, `Demotion by ${interaction.user.id}`);
        await member.roles.remove(remove, `Demotion by ${interaction.user.id}`);
      } catch (error) {
        console.error("Demotion role update failed:", error);
        await interaction.reply({ content: "Could not update the member's roles. No record was created.", flags: MessageFlags.Ephemeral });
        return;
      }
      db.addRecord({ guildId: interaction.guildId, targetId: target.id, issuerId: interaction.user.id,
        recordType: "infraction", category: "Demoted", reason });
      const { embed } = makeRecordEmbed({
        isInfraction: true, targetId: target.id, issuerId: interaction.user.id,
        category: "Demoted", reason
      });
      embed.addFields({ name: "Removed rank", value: remove.name, inline: true }, { name: "New rank", value: grant.name, inline: true });
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      await target.send({ embeds: [embed] }).catch(() => {});
      await interaction.reply({ content: "Demotion recorded.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "infraction" || interaction.commandName === "promotion") {
      const isInfraction = interaction.commandName === "infraction";
      const roleId = isInfraction ? db.getInfractionRole(interaction.guildId) : db.getPromotionRole(interaction.guildId);
      const channelId = isInfraction ? db.getInfractionChannel(interaction.guildId) : db.getPromotionChannel(interaction.guildId);
      if (!memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "You do not have the configured role to issue this record.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (!channelId) {
        await interaction.reply({ content: "The record channel has not been configured.", flags: MessageFlags.Ephemeral });
        return;
      }
      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased() || !channel.send) {
        await interaction.reply({ content: "The configured record channel is unavailable.", flags: MessageFlags.Ephemeral });
        return;
      }

      const target = interaction.options.getUser("user", true);
      const reason = interaction.options.getString("reason", true);
      let category;
      if (isInfraction) {
        category = interaction.options.getString("type", true);
        const remove = interaction.options.getRole("remove");
        if (remove) {
          const member = await interaction.guild.members.fetch(target.id).catch(() => null);
          if (!member || !(await canChangeRoles(interaction.guild, member, [remove]))) {
            await interaction.reply({ content: "Cannot remove this role. Check role hierarchy.", flags: MessageFlags.Ephemeral });
            return;
          }
          try {
            await member.roles.remove(remove, `Infraction by ${interaction.user.id}`);
          } catch (error) {
            await interaction.reply({ content: "Could not remove the selected role. No record was created.", flags: MessageFlags.Ephemeral });
            return;
          }
        }
      } else {
        const promotionRole = interaction.options.getRole("role", true);
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (!member || !(await canChangeRoles(interaction.guild, member, [promotionRole]))) {
          await interaction.reply({ content: "Unable to grant this role. Check the bot's Manage Roles permission and role hierarchy.", flags: MessageFlags.Ephemeral });
          return;
        }
        try {
          await member.roles.add(promotionRole, `Promotion issued by ${interaction.user.id}`);
        } catch (error) {
          console.error("Promotion role grant failed:", error);
          await interaction.reply({ content: "Could not grant the promotion role. No record was created.", flags: MessageFlags.Ephemeral });
          return;
        }
        category = promotionRole.name;
      }

      const { embed, timestamp } = makeRecordEmbed({
        isInfraction, targetId: target.id, issuerId: interaction.user.id, category, reason
      });
      db.addRecord({
        guildId: interaction.guildId, targetId: target.id, issuerId: interaction.user.id,
        recordType: isInfraction ? "infraction" : "promotion", category, reason
      });
      await channel.send({
        content: `<@${target.id}>`, embeds: [embed],
        allowedMentions: { users: [target.id] }
      });
      await target.send({ embeds: [embed] }).catch(() => {});
      await interaction.reply({
        content: `${isInfraction ? "Infraction" : "Promotion"} record created for <@${target.id}> at <t:${timestamp}:F>.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.commandName === "record") {
      const roleId = db.getRecordRole(interaction.guildId);
      if (!memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "You do not have the configured record-lookup role.", flags: MessageFlags.Ephemeral });
        return;
      }
      const target = interaction.options.getUser("user", true);
      const records = db.getRecords(interaction.guildId, target.id);
      if (!records.length) {
        await interaction.reply({ content: `No recent records found for <@${target.id}>.`, flags: MessageFlags.Ephemeral });
        return;
      }
      const description = records.map(r => {
        const type = r.record_type === "infraction" ? "Infraction" : "Promotion";
        const unix = Math.floor(new Date(r.created_at.replace(" ", "T") + "Z").getTime() / 1000);
        return `**#${r.id} · ${type} · ${r.category}**\nSigned: <@${r.issuer_user_id}> · <t:${unix}:F>\nReason: ${r.reason}`;
      }).join("\n\n");
      await interaction.reply({
        content: `Records for <@${target.id}> (latest 14 days):\n${description.slice(0, 1900)}`,
        flags: MessageFlags.Ephemeral
      });
    }
  } catch (error) {
    console.error("Command error:", error);
    const payload = { content: "An error occurred. Check the bot logs.", flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }
});

client.login(process.env.DISCORD_TOKEN);
