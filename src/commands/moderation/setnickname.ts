import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  CommandInteractionOptionResolver,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
} from "discord.js";
import { getConfig } from "../../utils/guildConfig";
import { formatNickname, containsBannedWord, isValidName } from "../../utils/nickname";

export default {
  data: new SlashCommandBuilder()
    .setName("setnickname")
    .setDescription("Manually set a verified member's nickname")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .addUserOption((o) =>
      o.setName("user").setDescription("The member to update").setRequired(true),
    )
    .addStringOption((o) => o.setName("name").setDescription("Their new name").setRequired(true)),

  async execute(interaction: ChatInputCommandInteraction) {
    const options = interaction.options as CommandInteractionOptionResolver;
    const guildId = interaction.guildId!;
    const config = getConfig(guildId);
    const target = options.getMember("user");
    const name = options.getString("name", true);

    if (!(target instanceof GuildMember))
      return interaction.reply({ content: "Member not found.", flags: MessageFlags.Ephemeral });

    if (!isValidName(name))
      return interaction.reply({
        content: "❌ Invalid name format.",
        flags: MessageFlags.Ephemeral,
      });

    if (containsBannedWord(name, config.bannedWords))
      return interaction.reply({
        content: "❌ Name contains a banned word.",
        flags: MessageFlags.Ephemeral,
      });

    const nickname = formatNickname(name, config.nicknameFormat);
    await target.setNickname(nickname, `Set by ${interaction.user.tag}`);

    return interaction.reply({
      content: `✅ Nickname set to **${nickname}**.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
