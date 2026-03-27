import "dotenv/config";
import { Client, GatewayIntentBits, Collection } from "discord.js";
import { ExtendedClient } from "./types";
import fs from "fs";
import path from "path";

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
fs.readdirSync(commandsPath).forEach((folder) => {
  const folderPath = path.join(commandsPath, folder);
  fs.readdirSync(folderPath)
    .filter((f) => f.endsWith(".ts") || f.endsWith(".js"))
    .forEach((file) => {
      const command = require(path.join(folderPath, file)).default;
      if (command?.data && command?.execute) {
        client.commands.set(command.data.name, command);
      }
    });
});

// Load events
const eventsPath = path.join(__dirname, "events");
fs.readdirSync(eventsPath)
  .filter((f) => f.endsWith(".ts") || f.endsWith(".js"))
  .forEach((file) => {
    const event = require(path.join(eventsPath, file)).default;
    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => event.execute(...args));
    }
  });

client.login(process.env.DISCORD_TOKEN);