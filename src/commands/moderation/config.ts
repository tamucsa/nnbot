import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
} from "discord.js";
import { renderConfigSummary } from "../../ui/configPanel/render";

export default {
  data: new SlashCommandBuilder()
    .setName("config")
    .setDescription("Show the current server configuration")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guildId) {
      return interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content: "❌ You need the **Administrator** permission to view the config.",
        flags: MessageFlags.Ephemeral,
      });
    }

    return interaction.reply(renderConfigSummary(interaction.guildId));
  },
};
