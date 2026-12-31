import { randomBytes } from "crypto";
import {
  Channel,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextChannel,
} from "discord.js";
import { getConfig } from "../utils/guildConfig";
import {
  ImleaguesAnnouncementMode,
  TrackedTeam,
} from "../types";
import {
  addDaysToDateString,
  discordTimestamp,
  getDateStringInTimeZone,
  isValidTimeZone,
  parseClockTime,
  parseDurationMs,
} from "../utils/time";
import { setImleaguesPollMinutes } from "../services/configService";
import {
  extractNetworkId,
  extractTeamId,
  fetchNetworkSchedule,
} from "../services/imleagues/client";
import {
  ParsedScheduleGame,
  parseUsDateToIso,
} from "../services/imleagues/parsers";
import {
  createTrackedTeam,
  listTrackedGames,
  listTrackedTeams,
  updateTrackedTeam,
} from "../services/imleagues/store";
import {
  flushDuePendingAnnouncements,
  ImleaguesSyncStats,
  nudgeImleaguesScheduler,
  recomputePendingGamesForTeam,
  removeTrackedTeamAndGames,
  runImleaguesSync,
  runImleaguesSyncForTeam,
} from "../services/imleagues/service";

const BRAND_COLOR = 0x5865f2;
const DEFAULT_CLOSE_OFFSET = "24h";

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatTiming(team: TrackedTeam): string {
  if (team.announcementMode === "relative") {
    return `\`${team.announcementOffset ?? "0m"}\` before match`;
  }
  if (team.announcementMode === "fixed") {
    return `next occurrence of \`${team.announcementTime ?? "?"}\` (${team.timezone})`;
  }
  return "immediately when discovered";
}

function makeTeamId(): string {
  const existing = new Set(listTrackedTeams().map((team) => team.id));
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = randomBytes(4).toString("hex");
    if (!existing.has(id)) return id;
  }
  return randomBytes(8).toString("hex");
}

function resolveTrackedTeam(
  guildId: string,
  input: string
): { team?: TrackedTeam; error?: string } {
  const value = input.trim();
  if (!value) return { error: "Please provide a tracked team ID or name." };

  const teams = listTrackedTeams(guildId);
  const byId = teams.find((team) => team.id === value);
  if (byId) return { team: byId };

  const byExternalId = teams.filter((team) => team.teamId === value);
  if (byExternalId.length === 1) return { team: byExternalId[0] };
  if (byExternalId.length > 1) {
    return {
      error: `Multiple tracked teams use IMLeagues team ID \`${value}\`: ${byExternalId
        .map((team) => `\`${team.id}\` (${team.teamName})`)
        .join(", ")}. Use the tracked team ID instead.`,
    };
  }

  const lower = value.toLowerCase();
  const byName = teams.filter((team) => team.teamName.toLowerCase() === lower);
  if (byName.length === 1) return { team: byName[0] };
  if (byName.length > 1) {
    return {
      error: `Multiple tracked teams are named **${value}**: ${byName
        .map((team) => `\`${team.id}\``)
        .join(", ")}. Use the tracked team ID instead.`,
    };
  }

  return {
    error: `Tracked team \`${value}\` was not found. Use \`/imleagues list\` to see tracked team IDs.`,
  };
}

async function validateTextChannel(
  interaction: ChatInputCommandInteraction,
  channel: Channel | null | undefined
): Promise<{ channel?: TextChannel; error?: string }> {
  if (!channel || channel.type !== ChannelType.GuildText) {
    return { error: "Please choose a standard text channel for announcements." };
  }
  const textChannel = channel as TextChannel;
  const me = interaction.guild?.members.me;
  if (me && "permissionsFor" in textChannel) {
    const permissions = textChannel.permissionsFor(me);
    const required = [
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.ReadMessageHistory,
    ];
    if (!permissions?.has(required)) {
      return {
        error:
          "I need Send Messages, Embed Links, Add Reactions, and Read Message History permissions in that channel.",
      };
    }
  }
  return { channel: textChannel };
}

