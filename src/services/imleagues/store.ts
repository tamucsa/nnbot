import fs from "fs-extra";
import path from "path";
import { TrackedGame, TrackedGameState, TrackedTeam } from "../../types";

const DATA_DIR = path.join(__dirname, "../../../data");
const TEAMS_PATH = path.join(DATA_DIR, "imleaguesTeams.json");
const GAMES_PATH = path.join(DATA_DIR, "imleaguesGames.json");

function readArray<T>(filePath: string): T[] {
  fs.ensureDirSync(DATA_DIR);
  if (!fs.existsSync(filePath)) return [];
  try {
    const data = fs.readJsonSync(filePath);
    return Array.isArray(data) ? (data as T[]) : [];
  } catch (err) {
    console.error(`Failed to read ${path.basename(filePath)}:`, err);
    return [];
  }
}

function writeArray<T>(filePath: string, values: T[]): void {
  fs.ensureDirSync(DATA_DIR);
  fs.writeJsonSync(filePath, values, { spaces: 2 });
}

export function trackedGameId(trackedTeamId: string, externalGameKey: string): string {
  return `${trackedTeamId}:${externalGameKey}`;
}

export function listTrackedTeams(guildId?: string): TrackedTeam[] {
  const teams = readArray<TrackedTeam>(TEAMS_PATH);
  return guildId ? teams.filter((team) => team.guildId === guildId) : teams;
}

export function getTrackedTeam(id: string): TrackedTeam | undefined {
  return listTrackedTeams().find((team) => team.id === id);
}

export function createTrackedTeam(team: TrackedTeam): TrackedTeam {
  const teams = listTrackedTeams();
  teams.push(team);
  writeArray(TEAMS_PATH, teams);
  return team;
}

export function updateTrackedTeam(
  id: string,
  partial: Partial<TrackedTeam>,
): TrackedTeam | undefined {
  const teams = listTrackedTeams();
  const index = teams.findIndex((team) => team.id === id);
  if (index === -1) return undefined;
  const updated = { ...teams[index], ...partial };
  teams[index] = updated;
  writeArray(TEAMS_PATH, teams);
  return updated;
}

export function deleteTrackedTeam(id: string): boolean {
  const teams = listTrackedTeams();
  const next = teams.filter((team) => team.id !== id);
  if (next.length === teams.length) return false;
  writeArray(TEAMS_PATH, next);
  return true;
}

export function listTrackedGames(filter?: {
  trackedTeamId?: string;
  guildId?: string;
  state?: TrackedGameState;
}): TrackedGame[] {
  let games = readArray<TrackedGame>(GAMES_PATH);
  if (filter?.trackedTeamId) {
    games = games.filter((game) => game.trackedTeamId === filter.trackedTeamId);
  }
  if (filter?.guildId) {
    games = games.filter((game) => game.guildId === filter.guildId);
  }
  if (filter?.state) {
    games = games.filter((game) => game.state === filter.state);
  }
  return games;
}

export function getTrackedGame(id: string): TrackedGame | undefined {
  return listTrackedGames().find((game) => game.id === id);
}

export function findTrackedGame(
  trackedTeamId: string,
  externalGameKey: string,
): TrackedGame | undefined {
  const id = trackedGameId(trackedTeamId, externalGameKey);
  return getTrackedGame(id);
}

export function saveTrackedGame(game: TrackedGame): TrackedGame {
  const games = listTrackedGames();
  const index = games.findIndex((existing) => existing.id === game.id);
  if (index === -1) {
    games.push(game);
  } else {
    games[index] = game;
  }
  writeArray(GAMES_PATH, games);
  return game;
}

export function updateTrackedGame(
  id: string,
  partial: Partial<TrackedGame>,
): TrackedGame | undefined {
  const games = listTrackedGames();
  const index = games.findIndex((game) => game.id === id);
  if (index === -1) return undefined;
  const updated = { ...games[index], ...partial };
  games[index] = updated;
  writeArray(GAMES_PATH, games);
  return updated;
}

export function deleteTrackedGame(id: string): boolean {
  const games = listTrackedGames();
  const next = games.filter((game) => game.id !== id);
  if (next.length === games.length) return false;
  writeArray(GAMES_PATH, next);
  return true;
}

export function deleteTrackedGamesForTeam(trackedTeamId: string): number {
  const games = listTrackedGames();
  const next = games.filter((game) => game.trackedTeamId !== trackedTeamId);
  const removed = games.length - next.length;
  if (removed > 0) writeArray(GAMES_PATH, next);
  return removed;
}
