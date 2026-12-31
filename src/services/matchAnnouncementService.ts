import {
  ChannelType,
  Client,
  EmbedBuilder,
  Message,
  MessageMentionOptions,
  MessageReaction,
  TextChannel,
  User,
} from "discord.js";
import {
  AnnouncementResults,
  MatchAnnouncement,
  ReminderKind,
  RsvpKey,
} from "../types";
import { getConfig } from "../utils/guildConfig";
import { discordTimestamp, parseDurationMs } from "../utils/time";
import {
  createAnnouncement,
  deleteAnnouncements,
  getAnnouncement,
  listAnnouncements,
  updateAnnouncement,
} from "./announcementStore";

export const RSVP_EMOJIS: Record<RsvpKey, string> = {
  available: "✅",
  unavailable: "❌",
  maybe: "❓",
};

const OPEN_COLOR = 0x5865f2;
const CLOSED_COLOR = 0x57f287;
const ERROR_COLOR = 0xed4245;
const MAX_TIMEOUT_MS = 2_147_483_647;
const DEFAULT_PRE_CLOSE_OFFSET = "2h";
const DEFAULT_PRE_MATCH_OFFSET = "1h";

type SchedulerEvent = {
  kind: "close" | ReminderKind;
  at: number;
};

const scheduledTimers = new Map<string, NodeJS.Timeout>();
const closing = new Map<string, Promise<MatchAnnouncement | null>>();
const processing = new Set<string>();

function formatUserList(userIds: string[]): string {
  if (userIds.length === 0) return "None";

  const maxLength = 1024;
  let output = "";
  let shown = 0;

  for (const id of userIds) {
    const mention = `<@${id}>`;
    const separator = output ? ", " : "";
    const remaining = userIds.length - shown - 1;
    const suffix = remaining > 0 ? `, … (+${remaining} more)` : "";

    if (output.length + separator.length + mention.length + suffix.length > maxLength) {
      const left = userIds.length - shown;
      output += output ? `, … (+${left} more)` : `… (+${left} more)`;
      break;
    }

    output += `${separator}${mention}`;
    shown++;
  }

  return output || "None";
}

export function buildAnnouncementEmbed(
  announcement: MatchAnnouncement,
  options: { results?: AnnouncementResults; closeError?: string } = {}
): EmbedBuilder {
  const matchDate = new Date(announcement.matchTime);
  const closeDate = new Date(announcement.closesAt);
  const results = options.results ?? announcement.results;
  const closeError = options.closeError ?? announcement.closeError;

  const title = announcement.sport
    ? `📣 Match Announcement — ${announcement.sport}`
    : "📣 Match Announcement";

  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(closeError ? ERROR_COLOR : results ? CLOSED_COLOR : OPEN_COLOR)
    .addFields(
      { name: "Team", value: announcement.teamName, inline: true },
      { name: "Opponent", value: announcement.opponent, inline: true }
    );

  if (announcement.sport) {
    embed.addFields({ name: "Sport", value: announcement.sport, inline: true });
  }
  if (announcement.location) {
    embed.addFields({ name: "Location", value: announcement.location, inline: true });
  }

  embed.addFields(
    {
      name: "Match Time",
      value: `${discordTimestamp(matchDate, "F")} (${discordTimestamp(matchDate, "R")})`,
      inline: false,
    },
    {
      name: "RSVP Closes",
      value: `${discordTimestamp(closeDate, "F")} (${discordTimestamp(closeDate, "R")})`,
      inline: false,
    }
  );

  const legend = "✅ **Available** · ❌ **Unavailable** · ❓ **Maybe**";

  if (results) {
    embed.setDescription(`RSVP collection has closed. Here is the final tally.\n\n${legend}`);
    embed.addFields(
      {
        name: `${RSVP_EMOJIS.available} Available (${results.available.length})`,
        value: formatUserList(results.available),
        inline: false,
      },
      {
        name: `${RSVP_EMOJIS.unavailable} Unavailable (${results.unavailable.length})`,
        value: formatUserList(results.unavailable),
        inline: false,
      },
      {
        name: `${RSVP_EMOJIS.maybe} Maybe (${results.maybe.length})`,
        value: formatUserList(results.maybe),
        inline: false,
      }
    );
  } else if (closeError) {
    embed.setDescription(
      `⚠️ RSVP collection closed, but reactions could not be read: ${closeError}`
    );
  } else {
    embed.setDescription(
      `${legend}\n\nReact below to let us know if you can play. RSVPs close ${discordTimestamp(closeDate, "R")}.`
    );
  }

  return embed;
}