function formatSyncSummary(stats: ImleaguesSyncStats): string {
  const lines = [
    "🔄 **IMLeagues sync complete**",
    `• Networks fetched: **${stats.networksFetched}**`,
    `• Teams processed: **${stats.teamsProcessed}**`,
    `• New games: **${stats.newGames}**`,
    `• Updated games: **${stats.updatedGames}**`,
    `• Reposted announcements: **${stats.repostedAnnouncements}**`,
    `• Cancelled games: **${stats.cancelledGames}**`,
    `• Announcements posted: **${stats.announcementsPosted}**`,
  ];

  if (stats.errors.length > 0) {
    lines.push(`⚠️ Errors (${stats.errors.length}):`);
    for (const error of stats.errors.slice(0, 5)) {
      lines.push(`• ${truncate(error, 180)}`);
    }
    if (stats.errors.length > 5) {
      lines.push(`• …and ${stats.errors.length - 5} more`);
    }
  }

  return truncate(lines.join("\n"), 1900);
}

async function handleTrack(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const guild = interaction.guild!;
  const guildId = interaction.guildId!;
  const options = interaction.options;

  const networkRaw = options.getString("network", true).trim();
  const networkId = extractNetworkId(networkRaw);
  if (!networkId) {
    return fail(
      "❌ Invalid network URL or ID. Use an IMLeagues school URL like `https://www.imleagues.com/spa/intramural/<networkId>/home` or the network ID itself."
    );
  }

  const teamRaw = options.getString("team", true).trim();
  const teamId = extractTeamId(teamRaw);
  if (!teamId) {
    return fail(
      "❌ Invalid team URL or ID. Use an IMLeagues team URL like `https://www.imleagues.com/spa/team/<teamId>/home` or the team ID itself."
    );
  }

  const timezone = options.getString("timezone", true).trim();
  if (!isValidTimeZone(timezone)) {
    return fail(
      "❌ Invalid IANA timezone. Examples: `America/Chicago`, `America/New_York`, `America/Los_Angeles`, `UTC`."
    );
  }

  const selectedChannel = options.getChannel("channel") ?? interaction.channel;
  const channelResult = await validateTextChannel(
    interaction,
    selectedChannel as Channel | null
  );
  if (!channelResult.channel) return fail(`❌ ${channelResult.error}`);
  const channel = channelResult.channel;

  const role = options.getRole("role", true);
  if (!guild.roles.cache.has(role.id)) {
    await guild.roles.fetch(role.id).catch(() => null);
    if (!guild.roles.cache.has(role.id)) {
      return fail("❌ The selected role could not be found in this server.");
    }
  }

  const duplicate = listTrackedTeams(guildId).find(
    (team) => team.networkId === networkId && team.teamId === teamId
  );
  if (duplicate) {
    return fail(
      `❌ That IMLeagues team is already tracked as \`${duplicate.id}\` (${duplicate.teamName}). Use \`/imleagues edit\` to change it.`
    );
  }

  const mode = (options.getString("timing") ?? "immediate") as ImleaguesAnnouncementMode;
  const offsetRaw = options.getString("offset")?.trim() || undefined;
  const timeRaw = options.getString("time")?.trim() || undefined;

  if (offsetRaw && mode !== "relative") {
    return fail("❌ `offset` can only be used when `timing` is `Relative`.");
  }
  if (timeRaw && mode !== "fixed") {
    return fail("❌ `time` can only be used when `timing` is `Fixed time of day`.");
  }

  let announcementOffset: string | undefined;
  let announcementTime: string | undefined;

  if (mode === "relative") {
    if (!offsetRaw || !parseDurationMs(offsetRaw)) {
      return fail(
        "❌ Relative timing requires `offset`, a duration like `2h`, `90m`, or `1d`."
      );
    }
    announcementOffset = offsetRaw;
  } else if (mode === "fixed") {
    if (!timeRaw) {
      return fail(
        "❌ Fixed time-of-day timing requires `time`, a 24-hour clock time like `18:00` (in the team timezone)."
      );
    }
    const normalized = parseClockTime(timeRaw);
    if (!normalized) {
      return fail(
        "❌ Invalid `time`. Use a clock time like `18:00` or `6:00pm`."
      );
    }
    announcementTime = normalized;
  }

  const closeOffsetRaw = options.getString("close_offset")?.trim() || DEFAULT_CLOSE_OFFSET;
  if (!parseDurationMs(closeOffsetRaw)) {
    return fail("❌ Invalid `close_offset`. Use a duration like `24h`, `12h`, or `90m`.");
  }

  const nameRaw = options.getString("name")?.trim();
  if (nameRaw !== undefined && !nameRaw) {
    return fail("❌ `name` cannot be empty when provided.");
  }

  const team = createTrackedTeam({
    id: makeTeamId(),
    guildId,
    networkId,
    networkUrl: /^https?:\/\//i.test(networkRaw) ? networkRaw : undefined,
    teamId,
    teamUrl: /^https?:\/\//i.test(teamRaw) ? teamRaw : undefined,
    teamName: nameRaw ? nameRaw.slice(0, 100) : teamId,
    roleId: role.id,
    channelId: channel.id,
    timezone,
    announcementMode: mode,
    announcementOffset,
    announcementTime,
    closeOffset: closeOffsetRaw,
    enabled: true,
    createdAt: new Date().toISOString(),
    createdBy: interaction.user.id,
  });

  const client = interaction.client as Client;
  let syncSummary = "Initial sync has not run yet.";
  try {
    const stats = await runImleaguesSyncForTeam(client, team);
    syncSummary = formatSyncSummary(stats);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    syncSummary = `⚠️ Initial sync failed: ${truncate(message, 500)}`;
  }

  return interaction.editReply({
    content: truncate(
      `✅ Now tracking **${team.teamName}** as \`${team.id}\`.\n` +
        `• Network: \`${team.networkId}\` · Team: \`${team.teamId}\`\n` +
        `• Role: <@&${team.roleId}> · Channel: <#${team.channelId}>\n` +
        `• Timezone: \`${team.timezone}\` · Timing: ${formatTiming(team)}\n` +
        `• RSVP close: \`${team.closeOffset}\` before match\n\n` +
        syncSummary,
      1950
    ),
  });
}

