import { Events, GuildMember, PartialGuildMember } from "discord.js";
import { getConfig } from "../utils/guildConfig";
import { isExempt } from "../utils/nickname";

export default {
  name: Events.GuildMemberUpdate,
  async execute(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember) {
    if (oldMember.nickname === newMember.nickname) return;

    const config = getConfig(newMember.guild.id);

    if (!config.verifiedRoleId) return;
    if (!newMember.roles.cache.has(config.verifiedRoleId)) return;
    if (isExempt(newMember)) return;

    try {
      await newMember.setNickname(
        oldMember.nickname ?? null,
        "Nickname change blocked"
      );

      await newMember.send(
        "❌ You are not allowed to change your nickname on this server. It has been reverted."
      ).catch(() => {});
    } catch (err) {
      console.error("Failed to revert nickname:", err);
    }
  },
};