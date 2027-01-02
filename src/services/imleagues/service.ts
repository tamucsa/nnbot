import { ChannelType, Client, EmbedBuilder, TextChannel } from "discord.js";
import { TrackedGame, TrackedTeam } from "../../types";
import { getConfig } from "../../utils/guildConfig";
import {
  addDaysToDateString,
  getDateStringInTimeZone,
  localDateTimeToUtc,
  nextOccurrenceOfLocalTime,
  parseDurationMs,
} from "../../utils/time";
import {
  cancelAnnouncement,
  closeAnnouncement,
  postMatchAnnouncement,
  updateAnnouncementDetails,
} from "../matchAnnouncementService";
import { listAnnouncements } from "../announcementStore";
import { fetchNetworkSchedule, fetchScorecard } from "./client";
import { ParsedScheduleGame, ParsedScorecard, parseUnambiguousScheduleTime } from "./parsers";
import {
  deleteTrackedGame,
  deleteTrackedGamesForTeam,
  deleteTrackedTeam,
  getTrackedGame,
  getTrackedTeam,
  listTrackedGames,
  listTrackedTeams,
  saveTrackedGame,
  trackedGameId,
  updateTrackedGame,
  updateTrackedTeam,
} from "./store";

const DEFAULT_CLOSE_OFFSET_MS = 24 * 60 * 60 * 1000;
const SCHEDULE_LOOKAHEAD_DAYS = 180;
const SCHEDULE_LOOKBACK_DAYS = 2;
const POST_RETRY_DELAY_MS = 60_000;
const TICK_INTERVAL_MS = 30_000;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

interface GameSnapshot {
  date?: string;
  startTime?: string;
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
}

export interface ImleaguesSyncStats {
  startedAt: string;
  finishedAt: string;
  networksFetched: number;
  teamsProcessed: number;
  newGames: number;
  updatedGames: number;
  repostedAnnouncements: number;
  cancelledGames: number;
  announcementsPosted: number;
  errors: string[];
}

export interface FlushResult {
  posted: number;
  errors: string[];
}

let syncInFlight: Promise<ImleaguesSyncStats> | null = null;
const teamSyncInFlight = new Map<string, Promise<ImleaguesSyncStats>>();
let flushInFlight: Promise<FlushResult> | null = null;
const processingGameIds = new Set<string>();
const processingResultGameIds = new Set<string>();

let schedulerStarted = false;
let schedulerClient: Client | undefined;
let tickTimer: NodeJS.Timeout | undefined;
let tickRunning = false;
let nextSyncAt = 0;
let consecutiveSyncFailures = 0;

