import { parseClockTime } from "../../utils/time";

export interface ImleaguesTeamRef {
  teamId?: string;
  name: string;
}

export type ParsedGameWinner = "home" | "away" | "tie";

export interface ParsedScheduleGame {
  externalGameKey: string;
  gameId: string;
  gameTypeCode: string;
  scorecardGameType: string;
  home: ImleaguesTeamRef;
  away: ImleaguesTeamRef;
  date?: string;
  sport?: string;
  sportId?: string;
  league?: string;
  leagueId?: string;
  division?: string;
  divisionId?: string;
  facility?: string;
  surface?: string;
  statusText?: string;
  homeScore?: number;
  awayScore?: number;
  winner?: ParsedGameWinner;
}

export interface ParsedScorecard {
  date?: string;
  time?: string;
  facility?: string;
  surface?: string;
  status?: string;
  /** True when the HTML contained recognized scorecard fields. */
  recognized?: boolean;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeHtml(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, decimal: string) => {
      const code = Number.parseInt(decimal, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

export function stripHtml(input: string): string {
  return decodeHtml(input.replace(/<[^>]*>/g, " "))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getAttr(tag: string, name: string): string | undefined {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i"
  );
  const match = pattern.exec(tag);
  if (!match) return undefined;
  return decodeHtml(match[1] ?? match[2] ?? match[3] ?? "").trim();
}

function getClassTokens(attrsOrTag: string): string[] {
  const classValue = /\bclass\s*=/i.test(attrsOrTag)
    ? getAttr(attrsOrTag, "class") ?? ""
    : "";
  return classValue.split(/\s+/).filter(Boolean);
}

function hasClassToken(tag: string, token: string): boolean {
  return getClassTokens(tag).includes(token);
}

function cleanOptional(value?: string): string | undefined {
  const cleaned = value ? value.trim() : "";
  return cleaned || undefined;
}

export function parseUsDateToIso(input?: string): string | undefined {
  const trimmed = input?.trim();
  if (!trimmed) return undefined;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    ) {
      return trimmed;
    }
    return undefined;
  }

  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!us) return undefined;
  const month = Number(us[1]);
  const day = Number(us[2]);
  const year = Number(us[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(
    day
  ).padStart(2, "0")}`;
}

function findClassElement(
  html: string,
  token: string
): { raw: string; text: string } | undefined {
  const openTagPattern = /<([a-z0-9]+)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = openTagPattern.exec(html)) !== null) {
    const fullTag = match[0];
    if (!hasClassToken(fullTag, token)) continue;
    const tagName = match[1];
    const contentStart = match.index + fullTag.length;
    const rest = html.slice(contentStart);
    const closeMatch = new RegExp(`</${tagName}\\s*>`, "i").exec(rest);
    const rawContent = rest.slice(
      0,
      closeMatch ? closeMatch.index : Math.min(rest.length, 2000)
    );
    const text = stripHtml(rawContent);
    if (text) return { raw: rawContent, text };
  }
  return undefined;
}

function findTextByClassToken(html: string, token: string): string | undefined {
  return findClassElement(html, token)?.text;
}

function parseScoreValue(text?: string): number | undefined {
  if (!text) return undefined;
  const match = /-?\d+(?:\.\d+)?/.exec(text);
  if (!match) return undefined;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : undefined;
}

function extractGameResult(
  block: string,
  statusCompleted: boolean
): {
  homeScore?: number;
  awayScore?: number;
  winner?: ParsedGameWinner;
} {
  const bodyTag = /<div\b[^>]*\bclass\s*=\s*["'][^"']*\biml-game-body\b[^"']*["'][^>]*>/i.exec(
    block
  )?.[0];
  const bodyClasses = bodyTag ? getClassTokens(bodyTag) : [];
  const homeScoreElement = findClassElement(block, "match-team1Score");
  const awayScoreElement = findClassElement(block, "match-team2Score");
  const homeScore = parseScoreValue(homeScoreElement?.text);
  const awayScore = parseScoreValue(awayScoreElement?.text);

  const homeMarkedWin =
    bodyClasses.includes("left-winner") ||
    Boolean(homeScoreElement?.raw.includes("match-win"));
  const awayMarkedWin =
    bodyClasses.includes("right-winner") ||
    Boolean(awayScoreElement?.raw.includes("match-win"));

  let winner: ParsedGameWinner | undefined;
  if (bodyClasses.includes("both-winner") || (homeMarkedWin && awayMarkedWin)) {
    winner = "tie";
  } else if (homeMarkedWin) {
    winner = "home";
  } else if (awayMarkedWin) {
    winner = "away";
  } else if (
    statusCompleted &&
    homeScore !== undefined &&
    awayScore !== undefined
  ) {
    winner =
      homeScore > awayScore ? "home" : homeScore < awayScore ? "away" : "tie";
  }

  return { homeScore, awayScore, winner };
}

function extractTeamAnchors(html: string): {
  home?: ImleaguesTeamRef;
  away?: ImleaguesTeamRef;
} {
  let home: ImleaguesTeamRef | undefined;
  let away: ImleaguesTeamRef | undefined;
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html)) !== null) {
    const attrs = match[1];
    const classes = getClassTokens(attrs);
    const isHome = classes.includes("teamHome");
    const isAway = classes.includes("teamAway");
    if (!isHome && !isAway) continue;
    if ((isHome && home) || (isAway && away)) continue;

    const href = getAttr(attrs, "href") ?? "";
    const idMatch = /\/spa\/team\/([^/]+)\/home/i.exec(href);
    const title = cleanOptional(getAttr(attrs, "title"));
    const innerText = cleanOptional(stripHtml(match[2]));
    const teamRef: ImleaguesTeamRef = {
      teamId: idMatch ? decodeURIComponent(idMatch[1]) : undefined,
      name: title ?? innerText ?? "TBD",
    };
    if (isHome) home = teamRef;
    if (isAway) away = teamRef;
  }
  return { home, away };
}

function extractBreadcrumb(html: string): {
  sport?: string;
  sportId?: string;
  league?: string;
  leagueId?: string;
  division?: string;
  divisionId?: string;
} {
  const result: {
    sport?: string;
    sportId?: string;
    league?: string;
    leagueId?: string;
    division?: string;
    divisionId?: string;
  } = {};

  const olPattern = /<ol\b[^>]*>/gi;
  let olMatch: RegExpExecArray | null;
  let breadcrumbHtml: string | undefined;
  while ((olMatch = olPattern.exec(html)) !== null) {
    if (!hasClassToken(olMatch[0], "breadcrumb")) continue;
    const start = olMatch.index + olMatch[0].length;
    const end = html.indexOf("</ol>", start);
    breadcrumbHtml = html.slice(start, end === -1 ? undefined : end);
    break;
  }
  if (!breadcrumbHtml) return result;

  const liPattern = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let liMatch: RegExpExecArray | null;
  let position = 0;
  while ((liMatch = liPattern.exec(breadcrumbHtml)) !== null) {
    const liHtml = liMatch[1];
    const text = cleanOptional(stripHtml(liHtml));
    const anchorMatch = /<a\b([^>]*)>/i.exec(liHtml);
    const href = anchorMatch ? getAttr(anchorMatch[1], "href") ?? "" : "";
    const linkMatch = /\/spa\/(sport|league|division)\/([^/]+)\/home/i.exec(href);
    const kind = linkMatch?.[1]?.toLowerCase();
    const id = linkMatch ? decodeURIComponent(linkMatch[2]) : undefined;

    const field =
      kind === "sport"
        ? "sport"
        : kind === "league"
          ? "league"
          : kind === "division"
            ? "division"
            : position === 0
              ? "sport"
              : position === 1
                ? "league"
                : position === 2
                  ? "division"
                  : undefined;
    if (field) {
      if (text && !result[field]) result[field] = text;
      if (id && !result[`${field}Id` as "sportId" | "leagueId" | "divisionId"]) {
        result[`${field}Id` as "sportId" | "leagueId" | "divisionId"] = id;
      }
    }
    position++;
  }

  return result;
}

export function scorecardGameTypeFor(gameTypeCode: string): string {
  const code = gameTypeCode.toUpperCase();
  if (code === "R") return "RegularGame";
  if (code === "P") return "PlayoffGame";
  return `${code}Game`;
}

export function parseScheduleHtml(html: string): ParsedScheduleGame[] {
  const games: ParsedScheduleGame[] = [];
  if (!html) return games;

  const divPattern = /<div\b[^>]*>/gi;
  const gameStarts: { index: number; openTag: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = divPattern.exec(html)) !== null) {
    const classes = getClassTokens(match[0]);
    if (classes.includes("match") && classes.includes("game")) {
      gameStarts.push({ index: match.index, openTag: match[0] });
    }
  }

  for (let i = 0; i < gameStarts.length; i++) {
    const start = gameStarts[i];
    const end = i + 1 < gameStarts.length ? gameStarts[i + 1].index : html.length;
    const block = html.slice(start.index, end);
    const openTag = start.openTag;

    let gameId = cleanOptional(getAttr(openTag, "gameid"));
    let gameTypeCode = cleanOptional(getAttr(openTag, "gametype"))?.toUpperCase();
    const dataId = cleanOptional(getAttr(openTag, "data-id"));
    if (dataId) {
      const dataMatch = /^([A-Za-z]+)(\d+)$/.exec(dataId);
      if (dataMatch) {
        gameTypeCode = gameTypeCode ?? dataMatch[1].toUpperCase();
        gameId = gameId ?? dataMatch[2];
      }
    }
    if (!gameId || !gameTypeCode) continue;

    const teams = extractTeamAnchors(block);
    const home: ImleaguesTeamRef = teams.home ?? { name: "TBD" };
    const away: ImleaguesTeamRef = teams.away ?? { name: "TBD" };
    if (!teams.home && !teams.away) continue;

    const date = parseUsDateToIso(findTextByClassToken(block, "tdGameDay"));
    const breadcrumb = extractBreadcrumb(block);
    const facility = cleanOptional(findTextByClassToken(block, "match-facility"));
    const surface = cleanOptional(findTextByClassToken(block, "match-surface"));
    const statusText = cleanOptional(findTextByClassToken(block, "status"));
    const statusCompleted = Boolean(
      statusText && /(complete|final)/i.test(statusText)
    );
    const result = extractGameResult(block, statusCompleted);

    games.push({
      externalGameKey: `${gameTypeCode}:${gameId}`,
      gameId,
      gameTypeCode,
      scorecardGameType: scorecardGameTypeFor(gameTypeCode),
      home,
      away,
      date,
      ...breadcrumb,
      facility,
      surface,
      statusText,
      ...result,
    });
  }

  return games;
}

function extractSpanLabel(html: string, id: string): string | undefined {
  const pattern = new RegExp(
    `<([a-z0-9]+)\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>([\\s\\S]*?)<\\/\\1>`,
    "i"
  );
  const match = pattern.exec(html);
  if (!match) return undefined;
  const text = stripHtml(match[2]);
  const colonIndex = text.indexOf(":");
  const value = colonIndex >= 0 ? text.slice(colonIndex + 1) : text;
  return cleanOptional(value);
}

function extractInputValue(html: string, id: string): string | undefined {
  const pattern = new RegExp(`<input\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>`, "i");
  const match = pattern.exec(html);
  if (!match) return undefined;
  return cleanOptional(getAttr(match[0], "value"));
}

export function parseScorecardHtml(html: string): ParsedScorecard {
  if (!html) return { recognized: false };

  const recognized =
    /\bid\s*=\s*["'](?:lblVDate|lblVTime|lblVFacility|lblVSurface|hdnGameStatus)["']/i.test(
      html
    );
  const date = parseUsDateToIso(extractSpanLabel(html, "lblVDate"));
  const timeRaw = extractSpanLabel(html, "lblVTime");
  const time = timeRaw ? parseClockTime(timeRaw) ?? undefined : undefined;
  const facility = cleanOptional(extractSpanLabel(html, "lblVFacility"));
  const surface = cleanOptional(extractSpanLabel(html, "lblVSurface"));
  const status = cleanOptional(extractInputValue(html, "hdnGameStatus"));

  return { date, time, facility, surface, status, recognized };
}

/**
 * Falls back to a schedule division label only when it contains exactly one
 * unambiguous time with an AM/PM marker (e.g. "CP02 - Wed 7:40pm").
 */
export function parseUnambiguousScheduleTime(label?: string): string | undefined {
  if (!label) return undefined;
  const times = [...label.matchAll(/\b(\d{1,2}:\d{2})(?:\s*(am|pm))?\b/gi)];
  if (times.length !== 1) return undefined;
  const clock = times[0][1];
  const suffix = times[0][2];
  if (!suffix) return undefined;
  return parseClockTime(`${clock} ${suffix}`) ?? undefined;
}
