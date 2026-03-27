import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  CommandInteractionOptionResolver,
  PermissionFlagsBits,
  EmbedBuilder,
} from "discord.js";
import { getConfig, saveConfig, updateConfig } from "../../utils/guildConfig";

export default {
  data: new SlashCommandBuilder()
    .setName("config")
    .setDescription("View or change bot configuration")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub.setName("view").setDescription("View current config")
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Set a config value")
        .addStringOption((o) =>
          o
            .setName("setting")
            .setDescription("Which setting to change")
            .setRequired(true)
        .addChoices(
            { name: "Verification Category", value: "verificationCategoryId" },
            { name: "Verified Role", value: "verifiedRoleId" },
            { name: "Mod Log Channel", value: "modLogChannelId" },
            { name: "Nickname Format", value: "nicknameFormat" },
            { name: "University Role Pattern", value: "universityRolePattern" },
            { name: "University Role Toggle", value: "universityRoleEnabled" },
          )
        )
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Channel to set")
        )
        .addRoleOption((o) =>
          o.setName("role").setDescription("Role to set")
        )
        .addStringOption((o) =>
          o
            .setName("value")
            .setDescription("Text value (for nickname format, use {name} as placeholder)")
        )
        .addBooleanOption((o) =>
          o.setName("toggle").setDescription("Enable or disable university role feature")
        )
    )
    .addSubcommand((sub) =>
      sub.setName("reset").setDescription("Reset all config for this server")
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const options = interaction.options as CommandInteractionOptionResolver;
    const guildId = interaction.guildId!;
    const sub = options.getSubcommand();

    if (sub === "view") {
      const config = getConfig(guildId);
      const embed = new EmbedBuilder()
        .setTitle("⚙️ Server Config")
        .setColor(0x5865f2)
        .addFields(
          {
            name: "Verification Category",
            value: config.verificationCategoryId ? `<#${config.verificationCategoryId}>` : "❌ Not set",
            inline: true,
          },
          {
            name: "Verified Role",
            value: config.verifiedRoleId ? `<@&${config.verifiedRoleId}>` : "❌ Not set",
            inline: true,
          },
          {
            name: "Mod Log Channel",
            value: config.modLogChannelId ? `<#${config.modLogChannelId}>` : "❌ Not set",
            inline: true,
          },
          {
            name: "Nickname Format",
            value: `\`${config.nicknameFormat}\``,
            inline: true,
          },
          {
            name: "Exempt Roles",
            value: config.exemptRoleIds.length
              ? config.exemptRoleIds.map((r) => `<@&${r}>`).join(", ")
              : "None",
            inline: true,
          },
          {
            name: "Banned Words",
            value: config.bannedWords.length
              ? config.bannedWords.map((w) => `\`${w}\``).join(", ")
              : "None",
          },
          {
            name: "University Roles",
            value: config.universityRoleEnabled
              ? `✅ Enabled — Pattern: \`${config.universityRolePattern ?? "not set"}\``
              : "❌ Disabled",
            inline: false,
          }
        );
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === "set") {
      const setting = options.getString("setting", true);
      const channel = options.getChannel("channel");
      const role = options.getRole("role");
      const value = options.getString("value");

      let resolved: string | undefined;

      if (["verificationCategoryId", "modLogChannelId"].includes(setting)) {
        if (!channel)
          return interaction.reply({ content: "Please provide a category.", ephemeral: true });
        resolved = channel.id;
      } else if (setting === "verifiedRoleId") {
        if (!role)
          return interaction.reply({ content: "Please provide a role.", ephemeral: true });
        resolved = role.id;
      } else if (setting === "nicknameFormat") {
        if (!value)
          return interaction.reply({
            content: "Please provide a value. Use `{name}` as the placeholder.",
            ephemeral: true,
          });
        if (!value.includes("{name}"))
          return interaction.reply({
            content: "❌ Nickname format must include `{name}`.",
            ephemeral: true,
          });
        resolved = value;
      } else if (setting === "universityRolePattern") {
        if (!value)
          return interaction.reply({ content: "Please provide a regex pattern e.g. `^(\\w+)\\s+CSA$`", ephemeral: true });
        // test the regex is valid
        try { new RegExp(value); } catch {
          return interaction.reply({ content: "❌ Invalid regex pattern.", ephemeral: true });
        }
        resolved = value;
      } else if (setting === "universityRoleEnabled") {
        const toggle = options.getBoolean("toggle");
        if (toggle === null)
          return interaction.reply({ content: "Please provide a toggle value.", ephemeral: true });
        updateConfig(guildId, { universityRoleEnabled: toggle });
        return interaction.reply({ content: `✅ University role feature **${toggle ? "enabled" : "disabled"}**.`, ephemeral: true });
      }

      if (!resolved)
        return interaction.reply({ content: "❌ Could not resolve value.", ephemeral: true });

      updateConfig(guildId, { [setting]: resolved });
      return interaction.reply({ content: `✅ Updated **${setting}** successfully.`, ephemeral: true });
    }

    if (sub === "reset") {
      saveConfig(guildId, {
        nicknameFormat: "{name}",
        bannedWords: [],
        exemptRoleIds: [],
        universityRoleEnabled: false,
      });
      return interaction.reply({ content: "✅ Config reset to defaults.", ephemeral: true });
    }
  },
};