function cleanText(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

function composeLocation(facility?: string, surface?: string): string | undefined {
  const parts = [cleanText(facility), cleanText(surface)].filter((part): part is string =>
    Boolean(part),
  );
  if (parts.length === 0) return undefined;
  return [...new Set(parts)].join(", ");
}

function closeOffsetMs(team: TrackedTeam): number {
  return parseDurationMs(team.closeOffset) ?? DEFAULT_CLOSE_OFFSET_MS;
}

export function computeAnnounceAt(
  team: TrackedTeam,
  startTime: Date,
  now: Date = new Date(),
): Date | undefined {
  const matchMs = startTime.getTime();
  if (!Number.isFinite(matchMs) || matchMs <= now.getTime()) return undefined;

  const closesMs = matchMs - closeOffsetMs(team);
  const nowMs = now.getTime();

  if (team.announcementMode === "relative") {
    const offsetMs = parseDurationMs(team.announcementOffset ?? "") ?? 0;
    const target = matchMs - offsetMs;
    if (target > nowMs && target < closesMs) return new Date(target);
    return new Date(nowMs);
  }

  if (team.announcementMode === "fixed" && team.announcementTime) {
    const next = nextOccurrenceOfLocalTime(team.announcementTime, team.timezone, now);
    if (next && next.getTime() > nowMs && next.getTime() < matchMs && next.getTime() < closesMs) {
      return next;
    }
    return new Date(nowMs);
  }

  return new Date(nowMs);
}

function statusIsCancelled(status?: string): boolean {
  return Boolean(status && /cancel/i.test(status));
}

function statusIsCompleted(status?: string): boolean {
  return Boolean(status && /(complete|final)/i.test(status));
}

function buildSnapshot(
  team: TrackedTeam,
  block: ParsedScheduleGame,
  details: ParsedScorecard | null,
  existing?: TrackedGame,
): GameSnapshot {
  const trackedIsHome = block.home.teamId === team.teamId;
  const trackedIsAway = block.away.teamId === team.teamId;
  const isHome = trackedIsHome ? true : trackedIsAway ? false : existing?.isHome;
  const otherTeam = trackedIsHome ? block.away : trackedIsAway ? block.home : undefined;
  const opponent =
    cleanText(otherTeam?.name) ??
    (trackedIsHome || trackedIsAway ? "TBD" : (existing?.opponent ?? "TBD"));

  const homeTeamName = cleanText(block.home.name) ?? existing?.homeTeamName ?? "TBD";
  const awayTeamName = cleanText(block.away.name) ?? existing?.awayTeamName ?? "TBD";

  const date = details?.date ?? block.date ?? existing?.date;
  // Scorecard details are authoritative when available: a missing time there
  // means the game is TBD, not that the schedule label should be reused.
  const clock = details ? details.time : parseUnambiguousScheduleTime(block.division);
  let startTime = existing?.startTime;
  if (details || !existing?.startTime) {
    if (date && clock) {
      const converted = localDateTimeToUtc(date, clock, team.timezone);
      startTime = converted ? converted.toISOString() : undefined;
    } else {
      startTime = undefined;
    }
  }

  const facility = cleanText(details?.facility) ?? cleanText(block.facility) ?? existing?.facility;
  const surface = cleanText(details?.surface) ?? cleanText(block.surface) ?? existing?.surface;
  const location = composeLocation(facility, surface) ?? existing?.location;

  return {
    date,
    startTime,
    isHome,
    homeTeamId: block.home.teamId ?? existing?.homeTeamId,
    homeTeamName,
    awayTeamId: block.away.teamId ?? existing?.awayTeamId,
    awayTeamName,
    opponent,
    sport: cleanText(block.sport) ?? existing?.sport,
    league: cleanText(block.league) ?? existing?.league,
    division: cleanText(block.division) ?? existing?.division,
    facility,
    surface,
    location,
    scorecardStatus:
      cleanText(details?.status) ?? cleanText(block.statusText) ?? existing?.scorecardStatus,
    homeScore: block.homeScore ?? existing?.homeScore,
    awayScore: block.awayScore ?? existing?.awayScore,
    winner: block.winner ?? existing?.winner,
  };
}

function snapshotUpdate(snapshot: GameSnapshot, now: Date): Partial<TrackedGame> {
  return {
    date: snapshot.date,
    startTime: snapshot.startTime,
    isHome: snapshot.isHome,
    homeTeamId: snapshot.homeTeamId,
    homeTeamName: snapshot.homeTeamName,
    awayTeamId: snapshot.awayTeamId,
    awayTeamName: snapshot.awayTeamName,
    opponent: snapshot.opponent,
    sport: snapshot.sport,
    league: snapshot.league,
    division: snapshot.division,
    facility: snapshot.facility,
    surface: snapshot.surface,
    location: snapshot.location,
    scorecardStatus: snapshot.scorecardStatus,
    homeScore: snapshot.homeScore,
    awayScore: snapshot.awayScore,
    winner: snapshot.winner,
    lastSeenAt: now.toISOString(),
  };
}

function metadataChanged(game: TrackedGame, snapshot: GameSnapshot): boolean {
  return (
    game.opponent !== snapshot.opponent ||
    game.location !== snapshot.location ||
    game.sport !== snapshot.sport
  );
}

async function getGameDetails(
  block: ParsedScheduleGame,
  teamId: string,
  cache: Map<string, ParsedScorecard | null>,
): Promise<ParsedScorecard | null> {
  if (cache.has(block.externalGameKey)) {
    return cache.get(block.externalGameKey) ?? null;
  }

  try {
    const details = await fetchScorecard(block.gameId, block.scorecardGameType, teamId);
    if (!details || !details.recognized) {
      cache.set(block.externalGameKey, null);
      return null;
    }
    cache.set(block.externalGameKey, details);
    return details;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`IMLeagues scorecard lookup failed for ${block.externalGameKey}: ${message}`);
    cache.set(block.externalGameKey, null);
    return null;
  }
}

type TeamResultOutcome = "win" | "loss" | "tie";

