import "dotenv/config";
import { REST, Routes } from "discord.js";
import fs from "fs";
import path from "path";

const commands: unknown[] = [];
const commandsPath = path.join(__dirname, "commands");

fs.readdirSync(commandsPath).forEach((folder) => {
  const folderPath = path.join(commandsPath, folder);
  fs.readdirSync(folderPath)
    .filter((f) => f.endsWith(".ts") || f.endsWith(".js"))
    .forEach((file) => {
      const command = require(path.join(folderPath, file)).default;
      if (command?.data) {
        commands.push(command.data.toJSON());
      }
    });
});

const rest = new REST().setToken(process.env.DISCORD_TOKEN!);

rest
  .put(Routes.applicationCommands(process.env.CLIENT_ID!), { body: commands })
  .then(() => console.log(`✅ Registered ${commands.length} slash commands globally.`))
  .catch(console.error);