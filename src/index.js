require("dotenv").config();
const {
  Client, Events, GatewayIntentBits, Partials, EmbedBuilder, MessageFlags, PermissionFlagsBits
} = require("discord.js");
const db = require("./database");

const UPVOTE_ID = "1579126666310197309";
const DOWNVOTE_ID = "1579126685029376101";
const UPVOTE = `<:Upvote:${UPVOTE_ID}>`;
const DOWNVOTE = `<:Downvote:${DOWNVOTE_ID}>`;

if (!process.env.DISCORD_TOKEN) throw new Error("DISCORD_TOKEN is missing from .env");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

client.once(Events.ClientReady, c => console.log(`Ready: ${c.user.tag}`));

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author.bot || message.webhookId) return;
  if (db.getChannel(message.guild.id) !== message.channelId || !message.content.trim()) return;
  try {
    db.save(message);
    await message.react(UPVOTE_ID);
    await message.react(DOWNVOTE_ID);
  } catch (error) { console.error("Suggestion registration failed:", error); }
});

client.on(Events.MessageUpdate, async (_old, message) => {
  try {
    if (message.partial) message = await message.fetch();
    if (message.guild && !message.author?.bot) db.update(message.id, message.content ?? "");
  } catch (error) { if (error.code !== 10008) console.error(error); }
});
client.on(Events.MessageDelete, message => db.remove(message.id));

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;
  try {
    if (reaction.partial) reaction = await reaction.fetch();
    const id = reaction.emoji.id;
    if (id === UPVOTE_ID) db.vote(reaction.message.id, user.id, 1);
    if (id === DOWNVOTE_ID) db.vote(reaction.message.id, user.id, -1);
  } catch (error) { console.error("Vote save failed:", error); }
});
client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;
  try {
    if (reaction.partial) reaction = await reaction.fetch();
    if ([UPVOTE_ID, DOWNVOTE_ID].includes(reaction.emoji.id)) db.unvote(reaction.message.id, user.id, reaction.emoji.id === UPVOTE_ID ? 1 : -1);
  } catch (error) { console.error("Vote removal failed:", error); }
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === "ping") {
      await interaction.reply({ content: "Pong!", flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.commandName === "infprosetup") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Manage Server permission required.", flags: MessageFlags.Ephemeral });
        return;
      }

      const action = interaction.options.getSubcommand();
      const role = interaction.options.getRole("role", true);

      if (action === "infraction") {
        db.setInfractionRole(interaction.guildId, role.id);
        await interaction.reply({
          content: `Infraction permissions assigned to ${role}.`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (action === "promotion") {
        db.setPromotionRole(interaction.guildId, role.id);
        await interaction.reply({
          content: `Promotion permissions assigned to ${role}.`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }
    }
    if (interaction.commandName === "config") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: "Manage Server permission required.", flags: MessageFlags.Ephemeral });
        return;
      }
      const channel = interaction.options.getChannel("channel", true);
      db.setChannel(interaction.guildId, channel.id);
      await interaction.reply({ content: `Suggestions channel set to <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.commandName === "topsuggestions") {
      const rows = db.top(interaction.guildId);
      if (!rows.length) {
        await interaction.reply({ content: "No suggestions recorded yet.", flags: MessageFlags.Ephemeral });
        return;
      }
      const description = rows.map((r, i) => {
        const content = r.content.length > 160 ? r.content.slice(0, 157) + "..." : r.content;
        return `**${i + 1}.** [Open suggestion](https://discord.com/channels/${interaction.guildId}/${r.channel_id}/${r.message_id})\n<@${r.author_id}> · ${UPVOTE} ${r.upvotes}  ${DOWNVOTE} ${r.downvotes}\n${content}`;
      }).join("\n\n");
      await interaction.reply({ embeds: [new EmbedBuilder().setTitle("Top Suggestions").setDescription(description).setColor(0x8B5CF6)] });
    }
  } catch (error) {
    console.error("Command error:", error);
    const payload = { content: "An error occurred.", flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }
});

client.login(process.env.DISCORD_TOKEN);
