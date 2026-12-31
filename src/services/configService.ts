import { getConfig, saveConfig, updateConfig } from "../utils/guildConfig";
import { GuildConfig } from "../types";
import { parseDurationMs } from "../utils/time";

export type ConfigResult =
  | { ok: true; config: GuildConfig }
  | { ok: false; error: string };

function ok(guildId: string): ConfigResult {
  return { ok: true, config: getConfig(guildId) };
}

function fail(error: string): ConfigResult {
  return { ok: false, error };
}

const defaults: GuildConfig = {
  nicknameFormat: "{name}",
  bannedWords: [],
  exemptRoleIds: [],
  universityRoleEnabled: false,
  matchPreCloseReminderEnabled: true,
  matchPreMatchReminderEnabled: true,
  matchPreCloseReminderOffset: "2h",
  matchPreMatchReminderOffset: "1h",
  imleaguesPollMinutes: 15,
};

export function setVerificationCategoryId(guildId: string, channelId: string): ConfigResult {
  updateConfig(guildId, { verificationCategoryId: channelId });
  return ok(guildId);
}

export function setVerifiedRoleId(guildId: string, roleId: string): ConfigResult {
  updateConfig(guildId, { verifiedRoleId: roleId });
  return ok(guildId);
}

export function setModLogChannelId(guildId: string, channelId: string): ConfigResult {
  updateConfig(guildId, { modLogChannelId: channelId });
  return ok(guildId);
}

export function setNicknameFormat(guildId: string, value: string): ConfigResult {
  const format = value.trim();
  if (!format) return fail("Nickname format cannot be empty.");
  if (!format.includes("{name}")) return fail("Nickname format must include `{name}`.");
  updateConfig(guildId, { nicknameFormat: format });
  return ok(guildId);
}

export function setUniversityRolePattern(guildId: string, value: string): ConfigResult {
  const pattern = value.trim();
  if (!pattern) return fail("University role pattern cannot be empty.");
  try {
    new RegExp(pattern);
  } catch {
    return fail("Invalid regex pattern.");
  }
  updateConfig(guildId, { universityRolePattern: pattern });
  return ok(guildId);
}

export function setUniversityRoleEnabled(guildId: string, enabled: boolean): ConfigResult {
  updateConfig(guildId, { universityRoleEnabled: enabled });
  return ok(guildId);
}

export function setExemptRoleIds(guildId: string, roleIds: string[]): ConfigResult {
  updateConfig(guildId, { exemptRoleIds: roleIds });
  return ok(guildId);
}

export function setMatchPreCloseReminderEnabled(guildId: string, enabled: boolean): ConfigResult {
  updateConfig(guildId, { matchPreCloseReminderEnabled: enabled });
  return ok(guildId);
}

export function setMatchPreMatchReminderEnabled(guildId: string, enabled: boolean): ConfigResult {
  updateConfig(guildId, { matchPreMatchReminderEnabled: enabled });
  return ok(guildId);
}

export function setMatchPreCloseReminderOffset(guildId: string, value: string): ConfigResult {
  const offset = value.trim();
  if (!parseDurationMs(offset)) {
    return fail("Invalid reminder offset. Use a duration like `30m`, `2h`, or `1d`.");
  }
  updateConfig(guildId, { matchPreCloseReminderOffset: offset });
  return ok(guildId);
}

export function setMatchPreMatchReminderOffset(guildId: string, value: string): ConfigResult {
  const offset = value.trim();
  if (!parseDurationMs(offset)) {
    return fail("Invalid reminder offset. Use a duration like `30m`, `2h`, or `1d`.");
  }
  updateConfig(guildId, { matchPreMatchReminderOffset: offset });
  return ok(guildId);
}

export function setMatchReminderRoleId(guildId: string, roleId?: string): ConfigResult {
  updateConfig(guildId, { matchReminderRoleId: roleId || undefined });
  return ok(guildId);
}

export function setImleaguesPollMinutes(guildId: string, minutes: number): ConfigResult {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    return fail("Poll interval must be a whole number of minutes between 1 and 1440.");
  }
  updateConfig(guildId, { imleaguesPollMinutes: minutes });
  return ok(guildId);
}

export function addBannedWord(guildId: string, word: string): ConfigResult {
  const normalized = word.trim().toLowerCase();
  if (!normalized) return fail("Banned word cannot be empty.");
  if (normalized.length > 100) return fail("Banned word must be 100 characters or fewer.");
  const current = getConfig(guildId);
  if (current.bannedWords.includes(normalized)) return fail("That word is already banned.");
  updateConfig(guildId, { bannedWords: [...current.bannedWords, normalized] });
  return ok(guildId);
}

export function removeBannedWord(guildId: string, word: string): ConfigResult {
  const normalized = word.trim().toLowerCase();
  const current = getConfig(guildId);
  if (!current.bannedWords.includes(normalized)) return fail("That word is not banned.");
  updateConfig(guildId, {
    bannedWords: current.bannedWords.filter((w) => w !== normalized),
  });
  return ok(guildId);
}

export function resetConfig(guildId: string): ConfigResult {
  saveConfig(guildId, {
    nicknameFormat: defaults.nicknameFormat,
    bannedWords: [],
    exemptRoleIds: [],
    universityRoleEnabled: defaults.universityRoleEnabled,
    matchPreCloseReminderEnabled: defaults.matchPreCloseReminderEnabled,
    matchPreMatchReminderEnabled: defaults.matchPreMatchReminderEnabled,
    matchPreCloseReminderOffset: defaults.matchPreCloseReminderOffset,
    matchPreMatchReminderOffset: defaults.matchPreMatchReminderOffset,
    imleaguesPollMinutes: defaults.imleaguesPollMinutes,
  });
  return ok(guildId);
}
