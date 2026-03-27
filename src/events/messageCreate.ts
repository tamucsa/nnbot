import { Events, Message, TextChannel } from "discord.js";
import { getConfig } from "../utils/guildConfig";
import { formatNickname, containsBannedWord, isValidName } from "../utils/nickname";

export default {
  name: Events.MessageCreate,
  async execute(message: Message) {
    if (message.author.bot) return;
    if (!message.guildId) return;

    const config = getConfig(message.guildId);

    if (!config.verificationChannelId) return;
    if (message.channel.id !== config.verificationChannelId) return;

    const member = message.member;
    if (!member) return;

    if (config.verifiedRoleId && member.roles.cache.has(config.verifiedRoleId)) return;

    const input = message.content.trim();

    await message.delete().catch(() => {});

    if (!isValidName(input)) {
      const warn = await (message.channel as TextChannel).send(
        `<@${member.id}> ❌ That doesn't look like a valid name. Please use only letters (e.g. \`John Smith\`).`
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
      return;
    }

    const banned = containsBannedWord(input, config.bannedWords);
    if (banned) {
      const warn = await (message.channel as TextChannel).send(
        `<@${member.id}> ❌ That name contains a banned word. Please use your real name.`
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
      return;
    }

    const nickname = formatNickname(input, config.nicknameFormat);

    try {
      await member.setNickname(nickname, "Set via verification");

      if (config.verifiedRoleId) {
        await member.roles.add(config.verifiedRoleId, "Completed verification");
      }

      const confirm = await (message.channel as TextChannel).send(
        `✅ Welcome, **${nickname}**! You now have access to the server.`
      );
      setTimeout(() => confirm.delete().catch(() => {}), 5000);

      if (config.modLogChannelId) {
        const logChannel = message.guild?.channels.cache.get(config.modLogChannelId) as TextChannel;
        logChannel?.send(`📋 **${nickname}** (<@${member.id}>) completed verification.`);
      }
    } catch (err) {
      console.error(err);
      const warn = await (message.channel as TextChannel).send(
        `<@${member.id}> ❌ Something went wrong. Please contact a mod.`
      );
      setTimeout(() => warn.delete().catch(() => {}), 5000);
    }
  },
};