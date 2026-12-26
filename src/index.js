require("dotenv").config();
const {
  Client, Events, GatewayIntentBits, Partials, EmbedBuilder, MessageFlags,
  PermissionFlagsBits, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require("discord.js");
const db = require("./database");

const UPVOTE_ID = "1579126666310197309";
const DOWNVOTE_ID = "1579126685029376101";
const UPVOTE = `<:Upvote:${UPVOTE_ID}>`;
const DOWNVOTE = `<:Downvote:${DOWNVOTE_ID}>`;
const TOP_UPVOTE_THRESHOLD = 15;
const TOP_DOWNVOTE_THRESHOLD = 10;

if (!process.env.DISCORD_TOKEN) throw new Error("DISCORD_TOKEN is missing from .env");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.DirectMessages],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

client.once(Events.ClientReady, c => {
  db.cleanupRecords();
  setInterval(() => db.cleanupRecords(), 60 * 60 * 1000);
  console.log(`Ready: ${c.user.tag}`);
});

async function handleSuggestionThreshold(messageId) {
  const suggestion = db.getSuggestion(messageId);
  if (!suggestion) return;

  const guild = await client.guilds.fetch(suggestion.guild_id);
  if (!db.getTopSuggestionsEnabled(guild.id)) return;

  if (suggestion.upvotes >= TOP_UPVOTE_THRESHOLD && !suggestion.promoted_at) {
    const channelId = db.getTopSuggestionsChannel(guild.id);
    if (!channelId) return;
    const channel = await guild.channels.fetch(channelId);
    if (!channel?.isTextBased() || !channel.send) return;
    const embed = new EmbedBuilder()
      .setTitle("Popular Suggestion")
      .setDescription(suggestion.content.slice(0, 4000))
      .addFields(
        { name: "Suggested by", value: `<@${suggestion.author_id}>`, inline: true },
        { name: "Votes", value: `${UPVOTE} ${suggestion.upvotes}  ${DOWNVOTE} ${suggestion.downvotes}`, inline: true },
        { name: "Original", value: `[View suggestion](https://discord.com/channels/${suggestion.guild_id}/${suggestion.channel_id}/${suggestion.message_id})` }
      )
      .setColor(0x8B5CF6);
    const posted = await channel.send({ embeds: [embed] });
    db.markPromoted(suggestion.message_id, posted.id);
  }

  if (suggestion.downvotes >= TOP_DOWNVOTE_THRESHOLD) {
    const source = await guild.channels.fetch(suggestion.channel_id).catch(() => null);
    const original = source?.isTextBased() ? await source.messages.fetch(suggestion.message_id).catch(() => null) : null;
    if (original) await original.delete().catch(error => console.error("Suggestion threshold deletion failed:", error));
    db.removeSuggestion(suggestion.message_id);
  }
}

client.on(Events.MessageCreate, async message => {
  if (message.author.bot) return;

  // Applicant messages sent to the bot DM are forwarded to their open appeal channel.
  if (!message.guild) {
    const appeal = db.getActiveAppealByUser(message.author.id);
    if (!appeal) return;
    try {
      const guild = await client.guilds.fetch(appeal.guild_id);
      const channel = await guild.channels.fetch(appeal.channel_id);
      if (!channel?.isTextBased()) return;
      const attachmentLinks = [...message.attachments.values()].map(a => a.url);
      const body = [message.content, ...attachmentLinks].filter(Boolean).join("\n");
      if (body) {
        await channel.send({
          embeds: [new EmbedBuilder().setAuthor({ name: "Appeal applicant message" })
            .setDescription(body.slice(0, 4000)).setTimestamp()],
          allowedMentions: { parse: [] }
        });
      }
    } catch (error) { console.error("Appeal DM forwarding failed:", error); }
    return;
  }

  if (message.webhookId) return;

  // Only configured moderators can reply in an appeal channel; their replies go to the applicant's DM.
  const activeAppeal = db.getAppealByChannel(message.channelId);
  if (activeAppeal) {
    const modRoleId = db.getAppealRole(activeAppeal.guild_id);
    if (!modRoleId || !message.member?.roles?.cache?.has(modRoleId)) return;
    const attachmentLinks = [...message.attachments.values()].map(a => a.url);
    const body = [message.content, ...attachmentLinks].filter(Boolean).join("\n");
    if (!body) return;
    try {
      const user = await client.users.fetch(activeAppeal.user_id);
      await user.send({
        embeds: [new EmbedBuilder().setAuthor({ name: "Server Moderator reply" })
          .setDescription(body.slice(0, 4000)).setTimestamp()]
      });
    } catch (error) {
      console.warn("Could not relay appeal reply to user " + activeAppeal.user_id + ".");
    }
    return;
  }

  if (db.getSuggestionsChannel(message.guild.id) !== message.channelId || !message.content.trim()) return;
  try {
    db.saveSuggestion(message);
    await message.react(UPVOTE_ID);
    await message.react(DOWNVOTE_ID);
  } catch (error) { console.error("Suggestion registration failed:", error); }
});

