import { Events, GuildMember, PartialGuildMember } from "discord.js";
// import { isExempt, correctNicknames } from "../utils/nickname";

export default {
  name: Events.GuildMemberUpdate,
  async execute(_oldMember: GuildMember | PartialGuildMember, _newMember: GuildMember) {
    //   // Skip if nickname didn't actually change
    //   if (oldMember.nickname === newMember.nickname) return;

    //   const config = getConfig(newMember.guild.id);
    //   const memberKey = `${newMember.guild.id}-${newMember.id}`;

    //   // Skip if no verified role configured
    //   if (!config.verifiedRoleId) return;

    //   // Skip if user doesn't have verified role
    //   if (!newMember.roles.cache.has(config.verifiedRoleId)) return;

    //   // Skip if user is exempt
    //   if (isExempt(newMember)) return;

    //   // Get the correct nickname (either stored or current)
    //   const correctNickname = correctNicknames.get(memberKey) || oldMember.nickname;

    //   // If the new nickname is already correct, don't do anything
    //   if (newMember.nickname === correctNickname) return;

    //   try {
    //     // Store the correct nickname for future reference
    //     correctNicknames.set(memberKey, correctNickname);

    //     // Revert to the correct nickname
    //     await newMember.setNickname(correctNickname, "Nickname change blocked");

    //     await newMember.send(
    //       "❌ You are not allowed to change your nickname on this server. It has been reverted."
    //     ).catch(() => {});
    //   } catch (err) {
    //     console.error("Failed to revert nickname:", err);
    //   }
    return;
  },
};
