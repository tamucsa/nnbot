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
  verificationCategoryId?: string;
  verifiedRoleId?: string;
  modLogChannelId?: string;
  nicknameFormat: string;
  bannedWords: string[];
  exemptRoleIds: string[];
  universityRoleEnabled: boolean;
  universityRolePattern?: string; // regex string e.g. "^(\w+)\s+CSA$"
}