import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
} from "discord.js";
import { renderConfigPanel } from "../../ui/configPanel/render";

export default {
  data: new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Open the interactive server configuration panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guildId || !interaction.guild) {
      return interaction.reply({
        content: "This command can only be used in a server.",
        ephemeral: true,
      });
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content: "❌ You need the **Administrator** permission to use this panel.",
        ephemeral: true,
      });
    }

    const payload = renderConfigPanel(
      interaction.guildId,
      { kind: "main" },
      undefined,
      interaction.guild
    );

    return interaction.reply({
      embeds: payload.embeds,
      components: payload.components,
      ephemeral: true,
    });
  },
};