client.on(Events.MessageUpdate, async (_old, message) => {
  try {
    if (message.partial) message = await message.fetch();
    if (message.guild && !message.author?.bot) db.updateSuggestion(message.id, message.content ?? "");
  } catch (error) { if (error.code !== 10008) console.error(error); }
});
client.on(Events.MessageDelete, message => db.removeSuggestion(message.id));

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;
  try {
    if (reaction.partial) reaction = await reaction.fetch();
    const id = reaction.emoji.id;
    if (id === UPVOTE_ID) db.vote(reaction.message.id, user.id, 1);
    if (id === DOWNVOTE_ID) db.vote(reaction.message.id, user.id, -1);
    if ([UPVOTE_ID, DOWNVOTE_ID].includes(id)) await handleSuggestionThreshold(reaction.message.id);
  } catch (error) { console.error("Vote save failed:", error); }
});
client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;
  try {
    if (reaction.partial) reaction = await reaction.fetch();
    if ([UPVOTE_ID, DOWNVOTE_ID].includes(reaction.emoji.id)) {
      db.unvote(reaction.message.id, user.id, reaction.emoji.id === UPVOTE_ID ? 1 : -1);
    }
  } catch (error) { console.error("Vote removal failed:", error); }
});

client.on(Events.GuildMemberAdd, async member => {
  if (member.user.bot) return;
  const channelId = db.getWelcomeChannel(member.guild.id);
  if (!channelId) return;
  try {
    const channel = await member.guild.channels.fetch(channelId);
    if (channel?.isTextBased() && channel.send) {
      await channel.send({ content: `Welcome to Foundation Special Operations, <@${member.id}>!`, allowedMentions: { users: [member.id] } });
    }
  } catch (error) { console.error("Welcome message failed:", error); }
});

async function canChangeRoles(guild, member, roles) {
  const me = await guild.members.fetchMe();
  return me.permissions.has(PermissionFlagsBits.ManageRoles) &&
    member.id !== guild.ownerId && member.roles.highest.comparePositionTo(me.roles.highest) < 0 &&
    roles.every(role => role && role.id !== guild.id && !role.managed && role.comparePositionTo(me.roles.highest) < 0);
}