function resultOutcomeForTeam(
  team: TrackedTeam,
  game: TrackedGame,
):
  | {
      outcome: TeamResultOutcome;
      teamScore?: number;
      opponentScore?: number;
    }
  | undefined {
  const isHome = game.homeTeamId ? game.homeTeamId === team.teamId : game.isHome;
  if (isHome === undefined) return undefined;

  const teamScore = isHome ? game.homeScore : game.awayScore;
  const opponentScore = isHome ? game.awayScore : game.homeScore;

  let outcome: TeamResultOutcome | undefined;
  if (game.winner === "tie") {
    outcome = "tie";
  } else if (game.winner === "home") {
    outcome = isHome ? "win" : "loss";
  } else if (game.winner === "away") {
    outcome = isHome ? "loss" : "win";
  } else if (teamScore !== undefined && opponentScore !== undefined) {
    outcome = teamScore > opponentScore ? "win" : teamScore < opponentScore ? "loss" : "tie";
  }

  if (!outcome) return undefined;
  return { outcome, teamScore, opponentScore };
}

function buildResultEmbed(
  team: TrackedTeam,
  game: TrackedGame,
  result: { outcome: TeamResultOutcome; teamScore?: number; opponentScore?: number },
): EmbedBuilder {
  const resultEmoji = result.outcome === "win" ? "🟢" : result.outcome === "loss" ? "🔴" : "🤝";
  const resultLabel = result.outcome === "win" ? "Win" : result.outcome === "loss" ? "Loss" : "Tie";
  const color =
    result.outcome === "win" ? 0x57f287 : result.outcome === "loss" ? 0xed4245 : 0x95a5a6;
  const scoreText =
    result.teamScore !== undefined && result.opponentScore !== undefined
      ? `${result.teamScore}–${result.opponentScore}`
      : undefined;

  const lines = [
    `${resultEmoji} **${resultLabel}**${scoreText ? ` · **${scoreText}**` : ""} vs **${game.opponent}**`,
  ];
  const meta = [game.date, game.location].filter((part): part is string => Boolean(part));
  if (meta.length > 0) lines.push(meta.join(" · "));
  if (game.sport) lines.push(game.sport);

  return new EmbedBuilder()
    .setTitle(`🏁 Final Result — ${team.teamName.slice(0, 240)}`)
    .setColor(color)
    .setDescription(lines.join("\n"));
}

async function postCompletedResult(
  client: Client,
  team: TrackedTeam,
  gameId: string,
): Promise<void> {
  if (processingResultGameIds.has(gameId)) return;
  processingResultGameIds.add(gameId);

  try {
    const latest = getTrackedGame(gameId);
    if (!latest || latest.state !== "completed" || latest.resultAnnouncedAt) {
      return;
    }
    const result = resultOutcomeForTeam(team, latest);
    if (!result) return;

    const channel = await client.channels.fetch(team.channelId);
    if (!channel || channel.type !== ChannelType.GuildText) {
      throw new Error(
        `Announcement channel ${team.channelId} is missing or is not a text channel.`,
      );
    }

    const message = await (channel as TextChannel).send({
      embeds: [buildResultEmbed(team, latest, result)],
      allowedMentions: { parse: [] },
    });

    updateTrackedGame(latest.id, {
      resultAnnouncedAt: new Date().toISOString(),
      resultMessageId: message.id,
    });
  } finally {
    processingResultGameIds.delete(gameId);
  }
}

async function reconcileCompletedResults(
  client: Client,
  team: TrackedTeam,
  blocks: Map<string, ParsedScheduleGame>,
  now: Date,
): Promise<void> {
  const completed = listTrackedGames({
    trackedTeamId: team.id,
    state: "completed",
  });
  if (completed.length === 0) return;

  for (const game of completed) {
    if (game.resultAnnouncedAt) continue;
    const block = blocks.get(game.externalGameKey);
    if (!block) continue;
    if (statusIsCancelled(block.statusText)) continue;

    const hasResultData = Boolean(
      block.winner !== undefined ||
      block.homeScore !== undefined ||
      block.awayScore !== undefined ||
      (block.statusText && /(complete|final)/i.test(block.statusText)),
    );
    if (!hasResultData) continue;

    const snapshot = buildSnapshot(team, block, null, game);
    const updated = updateTrackedGame(game.id, snapshotUpdate(snapshot, now));
    if (!updated || !resultOutcomeForTeam(team, updated)) continue;

    try {
      await postCompletedResult(client, team, updated.id);
    } catch (err) {
      console.error(
        `Failed to post final result for IMLeagues game ${updated.externalGameKey}:`,
        err,
      );
    }
  }
}

