require("dotenv").config();
const {
  Client, Events, GatewayIntentBits, EmbedBuilder, MessageFlags, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,\n  ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require("discord.js");
const db = require("./database");

function buildDeploymentEmbed(deployment) {
  const participants = JSON.parse(deployment.participant_ids || "[]");
  return new EmbedBuilder()
    .setColor(deployment.status === "Active" ? 0x2563EB : 0x6B7280)
    .setTitle("Deployment")
    .addFields(
      { name: "Operation", value: deployment.operation, inline: true },
      { name: "Server", value: deployment.server, inline: true },
      { name: "Started by", value: `<@${deployment.creator_id}>`, inline: true },
      { name: "Start Time", value: `<t:${deployment.planned_start}:F>`, inline: false },
      { name: "Countdown", value: `<t:${deployment.planned_start}:R>`, inline: true },
      { name: "Required Role", value: deployment.required_role_id ? `<@&${deployment.required_role_id}>` : "None", inline: true },
      { name: "Status", value: deployment.status, inline: true },
      { name: "Participants", value: String(participants.length), inline: true },
      ...(deployment.status === "Ended" ? [
        { name: "Ended By", value: `<@${deployment.ended_by}>`, inline: true },
        { name: "Ended At", value: `<t:${deployment.ended_at}:F>`, inline: true }
      ] : [])
    )
    .setFooter({ text: `Deployment ID: ${deployment.id}` });
}

function buildDeploymentButtons(id, status) {
  if (status !== "Active") return [];
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`deployment:join:${id}`).setLabel("Join").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`deployment:leave:${id}`).setLabel("Leave").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`deployment:participants:${id}`).setLabel("Participants").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`deployment:end:${id}`).setLabel("End Deployment").setStyle(ButtonStyle.Danger)
    )
  ];
}

