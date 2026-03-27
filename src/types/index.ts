import { Collection, CommandInteraction, Client } from "discord.js";

export interface Command {
  data: {
    name: string;
    toJSON: () => unknown;
  };
  execute: (interaction: CommandInteraction) => Promise<void>;
}

export interface ExtendedClient extends Client {
  commands: Collection<string, Command>;
}

export interface GuildConfig {
  verificationChannelId?: string;
  verifiedRoleId?: string;
  modLogChannelId?: string;
  nicknameFormat: string;
  bannedWords: string[];
  exemptRoleIds: string[];
}