async function fetchAllReactionUsers(reaction: MessageReaction): Promise<User[]> {
  const users = new Map<string, User>();
  let after: string | undefined;

  while (true) {
    const batch = await reaction.users.fetch(
      after ? { limit: 100, after } : { limit: 100 }
    );

    for (const [id, user] of batch) {
      users.set(id, user);
    }

    if (batch.size < 100) break;
    const last = batch.last();
    if (!last || last.id === after) break;
    after = last.id;
  }

  return [...users.values()];
}

export async function collectRsvpResults(message: Message): Promise<AnnouncementResults> {
  const results: AnnouncementResults = {
    collectedAt: new Date().toISOString(),
    available: [],
    unavailable: [],
    maybe: [],
  };

  for (const key of Object.keys(RSVP_EMOJIS) as RsvpKey[]) {
    const reaction = message.reactions.cache.get(RSVP_EMOJIS[key]);
    if (!reaction) continue;

    const users = await fetchAllReactionUsers(reaction);
    results[key] = [
      ...new Set(users.filter((user) => !user.bot).map((user) => user.id)),
    ];
  }

  return results;
}

function cancelScheduledTimer(id: string): void {
  const handle = scheduledTimers.get(id);
  if (!handle) return;
  clearTimeout(handle);
  scheduledTimers.delete(id);
}

function getPendingEvents(announcement: MatchAnnouncement): SchedulerEvent[] {
  const config = getConfig(announcement.guildId);
  const createdAt = Date.parse(announcement.createdAt);
  const closesAt = Date.parse(announcement.closesAt);
  const matchTime = Date.parse(announcement.matchTime);
  const handled = new Set(announcement.handledReminders ?? []);
  const events: SchedulerEvent[] = [];

  if (announcement.status === "open" && !Number.isNaN(closesAt)) {
    events.push({ kind: "close", at: closesAt });

    if (!handled.has("preclose")) {
      const offsetMs =
        parseDurationMs(config.matchPreCloseReminderOffset) ??
        parseDurationMs(DEFAULT_PRE_CLOSE_OFFSET)!;
      const at = closesAt - offsetMs;
      if (at > createdAt || Number.isNaN(createdAt)) {
        events.push({ kind: "preclose", at });
      }
    }
  }

  if (announcement.status !== "cancelled" && !Number.isNaN(matchTime)) {
    if (!handled.has("prematch")) {
      const offsetMs =
        parseDurationMs(config.matchPreMatchReminderOffset) ??
        parseDurationMs(DEFAULT_PRE_MATCH_OFFSET)!;
      const at = matchTime - offsetMs;
      if (at > createdAt || Number.isNaN(createdAt)) {
        events.push({ kind: "prematch", at });
      }
    }
  }

  events.sort((a, b) => a.at - b.at);
  return events;
}

function scheduleNext(client: Client, id: string): void {
  cancelScheduledTimer(id);
  const announcement = getAnnouncement(id);
  if (!announcement) return;

  const next = getPendingEvents(announcement)[0];
  if (!next) return;

  const tick = () => {
    const remaining = next.at - Date.now();
    if (remaining > 0) {
      const handle = setTimeout(tick, Math.min(remaining, MAX_TIMEOUT_MS));
      scheduledTimers.set(id, handle);
      return;
    }

    scheduledTimers.delete(id);
    void processNextEvent(client, id).catch((err) => {
      console.error(`Failed to process match announcement ${id}:`, err);
    });
  };

  tick();
}

async function buildRoleMention(
  guild: TextChannel["guild"],
  roleId?: string
): Promise<{ mention: string; allowedMentions: MessageMentionOptions }> {
  if (!roleId) return { mention: "", allowedMentions: {} };

  if (roleId === guild.id) {
    // @everyone is a built-in role; using <@&guildId> renders as "@@everyone".
    return { mention: "@everyone", allowedMentions: { parse: ["everyone"] } };
  }

  const role =
    guild.roles.cache.get(roleId) ??
    (await guild.roles.fetch(roleId).catch(() => null));
  if (!role) return { mention: "", allowedMentions: {} };

  // Mention by ID so any role name (including names starting with @) works.
  return { mention: `<@&${role.id}>`, allowedMentions: { roles: [role.id] } };
}