async function cancelGameRecord(
  client: Client,
  game: TrackedGame,
  now: Date,
  reason: string,
): Promise<void> {
  if (game.state === "announced" && game.announcementId) {
    await cancelAnnouncement(client, game.announcementId).catch((err) => {
      console.error(
        `Failed to cancel announcement ${game.announcementId} for ${game.externalGameKey}:`,
        err,
      );
    });
  }
  deleteTrackedGame(game.id);
  console.log(
    `IMLeagues game ${game.externalGameKey} removed (${reason}) at ${now.toISOString()}.`,
  );
}

async function postPendingGame(
  client: Client,
  team: TrackedTeam,
  game: TrackedGame,
  now: Date,
): Promise<boolean> {
  if (processingGameIds.has(game.id)) return false;
  processingGameIds.add(game.id);

  try {
    const latest = getTrackedGame(game.id);
    if (!latest || latest.state !== "pending") return false;
    if (!latest.startTime) return false;

    const startTime = new Date(latest.startTime);
    if (Number.isNaN(startTime.getTime())) return false;
    if (startTime.getTime() <= now.getTime()) {
      updateTrackedGame(latest.id, {
        state: "completed",
        completedAt: now.toISOString(),
      });
      return false;
    }

    const channel = await client.channels.fetch(team.channelId);
    if (!channel || channel.type !== ChannelType.GuildText) {
      throw new Error(
        `Announcement channel ${team.channelId} is missing or is not a text channel.`,
      );
    }

    updateTrackedGame(latest.id, { lastPostAttemptAt: now.toISOString() });

    const closesAt = new Date(startTime.getTime() - closeOffsetMs(team));
    const announcement = await postMatchAnnouncement({
      client,
      guildId: team.guildId,
      channel: channel as TextChannel,
      teamName: team.teamName,
      opponent: latest.opponent,
      matchTime: startTime,
      closesAt,
      sport: latest.sport,
      location: latest.location,
      pingRoleId: team.roleId,
      pingOnPost: true,
      source: "imleagues",
      createdBy: "imleagues",
      trackedTeamId: team.id,
      externalGameKey: latest.externalGameKey,
      externalGameType: latest.scorecardGameType,
    });

    updateTrackedGame(latest.id, {
      state: "announced",
      announcementId: announcement.id,
      postedAt: new Date().toISOString(),
      lastPostAttemptAt: undefined,
    });

    if (closesAt.getTime() <= now.getTime()) {
      await closeAnnouncement(client, announcement.id).catch((err) => {
        console.error(
          `Failed to close announcement ${announcement.id} immediately after posting:`,
          err,
        );
      });
    }
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateTrackedGame(game.id, { lastPostAttemptAt: now.toISOString() });
    updateTrackedTeam(team.id, { lastSyncError: `Announcement post failed: ${message}` });
    throw err;
  } finally {
    processingGameIds.delete(game.id);
  }
}

export async function flushDuePendingAnnouncements(
  client: Client,
  options: { now?: Date } = {},
): Promise<FlushResult> {
  if (flushInFlight) return flushInFlight;

  const promise = performFlush(client, options.now ?? new Date()).finally(() => {
    flushInFlight = null;
  });
  flushInFlight = promise;
  return promise;
}

