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
  matchPreCloseReminderEnabled: boolean;
  matchPreMatchReminderEnabled: boolean;
  matchPreCloseReminderOffset: string; // duration string e.g. "2h"
  matchPreMatchReminderOffset: string; // duration string e.g. "1h"
  matchReminderRoleId?: string; // role pinged on match reminders, if available
}

export type RsvpKey = "available" | "unavailable" | "maybe";

export type ReminderKind = "preclose" | "prematch";

export type MatchAnnouncementStatus = "open" | "closed" | "cancelled";

export interface AnnouncementResults {
  collectedAt: string;
  available: string[];
  unavailable: string[];
  maybe: string[];
}

export interface MatchAnnouncement {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string;
  teamName: string;
  opponent: string;
  sport?: string;
  location?: string;
  matchTime: string;
  closesAt: string;
  createdBy: string;
  createdAt: string;
  status: MatchAnnouncementStatus;
  source?: "manual" | "imleagues";
  pingRoleId?: string;
  handledReminders?: ReminderKind[];
  closedAt?: string;
  results?: AnnouncementResults;
  closeError?: string;
}