async function sendReminder(
  client: Client,
  announcement: MatchAnnouncement,
  kind: ReminderKind
): Promise<void> {
  const config = getConfig(announcement.guildId);

  if (kind === "preclose") {
    if (!config.matchPreCloseReminderEnabled || announcement.status !== "open") return;
    if (Date.now() >= Date.parse(announcement.closesAt)) return;
  } else {
    if (!config.matchPreMatchReminderEnabled || announcement.status === "cancelled") {
      return;
    }
    if (Date.now() >= Date.parse(announcement.matchTime)) return;
  }

  const channel = await client.channels.fetch(announcement.channelId);
  if (!channel || channel.type !== ChannelType.GuildText) {
    throw new Error("Announcement channel is no longer a text channel.");
  }

  const textChannel = channel as TextChannel;
  const message = await textChannel.messages.fetch(announcement.messageId);

  const roleId = announcement.pingRoleId ?? config.matchReminderRoleId;
  const roleMention = await buildRoleMention(textChannel.guild, roleId);
  const mention = roleMention.mention ? `${roleMention.mention} ` : "";
  const allowedMentions: MessageMentionOptions = {
    ...roleMention.allowedMentions,
    repliedUser: false,
  };

  const teamMatch = `**${announcement.teamName} vs ${announcement.opponent}**`;
  let content: string;

  if (kind === "preclose") {
    const closeDate = new Date(announcement.closesAt);
    content = `⏰ **RSVP reminder:** RSVPs for ${teamMatch} close ${discordTimestamp(
      closeDate,
      "R"
    )} (${discordTimestamp(
      closeDate,
      "F"
    )}). React below if you haven't yet!`;
  } else {
    const matchDate = new Date(announcement.matchTime);
    const location = announcement.location
      ? ` at **${announcement.location}**`
      : "";
    content = `⏰ **Match reminder:** ${teamMatch} starts ${discordTimestamp(
      matchDate,
      "R"
    )} (${discordTimestamp(matchDate, "F")})${location}.`;
  }

  await message.reply({
    content: `${mention}${content}`,
    allowedMentions,
  });
}

async function handleEvent(
  client: Client,
  announcement: MatchAnnouncement,
  event: SchedulerEvent
): Promise<void> {
  if (event.kind === "close") {
    await closeAnnouncement(client, announcement.id);
    return;
  }

  const handled = [
    ...new Set([...(announcement.handledReminders ?? []), event.kind]),
  ];
  updateAnnouncement(announcement.id, { handledReminders: handled });

  try {
    await sendReminder(client, announcement, event.kind);
  } catch (err) {
    console.error(
      `Failed to send ${event.kind} reminder for announcement ${announcement.id}:`,
      err
    );
  }
}

async function processNextEvent(client: Client, id: string): Promise<void> {
  if (processing.has(id)) return;
  processing.add(id);

  try {
    const announcement = getAnnouncement(id);
    if (!announcement) return;

    const next = getPendingEvents(announcement)[0];
    if (!next || next.at > Date.now()) return;

    await handleEvent(client, announcement, next);
  } finally {
    processing.delete(id);
    scheduleNext(client, id);
  }
}

export interface PostAnnouncementInput {
  client: Client;
  guildId: string;
  channel: TextChannel;
  teamName: string;
  opponent: string;
  matchTime: Date;
  closesAt: Date;
  sport?: string;
  location?: string;
  pingRoleId?: string;
  source?: "manual" | "imleagues";
  createdBy: string;
  pingOnPost?: boolean;
  trackedTeamId?: string;
  externalGameKey?: string;
  externalGameType?: string;
}

export async function postMatchAnnouncement(
  input: PostAnnouncementInput
): Promise<MatchAnnouncement> {
  const draft: MatchAnnouncement = {
    id: "",
    guildId: input.guildId,
    channelId: input.channel.id,
    messageId: "",
    teamName: input.teamName,
    opponent: input.opponent,
    sport: input.sport,
    location: input.location,
    matchTime: input.matchTime.toISOString(),
    closesAt: input.closesAt.toISOString(),
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
    status: "open",
    source: input.source ?? "manual",
    pingRoleId: input.pingRoleId,
    trackedTeamId: input.trackedTeamId,
    externalGameKey: input.externalGameKey,
    externalGameType: input.externalGameType,
    handledReminders: [],
  };

  let content: string | undefined;
  let allowedMentions: MessageMentionOptions | undefined;
  if (input.pingOnPost && input.pingRoleId) {
    const roleMention = await buildRoleMention(input.channel.guild, input.pingRoleId);
    if (roleMention.mention) {
      content = roleMention.mention;
      allowedMentions = roleMention.allowedMentions;
    }
  }

  const message = await input.channel.send({
    ...(content ? { content, allowedMentions } : {}),
    embeds: [buildAnnouncementEmbed(draft)],
  });

  for (const emoji of Object.values(RSVP_EMOJIS)) {
    try {
      await message.react(emoji);
    } catch (err) {
      console.error(
        `Failed to add reaction ${emoji} to announcement ${message.id}:`,
        err
      );
    }
  }

  const announcement: MatchAnnouncement = {
    ...draft,
    id: message.id,
    messageId: message.id,
  };

  createAnnouncement(announcement);
  scheduleNext(input.client, announcement.id);
  return announcement;
}

