import { Events, GuildMember, ChannelType, PermissionFlagsBits } from "discord.js";
import { getConfig } from "../utils/guildConfig";

export default {
  name: Events.GuildMemberAdd,
  async execute(member: GuildMember) {
    const config = getConfig(member.guild.id);

    if (!config.verificationCategoryId) return;

    // Create a private channel only the new member can see
    const channel = await member.guild.channels.create({
      name: `verify`,
      type: ChannelType.GuildText,
      parent: config.verificationCategoryId,
      permissionOverwrites: [
        {
          // Deny everyone by default
          id: member.guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          // Allow only this member
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
        {
          // Make sure the bot can see it too
          id: member.guild.members.me!.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
      ],
    });

    await channel.send(
      `👋 Welcome <@${member.id}>! Please type your **first and last name** below to gain access to the server.`,
    );
  },
};
