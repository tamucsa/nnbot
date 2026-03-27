import { GuildMember } from "discord.js";
import { getConfig } from "./guildConfig";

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