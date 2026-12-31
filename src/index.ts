import "dotenv/config";
import { Client, GatewayIntentBits, Collection } from "discord.js";
import { ExtendedClient } from "./types";
import path from "path";
import { findModuleFiles, loadCommands } from "./utils/moduleLoader";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
}) as ExtendedClient;

client.commands = new Collection();

// Load commands
const commandsPath = path.join(__dirname, "commands");
for (const command of loadCommands(commandsPath)) {
  client.commands.set(command.data.name, command);
}

// Load events
const eventsPath = path.join(__dirname, "events");
for (const file of findModuleFiles(eventsPath)) {
  const event = require(file).default;
  if (event.once) {
    client.once(event.name, (...args) => event.execute(...args));
  } else {
    client.on(event.name, (...args) => event.execute(...args));
  }
}

client.login(process.env.DISCORD_TOKEN);