async function handleEdit(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const guildId = interaction.guildId!;
  const options = interaction.options;

  const resolved = resolveTrackedTeam(
    guildId,
    options.getString("team", true)
  );
  if (!resolved.team) return fail(`❌ ${resolved.error}`);
  const team = resolved.team;

  const changes: Partial<TrackedTeam> = {};
  const changedLabels: string[] = [];

  const nameOption = options.getString("name");
  if (nameOption !== null) {
    const name = nameOption.trim();
    if (!name) return fail("❌ `name` cannot be empty.");
    changes.teamName = name.slice(0, 100);
    changedLabels.push("name");
  }

  const roleOption = options.getRole("role");
  if (roleOption) {
    const guild = interaction.guild!;
    if (!guild.roles.cache.has(roleOption.id)) {
      await guild.roles.fetch(roleOption.id).catch(() => null);
      if (!guild.roles.cache.has(roleOption.id)) {
        return fail("❌ The selected role could not be found in this server.");
      }
    }
    changes.roleId = roleOption.id;
    changedLabels.push("role");
  }

  const channelOption = options.getChannel("channel");
  if (channelOption) {
    const channelResult = await validateTextChannel(
      interaction,
      channelOption as Channel
    );
    if (!channelResult.channel) return fail(`❌ ${channelResult.error}`);
    changes.channelId = channelResult.channel.id;
    changedLabels.push("channel");
  }

  const timezoneOption = options.getString("timezone");
  if (timezoneOption !== null) {
    const timezone = timezoneOption.trim();
    if (!isValidTimeZone(timezone)) {
      return fail(
        "❌ Invalid IANA timezone. Examples: `America/Chicago`, `America/New_York`, `America/Los_Angeles`, `UTC`."
      );
    }
    changes.timezone = timezone;
    changedLabels.push("timezone");
  }

  const closeOffsetOption = options.getString("close_offset");
  if (closeOffsetOption !== null) {
    const closeOffset = closeOffsetOption.trim();
    if (!parseDurationMs(closeOffset)) {
      return fail("❌ Invalid `close_offset`. Use a duration like `24h`, `12h`, or `90m`.");
    }
    changes.closeOffset = closeOffset;
    changedLabels.push("close offset");
  }

  const enabledOption = options.getBoolean("enabled");
  if (enabledOption !== null) {
    changes.enabled = enabledOption;
    changedLabels.push(enabledOption ? "enabled" : "disabled");
  }

  const timingOption = options.getString("timing") as ImleaguesAnnouncementMode | null;
  const offsetOption = options.getString("offset");
  const timeOption = options.getString("time");
  const timingTouched =
    timingOption !== null || offsetOption !== null || timeOption !== null;

  if (timingTouched) {
    const newMode = timingOption ?? team.announcementMode;
    const offsetRaw = offsetOption?.trim() || undefined;
    const timeRaw = timeOption?.trim() || undefined;

    if (offsetRaw && newMode !== "relative") {
      return fail("❌ `offset` can only be used when `timing` is `Relative`.");
    }
    if (timeRaw && newMode !== "fixed") {
      return fail("❌ `time` can only be used when `timing` is `Fixed time of day`.");
    }

    changes.announcementMode = newMode;
    if (newMode === "relative") {
      const offset =
        offsetRaw ??
        (team.announcementMode === "relative" ? team.announcementOffset : undefined);
      if (!offset || !parseDurationMs(offset)) {
        return fail(
          "❌ Relative timing requires a valid `offset` like `2h`, `90m`, or `1d`."
        );
      }
      changes.announcementOffset = offset;
      changes.announcementTime = undefined;
    } else if (newMode === "fixed") {
      const candidate =
        timeRaw ??
        (team.announcementMode === "fixed" ? team.announcementTime : undefined);
      const normalized = candidate ? parseClockTime(candidate) : null;
      if (!normalized) {
        return fail(
          "❌ Fixed time-of-day timing requires a valid `time` like `18:00` or `6:00pm`."
        );
      }
      changes.announcementTime = normalized;
      changes.announcementOffset = undefined;
    } else {
      changes.announcementOffset = undefined;
      changes.announcementTime = undefined;
    }
    changedLabels.push("timing");
  }

  if (changedLabels.length === 0) {
    return fail("❌ No changes specified. Provide at least one option to update.");
  }

  const updated = updateTrackedTeam(team.id, changes);
  if (!updated) return fail("❌ Tracked team record no longer exists.");

  const client = interaction.client as Client;
  let extraLines: string[] = [];

  if (changes.timezone) {
    try {
      const stats = await runImleaguesSyncForTeam(client, updated);
      extraLines.push(
        `🔄 Synced with the new timezone: ${stats.errors.length} error(s).`
      );
      if (stats.errors.length > 0) {
        extraLines.push(`• ${truncate(stats.errors[0], 200)}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      extraLines.push(`⚠️ Sync failed after timezone change: ${truncate(message, 200)}`);
    }
  }

  if (changes.timezone || changes.closeOffset || timingTouched) {
    recomputePendingGamesForTeam(updated);
  }

  if (timingTouched && updated.enabled) {
    try {
      const flushed = await flushDuePendingAnnouncements(client);
      if (flushed.posted > 0) {
        extraLines.push(`📣 Posted ${flushed.posted} due announcement(s).`);
      }
      if (flushed.errors.length > 0) {
        extraLines.push(`⚠️ ${truncate(flushed.errors[0], 200)}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      extraLines.push(`⚠️ Failed to flush pending announcements: ${truncate(message, 200)}`);
    }
  }

  const lines = [
    `✅ Updated tracked team **${updated.teamName}** (\`${updated.id}\`) — ${changedLabels.join(", ")}.`,
    `• Role: <@&${updated.roleId}> · Channel: <#${updated.channelId}>`,
    `• Timezone: \`${updated.timezone}\` · Timing: ${formatTiming(updated)}`,
    `• RSVP close: \`${updated.closeOffset}\` · ${updated.enabled ? "Enabled" : "Disabled"}`,
    ...extraLines,
  ];

  return interaction.editReply({ content: truncate(lines.join("\n"), 1900) });
}

async function handleList(interaction: ChatInputCommandInteraction): Promise<unknown> {
  const guildId = interaction.guildId!;
  const teams = listTrackedTeams(guildId);
  if (teams.length === 0) {
    return interaction.reply({
      content:
        "No IMLeagues teams are tracked in this server yet. Use `/imleagues track` to add one.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const shown = teams.slice(0, 20);
  const pollMinutes = getConfig(guildId).imleaguesPollMinutes;
  const embed = new EmbedBuilder()
    .setTitle("📅 IMLeagues Tracked Teams")
    .setColor(BRAND_COLOR)
    .setDescription(
      `Poll interval: every **${pollMinutes} minute(s)**. Showing ${shown.length} of ${teams.length} team(s).`
    );

  for (const team of shown) {
    const games = listTrackedGames({ trackedTeamId: team.id });
    const pending = games.filter((game) => game.state === "pending");
    const announced = games.filter((game) => game.state === "announced");
    const tbd = pending.filter((game) => !game.startTime).length;
    const nextGame = [...pending, ...announced]
      .filter((game) => game.startTime && Date.parse(game.startTime) > Date.now())
      .sort((a, b) => Date.parse(a.startTime!) - Date.parse(b.startTime!))[0];

    const lines = [
      `ID: \`${team.id}\`${team.enabled ? "" : " **(disabled)**"}`,
      `Network: \`${team.networkId}\` · Team: \`${team.teamId}\``,
      `Role: <@&${team.roleId}> · Channel: <#${team.channelId}>`,
      `Timezone: \`${team.timezone}\` · Timing: ${formatTiming(team)}`,
      `Close offset: \`${team.closeOffset}\``,
      `Pending: **${pending.length}**${tbd ? ` (${tbd} TBD)` : ""} · Announced: **${announced.length}**`,
    ];

    if (nextGame?.startTime) {
      lines.push(
        `Next: ${discordTimestamp(new Date(nextGame.startTime), "f")} vs ${nextGame.opponent}`
      );
    }
    if (team.lastSyncAt) {
      lines.push(`Last sync: ${discordTimestamp(new Date(team.lastSyncAt), "R")}`);
    } else {
      lines.push("Last sync: never");
    }
    if (team.lastSyncError) {
      lines.push(`⚠️ Last error: ${truncate(team.lastSyncError, 250)}`);
    }

    embed.addFields({
      name: truncate(team.teamName || team.id, 256),
      value: truncate(lines.join("\n"), 1024),
    });
  }

  if (teams.length > shown.length) {
    embed.setFooter({
      text: `${teams.length - shown.length} more team(s) not shown.`,
    });
  }

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleSync(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const guildId = interaction.guildId!;
  const teamInput = interaction.options.getString("team");
  const client = interaction.client as Client;

  let stats: ImleaguesSyncStats;
  if (teamInput) {
    const resolved = resolveTrackedTeam(guildId, teamInput);
    if (!resolved.team) return fail(`❌ ${resolved.error}`);
    stats = await runImleaguesSyncForTeam(client, resolved.team);
  } else {
    stats = await runImleaguesSync(client);
  }

  return interaction.editReply({ content: formatSyncSummary(stats) });
}

async function handleRemove(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const guildId = interaction.guildId!;
  const resolved = resolveTrackedTeam(
    guildId,
    interaction.options.getString("team", true)
  );
  if (!resolved.team) return fail(`❌ ${resolved.error}`);

  const result = await removeTrackedTeamAndGames(
    interaction.client as Client,
    resolved.team.id
  );
  return interaction.editReply({
    content:
      `🗑️ Stopped tracking **${resolved.team.teamName}** (\`${resolved.team.id}\`).\n` +
      `• Removed ${result.removedGames} game record(s).\n` +
      `• Cancelled ${result.cancelledAnnouncements} announcement(s) and stopped their timers.`,
  });
}

async function handleSearch(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const options = interaction.options;

  const networkRaw = options.getString("network", true).trim();
  const networkId = extractNetworkId(networkRaw);
  if (!networkId) {
    return fail(
      "❌ Invalid network URL or ID. Use an IMLeagues school URL like `https://www.imleagues.com/spa/intramural/<networkId>/home` or the network ID itself."
    );
  }

  const query = options.getString("query", true).trim();
  if (!query) return fail("❌ Query cannot be empty.");

  const today = getDateStringInTimeZone(new Date(), "UTC");
  const startOption = options.getString("start_date")?.trim();
  const endOption = options.getString("end_date")?.trim();
  const startDate = startOption ? parseUsDateToIso(startOption) : addDaysToDateString(today, -180);
  const endDate = endOption ? parseUsDateToIso(endOption) : addDaysToDateString(today, 365);
  if (!startDate || !endDate) {
    return fail("❌ Invalid date. Use `YYYY-MM-DD` for `start_date` and `end_date`.");
  }
  if (startDate > endDate) {
    return fail("❌ `start_date` must be on or before `end_date`.");
  }

  let blocks: ParsedScheduleGame[];
  try {
    blocks = await fetchNetworkSchedule(networkId, startDate, endDate);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fail(`❌ IMLeagues schedule request failed: ${truncate(message, 500)}`);
  }

  const queryLower = query.toLowerCase();
  const queryTeamId = extractTeamId(query)?.toLowerCase();
  const teams = new Map<string, { name: string; games: Set<string> }>();

  const considerTeam = (
    teamId: string | undefined,
    name: string | undefined,
    gameKey: string
  ) => {
    if (!teamId) return;
    const idLower = teamId.toLowerCase();
    const normalizedName = name?.trim() ?? "";
    const nameMatches =
      normalizedName !== "" &&
      normalizedName.toLowerCase() !== "tbd" &&
      normalizedName.toLowerCase().includes(queryLower);
    const matches =
      idLower.includes(queryLower) ||
      (queryTeamId !== undefined && idLower === queryTeamId) ||
      nameMatches;
    if (!matches) return;

    const entry = teams.get(teamId) ?? {
      name: normalizedName && normalizedName !== "TBD" ? normalizedName : "(name TBD)",
      games: new Set<string>(),
    };
    if (
      entry.name === "(name TBD)" &&
      normalizedName &&
      normalizedName !== "TBD"
    ) {
      entry.name = normalizedName;
    }
    entry.games.add(gameKey);
    teams.set(teamId, entry);
  };

  for (const block of blocks) {
    considerTeam(block.home.teamId, block.home.name, block.externalGameKey);
    considerTeam(block.away.teamId, block.away.name, block.externalGameKey);
  }

  if (teams.size === 0) {
    return fail(
      `No IMLeagues teams matched \`${query}\` on network \`${networkId}\` between ${startDate} and ${endDate}.\n` +
        "Try a different query or a wider `start_date`/`end_date` range."
    );
  }

  const results = [...teams.entries()]
    .map(([teamId, entry]) => ({
      teamId,
      name: entry.name,
      count: entry.games.size,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const shown = results.slice(0, 25);
  const lines = shown.map(
    (result) =>
      `• **${truncate(result.name, 80)}** — \`${result.teamId}\` · ${result.count} game(s)`
  );
  if (results.length > shown.length) {
    lines.push(`…and ${results.length - shown.length} more result(s).`);
  }

  const embed = new EmbedBuilder()
    .setTitle("🔎 IMLeagues Team Search")
    .setColor(BRAND_COLOR)
    .setDescription(
      truncate(
        `Network: \`${networkId}\` · Range: \`${startDate}\` → \`${endDate}\`\n\n${lines.join("\n")}`,
        4000
      )
    );

  return interaction.editReply({ embeds: [embed] });
}

type TeamResultOutcome = "win" | "loss" | "tie" | "unknown";

function outcomeForTeam(block: ParsedScheduleGame, teamId: string): TeamResultOutcome {
  const isHome = block.home.teamId === teamId;
  if (block.winner === "tie") return "tie";
  if (block.winner === "home") return isHome ? "win" : "loss";
  if (block.winner === "away") return isHome ? "loss" : "win";

  const teamScore = isHome ? block.homeScore : block.awayScore;
  const opponentScore = isHome ? block.awayScore : block.homeScore;
  if (teamScore !== undefined && opponentScore !== undefined) {
    if (teamScore > opponentScore) return "win";
    if (teamScore < opponentScore) return "loss";
    return "tie";
  }
  return "unknown";
}

async function handleResults(interaction: ChatInputCommandInteraction): Promise<unknown> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (content: string) => interaction.editReply({ content });
  const guildId = interaction.guildId!;
  const options = interaction.options;

  const resolved = resolveTrackedTeam(guildId, options.getString("team", true));
  if (!resolved.team) return fail(`❌ ${resolved.error}`);
  const team = resolved.team;

  const days = options.getInteger("days") ?? 180;
  const limit = options.getInteger("limit") ?? 10;
  if (days < 1 || days > 730) {
    return fail("❌ `days` must be a whole number between 1 and 730.");
  }
  if (limit < 1 || limit > 25) {
    return fail("❌ `limit` must be a whole number between 1 and 25.");
  }

  const today = getDateStringInTimeZone(new Date(), team.timezone);
  const startDate = addDaysToDateString(today, -days);

  let blocks: ParsedScheduleGame[];
  try {
    blocks = await fetchNetworkSchedule(team.networkId, startDate, today);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fail(`❌ IMLeagues schedule request failed: ${truncate(message, 500)}`);
  }

  const gamesByKey = new Map<
    string,
    { block: ParsedScheduleGame; outcome: TeamResultOutcome }
  >();
  for (const block of blocks) {
    const isHome = block.home.teamId === team.teamId;
    const isAway = block.away.teamId === team.teamId;
    if (!isHome && !isAway) continue;
    if (gamesByKey.has(block.externalGameKey)) continue;

    const completed = Boolean(
      (block.statusText && /(complete|final)/i.test(block.statusText)) ||
        block.winner !== undefined
    );
    if (!completed) continue;
    gamesByKey.set(block.externalGameKey, {
      block,
      outcome: outcomeForTeam(block, team.teamId),
    });
  }

  if (gamesByKey.size === 0) {
    return fail(
      `No completed matches found for **${team.teamName}** in the last ${days} day(s) (${startDate} → ${today}).\n` +
        "Try a larger `days` value."
    );
  }

  const games = [...gamesByKey.values()].sort((a, b) => {
    const byDate = (b.block.date ?? "").localeCompare(a.block.date ?? "");
    if (byDate !== 0) return byDate;
    return b.block.externalGameKey.localeCompare(a.block.externalGameKey);
  });

  const record = { wins: 0, losses: 0, ties: 0 };
  for (const game of games) {
    if (game.outcome === "win") record.wins++;
    else if (game.outcome === "loss") record.losses++;
    else if (game.outcome === "tie") record.ties++;
  }

  const shown = games.slice(0, limit);
  const lines = shown.map(({ block, outcome }) => {
    const isHome = block.home.teamId === team.teamId;
    const opponent = isHome ? block.away.name : block.home.name;
    const teamScore = isHome ? block.homeScore : block.awayScore;
    const opponentScore = isHome ? block.awayScore : block.homeScore;
    const score =
      teamScore !== undefined && opponentScore !== undefined
        ? ` ${teamScore}–${opponentScore}`
        : "";
    const marker =
      outcome === "win"
        ? `🟢 **W${score}**`
        : outcome === "loss"
          ? `🔴 **L${score}**`
          : outcome === "tie"
            ? `⚪ **T${score}**`
            : "➖ **—**";
    const playoff = block.gameTypeCode === "P" ? " · Playoff" : "";
    return `${marker} vs **${truncate(opponent || "TBD", 60)}** — ${
      block.date ?? "date TBD"
    }${playoff}`;
  });

  const embed = new EmbedBuilder()
    .setTitle(`🏆 Match Results — ${truncate(team.teamName, 220)}`)
    .setColor(BRAND_COLOR)
    .setDescription(
      truncate(
        `Record: **${record.wins}–${record.losses}–${record.ties}** (W–L–T) · Range: \`${startDate}\` → \`${today}\`\n` +
          `Showing ${shown.length} of ${games.length} completed match(es), newest first.\n\n` +
          lines.join("\n"),
        4000
      )
    )
    .setFooter({ text: `Network: ${team.networkId} · Team: ${team.teamId}` });

  return interaction.editReply({ embeds: [embed] });
}

async function handlePoll(interaction: ChatInputCommandInteraction): Promise<unknown> {
  const guildId = interaction.guildId!;
  const minutes = interaction.options.getInteger("minutes", true);
  const result = setImleaguesPollMinutes(guildId, minutes);
  if (!result.ok) {
    return interaction.reply({
      content: `❌ ${result.error}`,
      flags: MessageFlags.Ephemeral,
    });
  }
  nudgeImleaguesScheduler();
  return interaction.reply({
    content: `✅ IMLeagues poll interval set to every **${minutes} minute(s)**. The scheduler will refresh on its next tick.`,
    flags: MessageFlags.Ephemeral,
  });
}

export default {
  data: new SlashCommandBuilder()
    .setName("imleagues")
    .setDescription("Track IMLeagues teams and announce their games automatically")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("track")
        .setDescription("Track an IMLeagues team and announce its future games")
        .addStringOption((o) =>
          o
            .setName("network")
            .setDescription("School URL (/spa/intramural/<id>/home) or network ID")
            .setRequired(true)
        )
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Team URL (/spa/team/<teamId>/home) or team ID")
            .setRequired(true)
        )
        .addRoleOption((o) =>
          o
            .setName("role")
            .setDescription("Discord role to ping for this team's announcements and reminders")
            .setRequired(true)
        )
        .addStringOption((o) =>
          o
            .setName("timezone")
            .setDescription("IANA timezone, e.g. America/Chicago or UTC (not CST/CDT)")
            .setRequired(true)
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Announcement channel (default: current channel; must be text)")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("name")
            .setDescription("Optional display name up to 100 chars (default: team ID/name)")
            .setMaxLength(100)
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("timing")
            .setDescription("Initial announcement timing (default: Immediate)")
            .addChoices(
              { name: "Immediate (post when discovered)", value: "immediate" },
              { name: "Relative (offset before match)", value: "relative" },
              { name: "Fixed time of day (in team timezone)", value: "fixed" }
            )
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("offset")
            .setDescription("Required for Relative: duration before match (e.g. 90m, 2h, 1d)")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("time")
            .setDescription("Required for Fixed: clock time HH:mm or h:mmam/pm (team tz)")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("close_offset")
            .setDescription("RSVP close duration before match (e.g. 24h, 90m; default: 24h)")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("edit")
        .setDescription("Edit a tracked IMLeagues team's settings")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Tracked team ID (from /imleagues list) or exact team name")
            .setRequired(true)
        )
        .addRoleOption((o) =>
          o
            .setName("role")
            .setDescription("New Discord role to ping for announcements and reminders")
            .setRequired(false)
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("New announcement text channel")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("timezone")
            .setDescription("New IANA timezone, e.g. America/Chicago or UTC")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("name")
            .setDescription("New display name up to 100 chars")
            .setMaxLength(100)
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("timing")
            .setDescription("New initial announcement timing")
            .addChoices(
              { name: "Immediate (post when discovered)", value: "immediate" },
              { name: "Relative (offset before match)", value: "relative" },
              { name: "Fixed time of day (in team timezone)", value: "fixed" }
            )
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("offset")
            .setDescription("Required when timing is Relative: duration e.g. 90m, 2h, 1d")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("time")
            .setDescription("Required when timing is Fixed: HH:mm or h:mmam/pm in team tz")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("close_offset")
            .setDescription("New RSVP close duration before match (e.g. 24h, 90m)")
            .setRequired(false)
        )
        .addBooleanOption((o) =>
          o
            .setName("enabled")
            .setDescription("True to enable automatic tracking, false to disable")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("List tracked IMLeagues teams and their sync status")
    )
    .addSubcommand((sub) =>
      sub
        .setName("sync")
        .setDescription("Refresh IMLeagues schedules immediately")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Tracked team ID or exact name (omit to sync all teams)")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Stop tracking an IMLeagues team")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Tracked team ID (from /imleagues list) or exact team name")
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("search")
        .setDescription("Search an IMLeagues network schedule for team IDs")
        .addStringOption((o) =>
          o
            .setName("network")
            .setDescription("School URL (/spa/intramural/<id>/home) or network ID")
            .setRequired(true)
        )
        .addStringOption((o) =>
          o
            .setName("query")
            .setDescription("Team name or team ID fragment (case-insensitive)")
            .setRequired(true)
        )
        .addStringOption((o) =>
          o
            .setName("start_date")
            .setDescription("Start date YYYY-MM-DD (default: 180 days ago)")
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("end_date")
            .setDescription("End date YYYY-MM-DD (default: 365 days ahead)")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("results")
        .setDescription("Show completed match results (Win/Loss/Tie) for a tracked team")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Tracked team ID (from /imleagues list) or exact team name")
            .setRequired(true)
        )
        .addIntegerOption((o) =>
          o
            .setName("days")
            .setDescription("Look back this many days from today (1-730, default: 180)")
            .setMinValue(1)
            .setMaxValue(730)
            .setRequired(false)
        )
        .addIntegerOption((o) =>
          o
            .setName("limit")
            .setDescription("Max completed matches to show, newest first (1-25, default: 10)")
            .setMinValue(1)
            .setMaxValue(25)
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("poll")
        .setDescription("Set the IMLeagues schedule poll interval for this server")
        .addIntegerOption((o) =>
          o
            .setName("minutes")
            .setDescription("Whole minutes between 1 and 1440 (default: 15)")
            .setMinValue(1)
            .setMaxValue(1440)
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guildId || !interaction.guild) {
      return interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content:
          "❌ You need the **Administrator** permission to use `/imleagues`.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "track") return handleTrack(interaction);
    if (subcommand === "edit") return handleEdit(interaction);
    if (subcommand === "list") return handleList(interaction);
    if (subcommand === "sync") return handleSync(interaction);
    if (subcommand === "remove") return handleRemove(interaction);
    if (subcommand === "search") return handleSearch(interaction);
    if (subcommand === "results") return handleResults(interaction);
    if (subcommand === "poll") return handlePoll(interaction);
  },
};
