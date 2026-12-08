require("dotenv").config();
const {
  Client, Events, GatewayIntentBits, Partials, EmbedBuilder, MessageFlags,
  PermissionFlagsBits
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
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions],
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
  if (!message.guild || message.author.bot || message.webhookId) return;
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

function memberHasRole(interaction, roleId) {
  const roles = interaction.member?.roles;
  if (!roleId) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : Boolean(roles?.cache?.has(roleId));
}

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  try {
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
      const category = interaction.options.getString(isInfraction ? "type" : "rank", true);
      const reason = interaction.options.getString("reason", true);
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
