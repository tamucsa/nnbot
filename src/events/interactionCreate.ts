import { Events, Interaction } from "discord.js";
import { ExtendedClient } from "../types";
import { handleConfigPanelInteraction } from "../ui/configPanel/handler";
import { PANEL_PREFIX } from "../ui/configPanel/views";

export default {
  name: Events.InteractionCreate,
  async execute(interaction: Interaction) {
    if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
      if (interaction.customId.startsWith(`${PANEL_PREFIX}:`)) {
        try {
          await handleConfigPanelInteraction(interaction);
        } catch (err) {
          console.error(err);
          const msg = { content: "❌ Something went wrong running that action.", ephemeral: true };
          if (interaction.replied || interaction.deferred) {
            await interaction.followUp(msg);
          } else {
            await interaction.reply(msg);
          }
        }
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const client = interaction.client as ExtendedClient;
    const command = client.commands.get(interaction.commandName);

    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(err);
      const msg = { content: "❌ Something went wrong running that command.", ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg);
      } else {
        await interaction.reply(msg);
      }
    }
  },
};
