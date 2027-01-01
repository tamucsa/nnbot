import { Events, Message, TextChannel, ChannelType } from "discord.js";
import { getConfig } from "../utils/guildConfig";
import {
  formatNickname,
  containsBannedWord,
  isValidName,
  getUniversityTag,
} from "../utils/nickname";

export default {
  name: Events.MessageCreate,
  async execute(message: Message) {
    if (message.author.bot) return;
    if (!message.guildId) return;
    if (message.channel.type !== ChannelType.GuildText) return;

    const config = getConfig(message.guildId);
    if (!config.verificationCategoryId) return;

    // Check if this message is in a channel under the verify category
    const channel = message.channel as TextChannel;
    if (channel.parentId !== config.verificationCategoryId) return;

    const member = message.member;
    if (!member) return;

    // Already verified
    if (config.verifiedRoleId && member.roles.cache.has(config.verifiedRoleId)) return;

    const input = message.content.trim();

    // Delete their message immediately
    // await message.delete().catch(() => {});

    if (!isValidName(input)) {
      const warn = await channel.send(
        `<@${member.id}> ❌ That doesn't look like a valid name. Please use only letters (e.g. \`John Smith\`).`,
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
      return;
    }

    const banned = containsBannedWord(input, config.bannedWords);
    if (banned) {
      const warn = await channel.send(
        `<@${member.id}> ❌ That name contains a banned word. Please use your real name.`,
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
      return;
    }

    // Check for university tag from both name input and existing roles
    const universityTag = getUniversityTag(member, input);
    const nickname = universityTag
      ? `${formatNickname(input, config.nicknameFormat)} | ${universityTag}`
      : formatNickname(input, config.nicknameFormat);

    try {
      await member.setNickname(nickname, "Set via verification");

      if (config.verifiedRoleId) {
        await member.roles.add(config.verifiedRoleId, "Completed verification");
      }

      await channel.send(
        `✅ Welcome, **${nickname}**! You now have access to the server. This channel will be deleted in 5 seconds.`,
      );

      // Log to mod channel
      if (config.modLogChannelId) {
        const logChannel = message.guild?.channels.cache.get(config.modLogChannelId) as TextChannel;
        logChannel?.send(`📋 **${nickname}** (<@${member.id}>) completed verification.`);
      }

      // Delete the verification channel after 5 seconds
      setTimeout(async () => {
        await channel.delete("Verification complete").catch(() => {});
      }, 5000);
    } catch (err) {
      console.error(err);
      const warn = await channel.send(
        `<@${member.id}> ❌ Something went wrong. Please contact a mod.`,
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
    }
  },
};
