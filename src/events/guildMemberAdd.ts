import { Events, GuildMember, TextChannel } from "discord.js";
import { getConfig } from "../utils/guildConfig";

export default {
  name: Events.GuildMemberAdd,
  async execute(member: GuildMember) {
    const config = getConfig(member.guild.id);

    if (!config.verificationChannelId) return;

    const channel = member.guild.channels.cache.get(
      config.verificationChannelId
    ) as TextChannel;

    if (!channel) return;

    await channel.send(
      `👋 Welcome <@${member.id}>! Please type your **first and last name** below to gain access to the server.`
    );
  },
};