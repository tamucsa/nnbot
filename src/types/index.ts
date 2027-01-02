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
  imleaguesPollMinutes: number; // IMLeagues schedule polling interval, default 15
}

export type ImleaguesAnnouncementMode = "immediate" | "relative" | "fixed";

export interface TrackedTeam {
  id: string;
  guildId: string;
  networkId: string;
  networkUrl?: string;
  teamId: string;
  teamUrl?: string;
  teamName: string;
  roleId: string;
  channelId: string;
  timezone: string;
  announcementMode: ImleaguesAnnouncementMode;
  announcementOffset?: string;
  announcementTime?: string; // HH:mm in team timezone
  closeOffset: string;
  enabled: boolean;
  createdAt: string;
  createdBy: string;
  lastSyncAt?: string;
  lastSyncError?: string;
  lastGameSeenAt?: string;
}

export type TrackedGameState = "pending" | "announced" | "cancelled" | "completed";

export interface TrackedGame {
  id: string; // trackedTeamId:externalGameKey
  trackedTeamId: string;
  guildId: string;
  externalGameKey: string; // e.g. R:23991987
  gameId: string;
  gameTypeCode: string; // R or P
  scorecardGameType: string; // RegularGame or PlayoffGame
  date?: string; // YYYY-MM-DD in team's local timezone
  startTime?: string; // ISO UTC, undefined when time is TBD
  isHome?: boolean;
  homeTeamId?: string;
  homeTeamName: string;
  awayTeamId?: string;
  awayTeamName: string;
  opponent: string;
  sport?: string;
  league?: string;
  division?: string;
  facility?: string;
  surface?: string;
  location?: string;
  scorecardStatus?: string;
  homeScore?: number;
  awayScore?: number;
  winner?: "home" | "away" | "tie";
  resultAnnouncedAt?: string;
  resultMessageId?: string;
  state: TrackedGameState;
  announceAt?: string;
  announcementId?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  postedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  lastPostAttemptAt?: string;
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
  trackedTeamId?: string;
  externalGameKey?: string;
  externalGameType?: string;
  handledReminders?: ReminderKind[];
  closedAt?: string;
  results?: AnnouncementResults;
  closeError?: string;
}