function parseKoreaTime(input) {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2})$/.exec(input);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const utc = Date.UTC(y, mo - 1, d, h - 9, mi);
  const check = new Date(utc + 9 * 60 * 60 * 1000);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || check.getUTCHours() !== h || check.getUTCMinutes() !== mi) return null;
  return Math.floor(utc / 1000);
}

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
  if (interaction.isButton() && interaction.customId.startsWith("deployment:")) {
    try {
      const [, action, id] = interaction.customId.split(":");
      const dep = db.getDeployment(id);
      if (!dep || dep.guild_id !== interaction.guildId) return interaction.reply({ content: "Deployment not found.", flags: MessageFlags.Ephemeral });
      const participants = JSON.parse(dep.participant_ids || "[]");
      if (action === "join" || action === "leave") {
        if (dep.status !== "Active") return interaction.reply({ content: "This deployment has ended.", flags: MessageFlags.Ephemeral });
        if (action === "join" && dep.required_role_id && !memberHasRole(interaction, dep.required_role_id))
          return interaction.reply({ content: "You do not have the required role to join.", flags: MessageFlags.Ephemeral });
        const next = action === "join" ? [...new Set([...participants, interaction.user.id])] : participants.filter(x => x !== interaction.user.id);
        db.updateDeploymentParticipants(id, next);
        const fresh = db.getDeployment(id);
        const channel = await interaction.guild.channels.fetch(fresh.announcement_channel_id).catch(() => null);
        const message = channel ? await channel.messages.fetch(fresh.announcement_message_id).catch(() => null) : null;
        if (message) await message.edit({ embeds: [buildDeploymentEmbed(fresh)], components: buildDeploymentButtons(id, fresh.status) });
        return interaction.reply({ content: action === "join" ? "You joined the deployment." : "You left the deployment.", flags: MessageFlags.Ephemeral });
      }
      if (action === "participants") return interaction.reply({ content: participants.length ? participants.map(x => `<@${x}>`).join("\n") : "No participants yet.", allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
      const roleId = db.getDeploymentPermissionRole(interaction.guildId);
      if (!memberHasRole(interaction, roleId)) return interaction.reply({ content: "You do not have permission to end deployments.", flags: MessageFlags.Ephemeral });
      if (action === "end") {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`deployment:confirm:${id}`).setLabel("Confirm End").setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`deployment:cancel:${id}`).setLabel("Cancel").setStyle(ButtonStyle.Secondary)
        );
        return interaction.reply({ content: "Are you sure you want to end this deployment?", components: [row], flags: MessageFlags.Ephemeral });
      }
      if (action === "cancel") return interaction.update({ content: "Deployment end cancelled.", components: [] });
      if (action === "confirm") {
        const result = db.endDeployment(id, interaction.user.id, Math.floor(Date.now() / 1000));
        if (!result.changes) return interaction.update({ content: "This deployment has already ended.", components: [] });
        const ended = db.getDeployment(id);
        const thread = ended.thread_id ? await interaction.guild.channels.fetch(ended.thread_id).catch(() => null) : null;
        if (thread?.isThread()) await thread.setLocked(true).then(() => thread.setArchived(true)).catch(console.error);
        const channel = await interaction.guild.channels.fetch(ended.announcement_channel_id).catch(() => null);
        const message = channel ? await channel.messages.fetch(ended.announcement_message_id).catch(() => null) : null;
        if (message) await message.edit({ embeds: [buildDeploymentEmbed(ended)], components: [] });
        return interaction.update({ content: "Deployment ended and its thread was locked.", components: [] });
      }
    } catch (error) {
      console.error("Deployment button error:", error);
      if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: "Deployment action failed.", flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (!interaction.isChatInputCommand()) return;

  try {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "This command can only be used in a server.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "depsetup") {
      const action = interaction.options.getSubcommand();
      if (action === "channel") {
        const channel = interaction.options.getChannel("channel", true);
        db.setDeploymentChannel(interaction.guildId, channel.id);
        await interaction.reply({ content: `Deployment announcements will be posted in <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      } else if (action === "permission") {
        const role = interaction.options.getRole("role", true);
        db.setDeploymentPermissionRole(interaction.guildId, role.id);
        await interaction.reply({ content: `Deployment permissions assigned to ${role}.`, flags: MessageFlags.Ephemeral });
      } else if (action === "ping") {
        const role = interaction.options.getRole("role", true);
        db.setDeploymentPingRole(interaction.guildId, role.id);
        await interaction.reply({ content: `Deployment ping role set to ${role}.`, flags: MessageFlags.Ephemeral });
      } else if (action === "view") {
        const channel = db.getDeploymentChannel(interaction.guildId);
        const permission = db.getDeploymentPermissionRole(interaction.guildId);
        const ping = db.getDeploymentPingRole(interaction.guildId);
        await interaction.reply({ content: `**Deployment Configuration**\\nChannel: ${channel ? `<#${channel}>` : "Not set"}\\nPermission: ${permission ? `<@&${permission}>` : "Not set"}\\nPing: ${ping ? `<@&${ping}>` : "Not set"}`, flags: MessageFlags.Ephemeral });
      } else if (action === "reset") {
        db.resetDeploymentConfig(interaction.guildId);
        await interaction.reply({ content: "Deployment configuration reset. Note: this also clears other guild configuration values.", flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (interaction.commandName === "deploy") {
      const permissionRole = db.getDeploymentPermissionRole(interaction.guildId);
      if (!memberHasRole(interaction, permissionRole)) {
        await interaction.reply({ content: "You do not have the configured role to create deployments.", flags: MessageFlags.Ephemeral });
        return;
      }
      const channelId = db.getDeploymentChannel(interaction.guildId);
      const channel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || !channel.threads) {
        await interaction.reply({ content: "Configure a text channel with /depsetup channel first.", flags: MessageFlags.Ephemeral });
        return;
      }
      const plannedStart = parseKoreaTime(interaction.options.getString("time", true));
      if (!plannedStart || plannedStart <= Math.floor(Date.now() / 1000)) {
        await interaction.reply({ content: "Enter a valid future time as YYYY-MM-DD HH:mm (Korea time).", flags: MessageFlags.Ephemeral });
        return;
      }
      const operation = interaction.options.getString("operation", true);
      const server = interaction.options.getString("server", true);
      const requiredRole = interaction.options.getRole("role");
      const id = require("node:crypto").randomUUID().slice(0, 8);
      db.createDeployment({
        id, guildId: interaction.guildId, operation, server, creatorId: interaction.user.id,
        plannedStart, requiredRoleId: requiredRole?.id ?? null, channelId
      });
      const deployment = db.getDeployment(id);
      const pingRoleId = db.getDeploymentPingRole(interaction.guildId);
      const message = await channel.send({
        content: pingRoleId ? `<@&${pingRoleId}>` : undefined,
        embeds: [buildDeploymentEmbed(deployment)],
        components: buildDeploymentButtons(id, "Active"),
        allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] }
      });
      const thread = await message.startThread({ name: `Deployment · ${operation}`, autoArchiveDuration: 1440 });
      db.setDeploymentMessage(id, thread.id, message.id);
      await interaction.reply({ content: `Deployment created: ${message.url}\\nThread: <#${thread.id}>`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "depsetup") {
      const sub = interaction.options.getSubcommand();
      if (sub === "channel") { const x = interaction.options.getChannel("channel", true); db.setDeploymentChannel(interaction.guildId, x.id); return interaction.reply({ content: `Deployment channel set to ${x}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "permission") { const x = interaction.options.getRole("role", true); db.setDeploymentPermissionRole(interaction.guildId, x.id); return interaction.reply({ content: `Deployment permission role set to ${x}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "ping") { const x = interaction.options.getRole("role", true); db.setDeploymentPingRole(interaction.guildId, x.id); return interaction.reply({ content: `Deployment ping role set to ${x}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "view") {
        const ch = db.getDeploymentChannel(interaction.guildId), perm = db.getDeploymentPermissionRole(interaction.guildId), ping = db.getDeploymentPingRole(interaction.guildId);
        return interaction.reply({ content: `**Deployment Configuration**\nChannel: ${ch ? `<#${ch}>` : "Not set"}\nPermission: ${perm ? `<@&${perm}>` : "Not set"}\nPing: ${ping ? `<@&${ping}>` : "Not set"}`, flags: MessageFlags.Ephemeral });
      }
      if (sub === "reset") { db.resetDeploymentConfig(interaction.guildId); return interaction.reply({ content: "Deployment settings reset.", flags: MessageFlags.Ephemeral }); }
    }
    if (interaction.commandName === "deploy") {
      const permissionRole = db.getDeploymentPermissionRole(interaction.guildId);
      if (!memberHasRole(interaction, permissionRole)) return interaction.reply({ content: "You do not have the configured deployment permission role.", flags: MessageFlags.Ephemeral });
      const channelId = db.getDeploymentChannel(interaction.guildId);
      const channel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || !channel.threads) return interaction.reply({ content: "Set a deployment channel first with /depsetup channel.", flags: MessageFlags.Ephemeral });
      const plannedStart = parseKoreaTime(interaction.options.getString("time", true));
      if (!plannedStart || plannedStart <= Math.floor(Date.now() / 1000)) return interaction.reply({ content: "Enter a valid future time as YYYY-MM-DD HH:mm (Korea time).", flags: MessageFlags.Ephemeral });
      const operation = interaction.options.getString("operation", true), server = interaction.options.getString("server", true);
      const role = interaction.options.getRole("role");
      const id = require("node:crypto").randomUUID().slice(0, 8);
      db.createDeployment({ id, guildId: interaction.guildId, operation, server, creatorId: interaction.user.id, plannedStart, requiredRoleId: role?.id ?? null, channelId });
      const dep = db.getDeployment(id), pingRole = db.getDeploymentPingRole(interaction.guildId);
      const message = await channel.send({ content: pingRole ? `<@&${pingRole}>` : undefined, embeds: [buildDeploymentEmbed(dep)], components: buildDeploymentButtons(id, "Active"), allowedMentions: { roles: pingRole ? [pingRole] : [] } });
      const thread = await message.startThread({ name: `Deployment · ${operation}`, autoArchiveDuration: 1440 });
      db.setDeploymentMessage(id, thread.id, message.id);
      return interaction.reply({ content: `Deployment created: ${message.url}\nThread: <#${thread.id}>`, flags: MessageFlags.Ephemeral });
    }

    if (interaction.commandName === "depsetup") {
      const sub = interaction.options.getSubcommand();
      if (sub === "channel") { const role = interaction.options.getChannel("channel", true); db.setDeploymentChannel(interaction.guildId, role.id); return interaction.reply({ content: `Deployment channel set to ${role}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "permission") { const role = interaction.options.getRole("role", true); db.setDeploymentPermissionRole(interaction.guildId, role.id); return interaction.reply({ content: `Deployment permission role set to ${role}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "ping") { const role = interaction.options.getRole("role", true); db.setDeploymentPingRole(interaction.guildId, role.id); return interaction.reply({ content: `Deployment ping role set to ${role}.`, flags: MessageFlags.Ephemeral }); }
      if (sub === "view") {
        const ch = db.getDeploymentChannel(interaction.guildId), perm = db.getDeploymentPermissionRole(interaction.guildId), ping = db.getDeploymentPingRole(interaction.guildId);
        return interaction.reply({ content: `**Deployment Configuration**\nChannel: ${ch ? `<#${ch}>` : "Not set"}\nPermission: ${perm ? `<@&${perm}>` : "Not set"}\nPing: ${ping ? `<@&${ping}>` : "Not set"}`, flags: MessageFlags.Ephemeral });
      }
      if (sub === "reset") { db.resetDeploymentConfig(interaction.guildId); return interaction.reply({ content: "Deployment settings reset.", flags: MessageFlags.Ephemeral }); }
    }
    if (interaction.commandName === "deploy") {
      const permissionRole = db.getDeploymentPermissionRole(interaction.guildId);
      if (!memberHasRole(interaction, permissionRole)) return interaction.reply({ content: "You do not have the configured deployment permission role.", flags: MessageFlags.Ephemeral });
      const channelId = db.getDeploymentChannel(interaction.guildId);
      const channel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || !channel.threads) return interaction.reply({ content: "Set a deployment channel first with /depsetup channel.", flags: MessageFlags.Ephemeral });
      const plannedStart = parseKoreaTime(interaction.options.getString("time", true));
      if (!plannedStart || plannedStart <= Math.floor(Date.now() / 1000)) return interaction.reply({ content: "Enter a valid future time as YYYY-MM-DD HH:mm (Korea time).", flags: MessageFlags.Ephemeral });
      const operation = interaction.options.getString("operation", true), server = interaction.options.getString("server", true);
      const role = interaction.options.getRole("role");
      const id = require("node:crypto").randomUUID().slice(0, 8);
      db.createDeployment({ id, guildId: interaction.guildId, operation, server, creatorId: interaction.user.id, plannedStart, requiredRoleId: role?.id ?? null, channelId });
      const dep = db.getDeployment(id), pingRole = db.getDeploymentPingRole(interaction.guildId);
      const message = await channel.send({ content: pingRole ? `<@&${pingRole}>` : undefined, embeds: [buildDeploymentEmbed(dep)], components: buildDeploymentButtons(id, "Active"), allowedMentions: { roles: pingRole ? [pingRole] : [] } });
      const thread = await message.startThread({ name: `Deployment · ${operation}`, autoArchiveDuration: 1440 });
      db.setDeploymentMessage(id, thread.id, message.id);
      return interaction.reply({ content: `Deployment created: ${message.url}\nThread: <#${thread.id}>`, flags: MessageFlags.Ephemeral });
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
