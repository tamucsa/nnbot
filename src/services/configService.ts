import { getConfig, saveConfig, updateConfig } from "../utils/guildConfig";
import { GuildConfig } from "../types";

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
  });
  return ok(guildId);
}
