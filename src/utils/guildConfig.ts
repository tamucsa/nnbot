import fs from "fs-extra";
import path from "path";
import { GuildConfig } from "../types";

const DATA_DIR = path.join(__dirname, "../../data");
fs.ensureDirSync(DATA_DIR);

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

function filePath(guildId: string) {
  return path.join(DATA_DIR, `${guildId}.json`);
}

export function getConfig(guildId: string): GuildConfig {
  const fp = filePath(guildId);
  if (!fs.existsSync(fp)) return { ...defaults };
  return { ...defaults, ...fs.readJsonSync(fp) };
}

export function saveConfig(guildId: string, config: GuildConfig) {
  fs.writeJsonSync(filePath(guildId), config, { spaces: 2 });
}

export function updateConfig(guildId: string, partial: Partial<GuildConfig>) {
  const current = getConfig(guildId);
  saveConfig(guildId, { ...current, ...partial });
}
