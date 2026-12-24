import {
  ActionRowBuilder,
  Guild,
  MessageComponentInteraction,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { getConfig } from "../../utils/guildConfig";
import {
  ConfigResult,
  addBannedWord,
  removeBannedWord,
  resetConfig,
  setExemptRoleIds,
  setModLogChannelId,
  setNicknameFormat,
  setUniversityRoleEnabled,
  setUniversityRolePattern,
  setVerificationCategoryId,
  setVerifiedRoleId,
} from "../../services/configService";
import { PanelPayload, renderConfigPanel } from "./render";
import {
  ConfigFieldKey,
  MODAL_FIELDS,
  PanelNote,
  PanelSelectValue,
  PanelView,
  FIELDS,
  getFieldMeta,
  panelId,
} from "./views";

type PanelInteraction = MessageComponentInteraction | ModalSubmitInteraction;

async function updatePanel(interaction: PanelInteraction, payload: PanelPayload): Promise<void> {
  try {
    if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) {
        await interaction.update(payload);
      } else {
        await interaction.reply({ ...payload, ephemeral: true });
      }
      return;
    }

    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload);
    } else {
      await interaction.update(payload);
    }
  } catch (err) {
    console.error("Failed to update config panel:", err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({
          content: "⚠️ This panel is no longer valid. Run `/panel` to open a new one.",
          ephemeral: true,
        })
        .catch(() => {});
    }
  }
}

function render(guildId: string, view: PanelView, note?: PanelNote, guild?: Guild): PanelPayload {
  return renderConfigPanel(guildId, view, note, guild);
}

async function showFieldModal(
  interaction: MessageComponentInteraction,
  guildId: string,
  field: ConfigFieldKey
): Promise<void> {
  if (!MODAL_FIELDS.includes(field)) return;

  const config = getConfig(guildId);
  const meta = getFieldMeta(field);
  const isFormat = field === "nicknameFormat";

  const input = new TextInputBuilder()
    .setCustomId("value")
    .setLabel(isFormat ? "Nickname format" : "Regex pattern")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(isFormat ? 100 : 256)
    .setPlaceholder(isFormat ? "e.g. {name}" : "e.g. ^(\\w+)\\s+CSA$");

  const current = isFormat ? config.nicknameFormat : config.universityRolePattern;
  if (current) input.setValue(current);

  const modal = new ModalBuilder()
    .setCustomId(panelId("modal", field))
    .setTitle(`Edit ${meta.label}`)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));

  await interaction.showModal(modal);
}

async function showAddBannedWordModal(interaction: MessageComponentInteraction): Promise<void> {
  const input = new TextInputBuilder()
    .setCustomId("value")
    .setLabel("Banned word")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(50);

  const modal = new ModalBuilder()
    .setCustomId(panelId("modal", "bannedWordAdd"))
    .setTitle("Add Banned Word")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));

  await interaction.showModal(modal);
}

