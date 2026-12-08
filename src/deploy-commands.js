require("dotenv").config();
const { REST, Routes } = require("discord.js");
const commands = require("./commands");

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
  throw new Error("Set DISCORD_TOKEN, CLIENT_ID, and GUILD_ID in .env");
}

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
const guildCommands = commands.filter(command => command.name !== "appeal");
const globalCommands = commands.filter(command => command.name === "appeal");

Promise.all([
  rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: guildCommands }),
  rest.put(Routes.applicationCommands(CLIENT_ID), { body: globalCommands })
])
  .then(() => console.log("Registered " + guildCommands.length + " guild commands and " + globalCommands.length + " global DM command(s)."))
  .catch(error => { console.error(error); process.exitCode = 1; });
