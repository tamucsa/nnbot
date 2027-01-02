import {
  ParsedScheduleGame,
  ParsedScorecard,
  parseScheduleHtml,
  parseScorecardHtml,
} from "./parsers";

const BASE_URL = "https://www.imleagues.com";
const SCHEDULE_ENDPOINT =
  `${BASE_URL}/AjaxPageRequestHandler.aspx?class=imLeagues.Web.Members.Pages.BO.School.ManageGamesBO` +
  `&method=AjaxSearchGamesForSPAManageGames`;
const SCORECARD_ENDPOINT =
  `${BASE_URL}/AjaxPageRequestHandler.aspx?class=imLeagues.Web.Members.Pages.BO.UserControls.ScoreCardBO` +
  `&method=RetrieveScoreCardHTML`;

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

interface AjaxResponse {
  IsDone?: boolean;
  isDone?: boolean;
  Message?: string;
  message?: string;
  Data?: string | null;
  data?: string | null;
}

export function extractNetworkId(input: string): string | undefined {
  const value = input.trim();
  if (!value) return undefined;
  const urlMatch = /\/spa\/(?:intramural|network|school)\/([^/?#\s]+)/i.exec(value);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  if (/^[A-Za-z0-9_-]{6,}$/.test(value)) return value;
  return undefined;
}

export function extractTeamId(input: string): string | undefined {
  const value = input.trim();
  if (!value) return undefined;
  const urlMatch = /\/spa\/team\/([^/?#\s]+)/i.exec(value);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  if (/^[A-Za-z0-9_-]{6,}$/.test(value)) return value;
  return undefined;
}

export function isoDateToUsShort(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 45_000,
): Promise<AjaxResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`IMLeagues request failed with HTTP ${response.status}`);
    }
    const text = (await response.text()).replace(/^\uFEFF/, "");
    try {
      return JSON.parse(text) as AjaxResponse;
    } catch {
      throw new Error("IMLeagues returned an unexpected non-JSON response.");
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("IMLeagues request timed out.", { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchNetworkSchedule(
  networkId: string,
  startDate: string,
  endDate: string,
): Promise<ParsedScheduleGame[]> {
  const startUs = isoDateToUsShort(startDate);
  const endUs = isoDateToUsShort(endDate);
  const body = {
    MemberId: "guest",
    SchoolId: networkId,
    CategoryId: "0",
    SportId: "",
    LeagueId: "",
    DivisionId: "",
    FacilityId: "",
    SurfaceId: "",
    OfficialId: "",
    CompleteGames: 0,
    PublishedGames: 0,
    StartDate: startUs,
    EndDate: endUs,
    ViewMode: "0",
    SelectedDate: startUs,
    ClubOrNot: "1",
    RequestType: 1,
    NewViewMode: 4,
  };

  const json = await fetchJsonWithTimeout(SCHEDULE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Accept: "application/json, text/plain, */*",
      Origin: BASE_URL,
      Referer: `${BASE_URL}/spa/intramural/${networkId}/managegames`,
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(body),
  });

  const isDone = json.IsDone ?? json.isDone;
  if (isDone === false) {
    throw new Error(json.Message ?? json.message ?? "IMLeagues schedule request was rejected.");
  }

  const html = json.Data ?? json.data ?? "";
  return parseScheduleHtml(html);
}

export async function fetchScorecard(
  gameId: string,
  scorecardGameType: string,
  teamId: string,
): Promise<ParsedScorecard> {
  const url =
    `${SCORECARD_ENDPOINT}&Action=view&GameId=${encodeURIComponent(gameId)}` +
    `&GameType=${encodeURIComponent(scorecardGameType)}`;
  const json = await fetchJsonWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Accept: "application/json, text/plain, */*",
      Origin: BASE_URL,
      Referer: `${BASE_URL}/spa/team/${teamId}/home`,
      "User-Agent": USER_AGENT,
    },
    body: "{}",
  });

  const isDone = json.IsDone ?? json.isDone;
  if (isDone === false) {
    throw new Error(json.Message ?? json.message ?? "IMLeagues scorecard request was rejected.");
  }

  const html = json.Data ?? json.data ?? "";
  return parseScorecardHtml(html);
}
