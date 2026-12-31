import "dotenv/config";
import { REST, Routes } from "discord.js";
import path from "path";
import { loadCommands } from "./utils/moduleLoader";

const commandsPath = path.join(__dirname, "commands");
const commands = loadCommands(commandsPath).map((command) => command.data.toJSON());

const rest = new REST().setToken(process.env.DISCORD_TOKEN!);

rest
  .put(Routes.applicationCommands(process.env.CLIENT_ID!), { body: commands })
  .then(() => console.log(`✅ Registered ${commands.length} slash commands globally.`))
  .catch(console.error);