export async function handleConfigPanelInteraction(
  interaction: PanelInteraction
): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId) {
    await interaction
      .reply({ content: "This panel can only be used in a server.", ephemeral: true })
      .catch(() => {});
    return;
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction
      .reply({
        content: "❌ You need the **Administrator** permission to use this panel.",
        ephemeral: true,
      })
      .catch(() => {});
    return;
  }

  const guildId = interaction.guildId;
  const guild = interaction.guild ?? undefined;
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (action === "pick" && interaction.isStringSelectMenu()) {
    const selected = interaction.values[0] as PanelSelectValue | undefined;
    if (!selected) return;

    if (selected === "bannedWords") {
      await updatePanel(interaction, render(guildId, { kind: "bannedwords" }, undefined, guild));
      return;
    }

    if (MODAL_FIELDS.includes(selected as ConfigFieldKey)) {
      await showFieldModal(interaction, guildId, selected as ConfigFieldKey);
      return;
    }

    if (FIELDS.some((field) => field.key === selected)) {
      await updatePanel(
        interaction,
        render(guildId, { kind: "edit", field: selected as ConfigFieldKey }, undefined, guild)
      );
    }
    return;
  }

  if (
    action === "apply" &&
    (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu())
  ) {
    const field = parts[2] as ConfigFieldKey | undefined;
    if (!field) return;

    const values = interaction.values;
    let result: ConfigResult;

    switch (field) {
      case "verificationCategoryId":
        if (!values[0]) return;
        result = setVerificationCategoryId(guildId, values[0]);
        break;
      case "verifiedRoleId":
        if (!values[0]) return;
        result = setVerifiedRoleId(guildId, values[0]);
        break;
      case "modLogChannelId":
        if (!values[0]) return;
        result = setModLogChannelId(guildId, values[0]);
        break;
      case "exemptRoleIds":
        result = setExemptRoleIds(guildId, values);
        break;
      default:
        return;
    }

    const note: PanelNote = result.ok
      ? { kind: "success", text: `Updated **${getFieldMeta(field).label}**.` }
      : { kind: "error", text: result.error };
    await updatePanel(interaction, render(guildId, { kind: "main" }, note, guild));
    return;
  }

  if (action === "toggle" && interaction.isButton()) {
    const enabled = !getConfig(guildId).universityRoleEnabled;
    const result = setUniversityRoleEnabled(guildId, enabled);
    const note: PanelNote = result.ok
      ? {
          kind: "success",
          text: `University roles **${enabled ? "enabled" : "disabled"}**.`,
        }
      : { kind: "error", text: result.error };
    await updatePanel(interaction, render(guildId, { kind: "main" }, note, guild));
    return;
  }

  if (action === "nav" && parts[2] === "main") {
    await updatePanel(interaction, render(guildId, { kind: "main" }, undefined, guild));
    return;
  }

  if (action === "reset") {
    if (parts[2] === "confirm") {
      const result = resetConfig(guildId);
      const note: PanelNote = result.ok
        ? { kind: "success", text: "Config reset to defaults." }
        : { kind: "error", text: result.error };
      await updatePanel(interaction, render(guildId, { kind: "main" }, note, guild));
    } else {
      await updatePanel(interaction, render(guildId, { kind: "reset" }, undefined, guild));
    }
    return;
  }

  if (action === "bannedwords") {
    const subAction = parts[2];

    if (subAction === "add" && interaction.isButton()) {
      await showAddBannedWordModal(interaction);
      return;
    }

    if (subAction === "remove" && interaction.isStringSelectMenu()) {
      const word = interaction.values[0];
      if (!word) return;
      const result = removeBannedWord(guildId, word);
      const note: PanelNote = result.ok
        ? { kind: "success", text: `Removed \`${word}\` from banned words.` }
        : { kind: "error", text: result.error };
      await updatePanel(interaction, render(guildId, { kind: "bannedwords" }, note, guild));
    }
    return;
  }

  if (action === "modal") {
    const field = parts[2];

    if (interaction.isMessageComponent()) {
      if (field && MODAL_FIELDS.includes(field as ConfigFieldKey)) {
        await showFieldModal(interaction, guildId, field as ConfigFieldKey);
      }
      return;
    }

    if (interaction.isModalSubmit()) {
      const value = interaction.fields.getTextInputValue("value");
      let result: ConfigResult;
      let view: PanelView = { kind: "main" };
      let successText: string;

      if (field === "nicknameFormat") {
        result = setNicknameFormat(guildId, value);
        successText = "Nickname format updated.";
      } else if (field === "universityRolePattern") {
        result = setUniversityRolePattern(guildId, value);
        successText = "University role pattern updated.";
      } else if (field === "bannedWordAdd") {
        result = addBannedWord(guildId, value);
        view = { kind: "bannedwords" };
        successText = `Added \`${value.trim().toLowerCase()}\` to banned words.`;
      } else {
        return;
      }

      const note: PanelNote = result.ok
        ? { kind: "success", text: successText }
        : { kind: "error", text: result.error };
      await updatePanel(interaction, render(guildId, view, note, guild));
    }
  }
}