async function performFlush(client: Client, now: Date): Promise<FlushResult> {
  const result: FlushResult = { posted: 0, errors: [] };
  const pending = listTrackedGames({ state: "pending" });

  for (const game of pending) {
    if (processingGameIds.has(game.id)) continue;
    if (!game.announceAt) continue;
    const announceAtMs = Date.parse(game.announceAt);
    if (Number.isNaN(announceAtMs) || announceAtMs > now.getTime()) continue;

    if (game.lastPostAttemptAt) {
      const lastAttempt = Date.parse(game.lastPostAttemptAt);
      if (!Number.isNaN(lastAttempt) && now.getTime() - lastAttempt < POST_RETRY_DELAY_MS) {
        continue;
      }
    }

    const team = getTrackedTeam(game.trackedTeamId);
    if (!team || !team.enabled) continue;
    if (!game.startTime) continue;

    try {
      const posted = await postPendingGame(client, team, game, now);
      if (posted) result.posted++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed to post IMLeagues announcement for ${game.externalGameKey}:`, err);
      result.errors.push(`${team.teamName} (${game.externalGameKey}): ${message}`);
    }
  }

  return result;
}

async function reconcileTeam(
  client: Client,
  team: TrackedTeam,
  blocks: Map<string, ParsedScheduleGame>,
  detailsCache: Map<string, ParsedScorecard | null>,
  now: Date,
  stats: ImleaguesSyncStats,
): Promise<void> {
  const observedTeamName = [...blocks.values()]
    .map((block) => {
      if (block.home.teamId === team.teamId) return cleanText(block.home.name);
      if (block.away.teamId === team.teamId) return cleanText(block.away.name);
      return undefined;
    })
    .find((name) => Boolean(name) && name !== "TBD");

  if (observedTeamName && (!team.teamName || team.teamName === team.teamId)) {
    team.teamName = observedTeamName;
    updateTrackedTeam(team.id, { teamName: observedTeamName });
  }

  const today = getDateStringInTimeZone(now, team.timezone);
  const existingAll = listTrackedGames({ trackedTeamId: team.id });
  const existingByKey = new Map(existingAll.map((game) => [game.externalGameKey, game]));

  const activeGames: TrackedGame[] = [];
  for (const game of existingAll) {
    if (game.state !== "pending" && game.state !== "announced") continue;

    if (game.startTime) {
      const startMs = Date.parse(game.startTime);
      if (!Number.isNaN(startMs) && startMs <= now.getTime()) {
        updateTrackedGame(game.id, {
          state: "completed",
          completedAt: now.toISOString(),
        });
        continue;
      }
    }

    if (game.state === "pending" && !game.startTime && game.date && game.date < today) {
      updateTrackedGame(game.id, {
        state: "completed",
        completedAt: now.toISOString(),
      });
      continue;
    }

    activeGames.push(game);
  }

  const processedKeys = new Set<string>();

  for (const game of activeGames) {
    const key = game.externalGameKey;
    processedKeys.add(key);
    const block = blocks.get(key);

    if (!block) {
      await cancelGameRecord(client, game, now, "removed from schedule");
      stats.cancelledGames++;
      continue;
    }

    const details = await getGameDetails(block, team.teamId, detailsCache);
    const snapshot = buildSnapshot(team, block, details, game);

    if (statusIsCancelled(snapshot.scorecardStatus)) {
      await cancelGameRecord(client, game, now, "cancelled in IMLeagues");
      stats.cancelledGames++;
      continue;
    }

    if (statusIsCompleted(snapshot.scorecardStatus)) {
      updateTrackedGame(game.id, {
        ...snapshotUpdate(snapshot, now),
        state: "completed",
        completedAt: now.toISOString(),
      });
      continue;
    }

    const oldTime = game.startTime;
    const newTime = snapshot.startTime;
    const timeRemoved = Boolean(oldTime) && !newTime;
    const timeChanged = Boolean(oldTime) && Boolean(newTime) && oldTime !== newTime;
    const timeAdded = !oldTime && Boolean(newTime);
    const changedMetadata = metadataChanged(game, snapshot);

    if (timeRemoved) {
      if (game.state === "announced" && game.announcementId) {
        await cancelAnnouncement(client, game.announcementId).catch((err) => {
          console.error(`Failed to cancel announcement ${game.announcementId}:`, err);
        });
      }
      updateTrackedGame(game.id, {
        ...snapshotUpdate(snapshot, now),
        state: "pending",
        announceAt: undefined,
        announcementId: undefined,
        postedAt: undefined,
      });
      stats.updatedGames++;
      continue;
    }

    if (timeChanged) {
      if (game.state === "announced") {
        if (game.announcementId) {
          await cancelAnnouncement(client, game.announcementId).catch((err) => {
            console.error(
              `Failed to cancel announcement ${game.announcementId} before repost:`,
              err,
            );
          });
        }
        updateTrackedGame(game.id, {
          ...snapshotUpdate(snapshot, now),
          state: "pending",
          announcementId: undefined,
          postedAt: undefined,
          lastPostAttemptAt: undefined,
          announceAt: now.toISOString(),
        });
        stats.updatedGames++;
        stats.repostedAnnouncements++;
      } else {
        const announceAt = snapshot.startTime
          ? computeAnnounceAt(team, new Date(snapshot.startTime), now)?.toISOString()
          : undefined;
        updateTrackedGame(game.id, {
          ...snapshotUpdate(snapshot, now),
          state: "pending",
          lastPostAttemptAt: undefined,
          announceAt,
        });
        stats.updatedGames++;
      }
      continue;
    }

    if (timeAdded) {
      const announceAt = snapshot.startTime
        ? computeAnnounceAt(team, new Date(snapshot.startTime), now)?.toISOString()
        : undefined;
      updateTrackedGame(game.id, {
        ...snapshotUpdate(snapshot, now),
        state: "pending",
        lastPostAttemptAt: undefined,
        announceAt,
      });
      stats.updatedGames++;
      continue;
    }

    if (game.state === "announced" && changedMetadata && game.announcementId) {
      await updateAnnouncementDetails(client, game.announcementId, {
        opponent: snapshot.opponent,
        sport: snapshot.sport,
        location: snapshot.location,
      });
      stats.updatedGames++;
    } else if (game.state === "pending" && changedMetadata) {
      stats.updatedGames++;
    }

    const pendingUpdate: Partial<TrackedGame> = snapshotUpdate(snapshot, now);
    if (game.state === "pending" && snapshot.startTime && !game.announceAt) {
      const announceAt = computeAnnounceAt(team, new Date(snapshot.startTime), now);
      pendingUpdate.announceAt = announceAt?.toISOString();
    }
    updateTrackedGame(game.id, pendingUpdate);
  }

  await reconcileCompletedResults(client, team, blocks, now);

  for (const [key, block] of blocks) {
    if (processedKeys.has(key)) continue;
    const existing = existingByKey.get(key);
    if (existing && (existing.state === "completed" || existing.state === "cancelled")) {
      continue;
    }

    const details = await getGameDetails(block, team.teamId, detailsCache);
    const snapshot = buildSnapshot(team, block, details, existing);

    if (statusIsCancelled(snapshot.scorecardStatus)) continue;

    if (statusIsCompleted(snapshot.scorecardStatus)) {
      if (!existing) continue;
      updateTrackedGame(existing.id, {
        ...snapshotUpdate(snapshot, now),
        state: "completed",
        completedAt: now.toISOString(),
      });
      continue;
    }

    if (snapshot.startTime) {
      const start = new Date(snapshot.startTime);
      if (Number.isNaN(start.getTime()) || start.getTime() <= now.getTime()) {
        continue;
      }
    } else if (!snapshot.date || snapshot.date < today) {
      continue;
    }

    const id = trackedGameId(team.id, key);
    const announceAt = snapshot.startTime
      ? computeAnnounceAt(team, new Date(snapshot.startTime), now)?.toISOString()
      : undefined;

    const game: TrackedGame = {
      id,
      trackedTeamId: team.id,
      guildId: team.guildId,
      externalGameKey: key,
      gameId: block.gameId,
      gameTypeCode: block.gameTypeCode,
      scorecardGameType: block.scorecardGameType,
      ...snapshotUpdate(snapshot, now),
      // Required fields overwritten after spread for type safety.
      homeTeamName: snapshot.homeTeamName,
      awayTeamName: snapshot.awayTeamName,
      opponent: snapshot.opponent,
      state: "pending",
      announceAt,
      announcementId: undefined,
      firstSeenAt: existing?.firstSeenAt ?? now.toISOString(),
      lastSeenAt: now.toISOString(),
      postedAt: undefined,
      lastPostAttemptAt: undefined,
    };
    saveTrackedGame(game);
    stats.newGames++;
  }

  updateTrackedTeam(team.id, {
    lastSyncAt: now.toISOString(),
    lastSyncError: undefined,
    ...(blocks.size > 0 ? { lastGameSeenAt: now.toISOString() } : {}),
  });
}

function collectNetworkDateRange(
  teams: TrackedTeam[],
  now: Date,
): { startDate: string; endDate: string } {
  let startDate = "9999-12-31";
  let endDate = "0000-01-01";

  for (const team of teams) {
    const today = getDateStringInTimeZone(now, team.timezone);
    const start = addDaysToDateString(today, -SCHEDULE_LOOKBACK_DAYS);
    const end = addDaysToDateString(today, SCHEDULE_LOOKAHEAD_DAYS);
    if (start < startDate) startDate = start;
    if (end > endDate) endDate = end;

    const recentWindowStart = addDaysToDateString(today, -30);
    const games = listTrackedGames({ trackedTeamId: team.id });
    for (const game of games) {
      if (!game.date) continue;
      if (game.state === "pending" || game.state === "announced") {
        const gameEnd = addDaysToDateString(game.date, 7);
        if (gameEnd > endDate) endDate = gameEnd;
        if (game.date < startDate && game.date >= recentWindowStart) {
          startDate = game.date;
        }
      } else if (
        game.state === "completed" &&
        !game.resultAnnouncedAt &&
        game.date >= recentWindowStart &&
        game.date < startDate
      ) {
        // Keep recently completed games in range until their final result is available.
        startDate = game.date;
      }
    }
  }

  return { startDate, endDate };
}

async function performSync(client: Client, now: Date): Promise<ImleaguesSyncStats> {
  const stats: ImleaguesSyncStats = {
    startedAt: now.toISOString(),
    finishedAt: now.toISOString(),
    networksFetched: 0,
    teamsProcessed: 0,
    newGames: 0,
    updatedGames: 0,
    repostedAnnouncements: 0,
    cancelledGames: 0,
    announcementsPosted: 0,
    errors: [],
  };

  const teams = listTrackedTeams().filter((team) => team.enabled);
  if (teams.length === 0) {
    stats.finishedAt = new Date().toISOString();
    return stats;
  }

  const byNetwork = new Map<string, TrackedTeam[]>();
  for (const team of teams) {
    const list = byNetwork.get(team.networkId) ?? [];
    list.push(team);
    byNetwork.set(team.networkId, list);
  }

  for (const [networkId, networkTeams] of byNetwork) {
    const { startDate, endDate } = collectNetworkDateRange(networkTeams, now);
    let blocks: ParsedScheduleGame[];
    try {
      blocks = await fetchNetworkSchedule(networkId, startDate, endDate);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stats.errors.push(`Network ${networkId}: ${message}`);
      for (const team of networkTeams) {
        updateTrackedTeam(team.id, { lastSyncError: message });
      }
      continue;
    }

    stats.networksFetched++;
    const detailsCache = new Map<string, ParsedScorecard | null>();

    for (const team of networkTeams) {
      const teamBlocks = new Map<string, ParsedScheduleGame>();
      for (const block of blocks) {
        const involved = block.home.teamId === team.teamId || block.away.teamId === team.teamId;
        if (!involved) continue;
        if (!teamBlocks.has(block.externalGameKey)) {
          teamBlocks.set(block.externalGameKey, block);
        }
      }

      try {
        await reconcileTeam(client, team, teamBlocks, detailsCache, now, stats);
        stats.teamsProcessed++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        stats.errors.push(`${team.teamName}: ${message}`);
        updateTrackedTeam(team.id, { lastSyncError: message });
        console.error(`Failed to sync IMLeagues team ${team.teamName}:`, err);
      }
    }
  }

  const flushResult = await flushDuePendingAnnouncements(client, { now });
  stats.announcementsPosted += flushResult.posted;
  stats.errors.push(...flushResult.errors);
  stats.finishedAt = new Date().toISOString();
  return stats;
}

export function runImleaguesSync(
  client: Client,
  options: { now?: Date } = {},
): Promise<ImleaguesSyncStats> {
  if (syncInFlight) return syncInFlight;
  const promise = performSync(client, options.now ?? new Date()).finally(() => {
    syncInFlight = null;
  });
  syncInFlight = promise;
  return promise;
}

export function runImleaguesSyncForTeam(
  client: Client,
  team: TrackedTeam,
  options: { now?: Date } = {},
): Promise<ImleaguesSyncStats> {
  const existing = teamSyncInFlight.get(team.id);
  if (existing) return existing;
  const now = options.now ?? new Date();
  const promise = (async () => {
    const stats: ImleaguesSyncStats = {
      startedAt: now.toISOString(),
      finishedAt: new Date().toISOString(),
      networksFetched: 0,
      teamsProcessed: 0,
      newGames: 0,
      updatedGames: 0,
      repostedAnnouncements: 0,
      cancelledGames: 0,
      announcementsPosted: 0,
      errors: [],
    };

    const { startDate, endDate } = collectNetworkDateRange([team], now);
    let blocks: ParsedScheduleGame[];
    try {
      blocks = await fetchNetworkSchedule(team.networkId, startDate, endDate);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stats.errors.push(message);
      updateTrackedTeam(team.id, { lastSyncError: message });
      return stats;
    }
    stats.networksFetched++;

    const teamBlocks = new Map<string, ParsedScheduleGame>();
    for (const block of blocks) {
      if (block.home.teamId !== team.teamId && block.away.teamId !== team.teamId) continue;
      if (!teamBlocks.has(block.externalGameKey)) {
        teamBlocks.set(block.externalGameKey, block);
      }
    }

    try {
      await reconcileTeam(
        client,
        team,
        teamBlocks,
        new Map<string, ParsedScorecard | null>(),
        now,
        stats,
      );
      stats.teamsProcessed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stats.errors.push(message);
      updateTrackedTeam(team.id, { lastSyncError: message });
      console.error(`Failed to sync IMLeagues team ${team.teamName}:`, err);
    }
    const flushResult = await flushDuePendingAnnouncements(client, { now });
    stats.announcementsPosted += flushResult.posted;
    stats.errors.push(...flushResult.errors);
    stats.finishedAt = new Date().toISOString();
    return stats;
  })().finally(() => {
    teamSyncInFlight.delete(team.id);
  });
  teamSyncInFlight.set(team.id, promise);
  return promise;
}

export function recomputePendingGamesForTeam(team: TrackedTeam, now: Date = new Date()): number {
  const pending = listTrackedGames({ trackedTeamId: team.id, state: "pending" });
  let changed = 0;
  for (const game of pending) {
    const announceAt =
      game.startTime && !Number.isNaN(Date.parse(game.startTime))
        ? computeAnnounceAt(team, new Date(game.startTime), now)?.toISOString()
        : undefined;
    if (game.announceAt !== announceAt) {
      updateTrackedGame(game.id, { announceAt });
      changed++;
    }
  }
  return changed;
}

function getMinPollMinutes(): number {
  const teams = listTrackedTeams().filter((team) => team.enabled);
  const guildIds = new Set(teams.map((team) => team.guildId));
  if (guildIds.size === 0) return 15;

  let min = 1440;
  for (const guildId of guildIds) {
    const config = getConfig(guildId);
    const minutes = Number(config.imleaguesPollMinutes) || 15;
    min = Math.min(min, Math.max(1, minutes));
  }
  return min;
}

function scheduleNextSync(from: Date): void {
  const base = getMinPollMinutes() * 60_000;
  const maxJitter = Math.min(60_000, Math.floor(base * 0.1));
  const jitter = Math.floor(Math.random() * (maxJitter + 1));

  let delay = base + jitter;
  if (consecutiveSyncFailures > 0) {
    delay = Math.min(base * Math.pow(2, consecutiveSyncFailures), MAX_BACKOFF_MS) + jitter;
  }
  nextSyncAt = from.getTime() + delay;
}

async function tickImleaguesScheduler(): Promise<void> {
  if (!schedulerClient || tickRunning) return;
  tickRunning = true;

  try {
    const now = new Date();
    await flushDuePendingAnnouncements(schedulerClient, { now }).catch((err) => {
      console.error("Failed to flush due IMLeagues announcements:", err);
    });

    if (nextSyncAt === 0 || Date.now() >= nextSyncAt) {
      if (!syncInFlight) {
        try {
          const stats = await runImleaguesSync(schedulerClient);
          if (stats.errors.length > 0 && stats.networksFetched === 0) {
            consecutiveSyncFailures = Math.min(consecutiveSyncFailures + 1, 8);
          } else {
            consecutiveSyncFailures = 0;
          }
        } catch (err) {
          consecutiveSyncFailures = Math.min(consecutiveSyncFailures + 1, 8);
          console.error("Unexpected IMLeagues sync failure:", err);
        }
        scheduleNextSync(new Date());
      }
    }
  } finally {
    tickRunning = false;
  }
}

export function startImleaguesScheduler(client: Client): void {
  schedulerClient = client;
  if (schedulerStarted) return;
  schedulerStarted = true;
  nextSyncAt = 0;
  void tickImleaguesScheduler();
  tickTimer = setInterval(() => {
    void tickImleaguesScheduler();
  }, TICK_INTERVAL_MS);
}

export function stopImleaguesScheduler(): void {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = undefined;
  }
  schedulerStarted = false;
  schedulerClient = undefined;
}

/** Makes the scheduler run its next sync on the next tick. */
export function nudgeImleaguesScheduler(): void {
  nextSyncAt = 0;
}

export async function removeTrackedTeamAndGames(
  client: Client,
  teamId: string,
): Promise<{ removedGames: number; cancelledAnnouncements: number }> {
  const linked = listAnnouncements().filter(
    (announcement) => announcement.trackedTeamId === teamId && announcement.status !== "cancelled",
  );
  const cancelledIds = new Set<string>();
  for (const announcement of linked) {
    await cancelAnnouncement(client, announcement.id).catch((err) => {
      console.error(
        `Failed to cancel announcement ${announcement.id} while removing IMLeagues team ${teamId}:`,
        err,
      );
    });
    cancelledIds.add(announcement.id);
  }

  const removedGames = deleteTrackedGamesForTeam(teamId);
  deleteTrackedTeam(teamId);
  return { removedGames, cancelledAnnouncements: cancelledIds.size };
}
