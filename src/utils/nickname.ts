import { GuildMember } from "discord.js";
import { getConfig } from "./guildConfig";
import { GuildConfig } from "../types";

export function formatNickname(name: string, format: string): string {
  return format.replace("{name}", name.trim());
}

export function containsBannedWord(name: string, bannedWords: string[]): string | null {
  const lower = name.toLowerCase();
  for (const word of bannedWords) {
    if (lower.includes(word.toLowerCase())) return word;
  }
  return null;
}

export function isValidName(name: string): boolean {
  return /^[a-zA-Z\s'\-]{2,32}$/.test(name.trim());
}

export function isExempt(member: GuildMember): boolean {
  const config = getConfig(member.guild.id);
  return member.roles.cache.some((r) => config.exemptRoleIds.includes(r.id));
}

export function getUniversityTag(member: GuildMember, name?: string): string | null {
  const config = getConfig(member.guild.id);
  if (!config.universityRoleEnabled || !config.universityRolePattern) return null;

  try {
    const regex = new RegExp(config.universityRolePattern);

    // First check existing roles (PRIORITY)
    for (const role of member.roles.cache.values()) {
      const roleMatch = role.name.match(regex);
      if (roleMatch && roleMatch[1]) return roleMatch[1];
    }

    // Then check the name input as fallback
    if (name) {
      const nameMatch = name.match(regex);
      if (nameMatch && nameMatch[1]) return nameMatch[1];
    }
  } catch {
    console.error("Invalid university role pattern regex");
  }

  return null;
}