function memberHasRole(interaction, roleId) {
  const roles = interaction.member?.roles;
  if (!roleId) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : Boolean(roles?.cache?.has(roleId));
}

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isButton() && interaction.customId.startsWith("appeal:")) {
      const parts = interaction.customId.split(":");
      const decision = parts[1];
      const appealId = Number(parts[2]);
      const appeal = db.getAppealByChannel(interaction.channelId);
      const modRoleId = appeal ? db.getAppealRole(appeal.guild_id) : null;
      const roles = interaction.member?.roles;
      const isModerator = Array.isArray(roles) ? roles.includes(modRoleId) : Boolean(roles?.cache?.has(modRoleId));
      if (!appeal || appeal.id !== appealId || !["approve", "deny"].includes(decision)) {
        await interaction.reply({ content: "This appeal is no longer open.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (!modRoleId || !isModerator) {
        await interaction.reply({ content: "You are not authorized to handle appeals.", flags: MessageFlags.Ephemeral });
        return;
      }
      const outcome = decision === "approve" ? "approved" : "denied";
      try {
        const user = await client.users.fetch(appeal.user_id);
        if (outcome === "approved") {
          await user.send("Your appeal for Foundation Special Operations has been **approved**.\nPlease join back using this link.\ndiscord.gg/u39WRUGh4z");
        } else {
          await user.send("Your appeal for Foundation Special Operations has been **denied**.");
        }
      } catch (error) {
        console.warn("Could not send appeal result DM to user " + appeal.user_id + ".");
      }
      db.closeAppealWithDecision(appeal.id, outcome, interaction.user.id);
      await interaction.reply({ content: "Appeal #" + appeal.id + " " + outcome + ". This channel will now be deleted.", flags: MessageFlags.Ephemeral });
      await interaction.channel.delete("Appeal #" + appeal.id + " " + outcome).catch(error => console.error("Appeal channel deletion failed:", error));
      return;
    }

    if (!interaction.isChatInputCommand()) return;
    if (interaction.commandName === "welcomesetup") {
      if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Manage Server permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const channel = interaction.options.getChannel("channel", true);
      db.setWelcomeChannel(interaction.guildId, channel.id);
      await interaction.reply({ content: `Welcome channel set to <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "recordcancel") {
      const roleId = interaction.inGuild() ? db.getRecordRole(interaction.guildId) : null;
      if (!roleId || !memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "Record permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const id = interaction.options.getInteger("id", true);
      const reason = interaction.options.getString("reason", true);
      const result = db.cancelRecord(interaction.guildId, id, interaction.user.id, reason);
      await interaction.reply({ content: result.changes ? `Record #${id} cancelled. Roles were not changed.` : "Record not found or already cancelled.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "demotion") {
      const roleId = interaction.inGuild() ? db.getInfractionRole(interaction.guildId) : null;
      if (!roleId || !memberHasRole(interaction, roleId)) {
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
      await member.roles.add(grant, `Demotion by ${interaction.user.id}`);
      await member.roles.remove(remove, `Demotion by ${interaction.user.id}`);
      db.addRecord({ guildId: interaction.guildId, targetId: target.id, issuerId: interaction.user.id,
        recordType: "infraction", category: "Demoted", reason });
      const embed = new EmbedBuilder().setTitle("Demotion Record").setColor(0xD97706)
        .addFields({ name: "User", value: `<@${target.id}>` },
          { name: "Issued by", value: `<@${interaction.user.id}>` },
          { name: "Removed role", value: remove.name, inline: true },
          { name: "New rank", value: grant.name, inline: true },
          { name: "Reason", value: reason }).setTimestamp();
      await channel.send({ embeds: [embed] });
      await target.send({ embeds: [embed] }).catch(() => {});
      await interaction.reply({ content: "Demotion recorded.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "appealsetup") {
      if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Run this command in the server with Manage Server permission.", flags: MessageFlags.Ephemeral });
        return;
      }
      const action = interaction.options.getSubcommand();
      if (action === "role") {
        const role = interaction.options.getRole("role", true);
        db.setAppealRole(interaction.guildId, role.id);
        await interaction.reply({ content: "Appeal moderator role set to " + role + ".", flags: MessageFlags.Ephemeral });
      } else {
        const category = interaction.options.getChannel("category", true);
        db.setAppealCategory(interaction.guildId, category.id);
        await interaction.reply({ content: "Appeal category set to " + category + ".", flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (interaction.commandName === "appeal") {
      if (interaction.inGuild()) {
        await interaction.reply({ content: "Please use /appeal in the ISD bot's DM.", flags: MessageFlags.Ephemeral });
        return;
      }
      const guildId = process.env.GUILD_ID;
      if (!guildId) {
        await interaction.reply({ content: "The ISD server is not configured.", flags: MessageFlags.Ephemeral });
        return;
      }
      const modRoleId = db.getAppealRole(guildId);
      const categoryId = db.getAppealCategory(guildId);
      if (!modRoleId || !categoryId) {
        await interaction.reply({ content: "Appeal setup is incomplete. Please contact an administrator.", flags: MessageFlags.Ephemeral });
        return;
      }
      const previous = db.getLatestAppeal(guildId, interaction.user.id);
      if (previous) {
        const createdAt = new Date(previous.created_at.replace(" ", "T") + "Z").getTime();
        const remaining = 7 * 24 * 60 * 60 * 1000 - (Date.now() - createdAt);
        if (remaining > 0) {
          const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));
          await interaction.reply({ content: "You can submit another appeal in approximately " + days + " day(s).", flags: MessageFlags.Ephemeral });
          return;
        }
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const guild = await client.guilds.fetch(guildId);
      const category = await guild.channels.fetch(categoryId);
      if (!category || category.type !== ChannelType.GuildCategory) {
        await interaction.editReply("The configured appeal category is unavailable.");
        return;
      }
      const reason = interaction.options.getString("reason", true);
      const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").slice(0, 18) || "user";
      const channel = await guild.channels.create({
        name: "appeal-" + safeName,
        type: ChannelType.GuildText,
        parent: category.id,
        topic: "Private appeal for user " + interaction.user.id,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: modRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
          { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }
        ]
      });
      const appealId = db.addAppeal(guildId, interaction.user.id, channel.id, reason);
      const embed = new EmbedBuilder()
        .setTitle("New Appeal #" + appealId)
        .addFields(
          { name: "Applicant", value: "<@" + interaction.user.id + "> (" + interaction.user.id + ")" },
          { name: "Reason", value: reason }
        )
        .setTimestamp()
        .setColor(0xD97706);
      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("appeal:approve:" + appealId).setLabel("Approve").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("appeal:deny:" + appealId).setLabel("Deny").setStyle(ButtonStyle.Danger)
      );
      await channel.send({ embeds: [embed], components: [buttons], allowedMentions: { parse: [] } });
      await interaction.user.send({
        embeds: [new EmbedBuilder().setImage("https://cdn.discordapp.com/attachments/1578685137510731807/1579833403186880624/ISD_welcome.png?ex=6b194603&is=6b17f483&hm=be952a9ed3217720e9a4dd3d722928cfa77d996fb8fd7afa91ec51e888283704")]
      });
      await interaction.user.send("Send a ban appeal to the discord server.");
      await interaction.editReply("Your appeal has been submitted. Send any additional messages or evidence to this DM while it is under review.");
      return;
    }

    if (interaction.commandName === "ping") {
      await interaction.reply({ content: "Pong!", flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "config") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Manage Server permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const action = interaction.options.getSubcommand();
      if (action === "top-suggestions") {
        const enabled = interaction.options.getBoolean("enabled", true);
        db.setTopSuggestionsEnabled(interaction.guildId, enabled);
        await interaction.reply({ content: `Automatic top-suggestion posting ${enabled ? "enabled" : "disabled"}.`, flags: MessageFlags.Ephemeral });
        return;
      }
      const channel = interaction.options.getChannel("channel", true);
      if (action === "suggestions-channel") {
        db.setSuggestionsChannel(interaction.guildId, channel.id);
        await interaction.reply({ content: `Suggestions channel set to <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      } else if (action === "top-suggestions-channel") {
        db.setTopSuggestionsChannel(interaction.guildId, channel.id);
        await interaction.reply({ content: `Top suggestions channel set to <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      }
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

    if (interaction.commandName === "infraction" || interaction.commandName === "promotion") {
      const isInfraction = interaction.commandName === "infraction";
      const roleId = isInfraction ? db.getInfractionRole(interaction.guildId) : db.getPromotionRole(interaction.guildId);
      const channelId = isInfraction ? db.getInfractionChannel(interaction.guildId) : db.getPromotionChannel(interaction.guildId);
      if (!roleId || !memberHasRole(interaction, roleId)) {
        await interaction.reply({ content: "You do not have the configured role to issue this record.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (!channelId) {
        await interaction.reply({ content: "The record channel has not been configured.", flags: MessageFlags.Ephemeral });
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
          await member.roles.remove(remove, `Infraction by ${interaction.user.id}`);
        }
      } else {
        const promotionRole = interaction.options.getRole("role", true);
        const guild = interaction.guild;
        const member = await guild.members.fetch(target.id).catch(() => null);
        const botMember = await guild.members.fetchMe();
        if (!member || promotionRole.id === guild.id || promotionRole.managed ||
            !botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
            botMember.roles.highest.comparePositionTo(promotionRole) <= 0 ||
            member.roles.highest.comparePositionTo(botMember.roles.highest) >= 0) {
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
      db.addRecord({
        guildId: interaction.guildId,
        targetId: target.id,
        issuerId: interaction.user.id,
        recordType: isInfraction ? "infraction" : "promotion",
        category,
        reason
      });
      const embed = new EmbedBuilder()
        .setTitle(isInfraction ? "Infraction Record" : "Promotion Record")
        .addFields(
          { name: "User", value: `<@${target.id}>`, inline: true },
          { name: "Issued by", value: `<@${interaction.user.id}>`, inline: true },
          { name: isInfraction ? "Type" : "New rank", value: category, inline: true },
          { name: "Reason", value: reason }
        )
        .setTimestamp()
        .setColor(isInfraction ? 0xD97706 : 0x16A34A);
      const channel = await interaction.guild.channels.fetch(channelId);
      if (!channel?.isTextBased() || !channel.send) {
        await interaction.reply({ content: "The configured record channel is unavailable.", flags: MessageFlags.Ephemeral });
        return;
      }
      await channel.send({
        content: `<@${target.id}>`,
        embeds: [embed],
        allowedMentions: { users: [target.id] }
      });

      // Send a private notification without exposing delivery status in the command response.
      try {
        await target.send({ embeds: [embed] });
      } catch (dmError) {
        // The user may have DMs disabled or may block the bot.
        console.warn(`Could not send record DM to user ${target.id}.`);
      }

      await interaction.reply({ content: `${isInfraction ? "Infraction" : "Promotion"} record created for <@${target.id}>.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === "record") {
      const roleId = db.getRecordRole(interaction.guildId);
      if (!roleId || !memberHasRole(interaction, roleId)) {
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
        const date = new Date(r.created_at.replace(" ", "T") + "Z").toLocaleString("en-US", { timeZone: "UTC" });
        return `**#${r.id} · ${type} · ${r.category}**\nIssued by: <@${r.issuer_user_id}> · ${date}\nReason: ${r.reason}`;
      }).join("\n\n");
      await interaction.reply({
        content: `Records for <@${target.id}> (latest 14 days):\n${description.slice(0, 1900)}`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  } catch (error) {
    console.error("Command error:", error);
    const payload = { content: "An error occurred. Check the bot logs.", flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }
});

client.login(process.env.DISCORD_TOKEN);