async function performClose(
  client: Client,
  id: string
): Promise<MatchAnnouncement | null> {
  const current = getAnnouncement(id);
  if (!current || current.status !== "open") return current ?? null;

  try {
    const channel = await client.channels.fetch(current.channelId);
    if (!channel || channel.type !== ChannelType.GuildText) {
      throw new Error("Announcement channel is no longer a text channel.");
    }

    const textChannel = channel as TextChannel;
    const message = await textChannel.messages.fetch(current.messageId);
    const results = await collectRsvpResults(message);

    const updated = updateAnnouncement(id, {
      status: "closed",
      closedAt: new Date().toISOString(),
      results,
    });
    if (!updated) throw new Error("Announcement record no longer exists.");

    await message
      .edit({ embeds: [buildAnnouncementEmbed(updated, { results })] })
      .catch((err) => {
        console.error(`Failed to update match announcement ${id}:`, err);
      });

    return updated;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`Failed to close match announcement ${id}:`, err);
    return (
      updateAnnouncement(id, {
        status: "closed",
        closedAt: new Date().toISOString(),
        closeError: errorMessage,
      }) ?? null
    );
  }
}

export function closeAnnouncement(
  client: Client,
  id: string
): Promise<MatchAnnouncement | null> {
  const inFlight = closing.get(id);
  if (inFlight) return inFlight;

  const promise = performClose(client, id);
  closing.set(id, promise);
  promise.then(
    () => closing.delete(id),
    () => closing.delete(id)
  );
  return promise;
}

export async function cancelAnnouncement(
  client: Client,
  id: string
): Promise<MatchAnnouncement | null> {
  const current = getAnnouncement(id);
  if (!current || current.status === "cancelled") return current ?? null;

  cancelScheduledTimer(id);
  const updated =
    updateAnnouncement(id, {
      status: "cancelled",
      closedAt: new Date().toISOString(),
    }) ?? null;

  try {
    const channel = await client.channels.fetch(current.channelId);
    if (channel && channel.type === ChannelType.GuildText) {
      const message = await (channel as TextChannel).messages.fetch(current.messageId);
      await message.delete().catch((err) => {
        console.error(`Failed to delete cancelled announcement ${id} message:`, err);
      });
    }
  } catch (err) {
    console.error(`Failed to fetch message for cancelled announcement ${id}:`, err);
  }

  return updated;
}

export async function updateAnnouncementDetails(
  client: Client,
  id: string,
  updates: Partial<Pick<MatchAnnouncement, "teamName" | "opponent" | "sport" | "location">>
): Promise<MatchAnnouncement | null> {
  const current = getAnnouncement(id);
  if (!current || current.status === "cancelled") return current ?? null;

  const updated = updateAnnouncement(id, updates) ?? null;
  if (!updated) return null;

  try {
    const channel = await client.channels.fetch(updated.channelId);
    if (channel && channel.type === ChannelType.GuildText) {
      const message = await (channel as TextChannel).messages.fetch(updated.messageId);
      await message.edit({ embeds: [buildAnnouncementEmbed(updated)] });
    }
  } catch (err) {
    console.error(`Failed to update match announcement ${id} details:`, err);
  }

  return updated;
}

export function rescheduleAnnouncement(client: Client, id: string): void {
  scheduleNext(client, id);
}

/** Removes stored announcement records and stops their timers without touching Discord messages. */
export function removeAnnouncementRecords(ids: string[]): number {
  for (const id of ids) {
    cancelScheduledTimer(id);
  }
  return deleteAnnouncements(ids);
}

export function restoreOpenAnnouncements(client: Client): void {
  const active = listAnnouncements().filter(
    (announcement) => announcement.status !== "cancelled"
  );

  for (const announcement of active) {
    scheduleNext(client, announcement.id);
  }

  if (active.length > 0) {
    console.log(`⏰ Restored timers for ${active.length} match announcement(s).`);
  }
}
