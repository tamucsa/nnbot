import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  CommandInteractionOptionResolver,
  PermissionFlagsBits,
} from "discord.js";
import { getConfig, updateConfig } from "../../utils/guildConfig";

export default {
  data: new SlashCommandBuilder()
    .setName("bannedwords")
    .setDescription("Manage banned words for nicknames")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("Add a banned word")
        .addStringOption((o) =>
          o.setName("word").setDescription("Word to ban").setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Remove a banned word")
        .addStringOption((o) =>
          o.setName("word").setDescription("Word to remove").setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName("list").setDescription("List all banned words")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const options = interaction.options as CommandInteractionOptionResolver;
    const guildId = interaction.guildId!;
    const sub = options.getSubcommand();
    const config = getConfig(guildId);

    if (sub === "add") {
      const word = options.getString("word", true).toLowerCase();
      if (config.bannedWords.includes(word))
        return interaction.reply({ content: "That word is already banned.", ephemeral: true });

      updateConfig(guildId, { bannedWords: [...config.bannedWords, word] });
      return interaction.reply({ content: `✅ Added \`${word}\` to banned words.`, ephemeral: true });
    }

    if (sub === "remove") {
      const word = options.getString("word", true).toLowerCase();
      updateConfig(guildId, { bannedWords: config.bannedWords.filter((w) => w !== word) });
      return interaction.reply({ content: `✅ Removed \`${word}\` from banned words.`, ephemeral: true });
    }

    if (sub === "list") {
      const list = config.bannedWords.length
        ? config.bannedWords.map((w) => `\`${w}\``).join(", ")
        : "No banned words set.";
      return interaction.reply({ content: `🚫 Banned words: ${list}`, ephemeral: true });
    }
  },
};