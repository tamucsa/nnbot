import {
  ActionRowBuilder,
  Guild,
  MessageComponentInteraction,
  MessageFlags,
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
  setMatchPreCloseReminderEnabled,
  setMatchPreCloseReminderOffset,
  setMatchPreMatchReminderEnabled,
  setMatchPreMatchReminderOffset,
  setMatchReminderRoleId,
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
  PanelSection,
  PanelView,
  FIELDS,
  getFieldMeta,
  getFieldSection,
  panelId,
} from "./views";

type PanelInteraction = MessageComponentInteraction | ModalSubmitInteraction;

async function updatePanel(interaction: PanelInteraction, payload: PanelPayload): Promise<void> {
  try {
    if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) {
        await interaction.update(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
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
          flags: MessageFlags.Ephemeral,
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
  const isOffset =
    field === "matchPreCloseReminderOffset" || field === "matchPreMatchReminderOffset";

  const input = new TextInputBuilder()
    .setCustomId("value")
    .setLabel(isFormat ? "Nickname format" : isOffset ? "Reminder offset" : "Regex pattern")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(isFormat ? 100 : isOffset ? 20 : 256)
    .setPlaceholder(
      isFormat ? "e.g. {name}" : isOffset ? "e.g. 30m, 2h, 1d" : "e.g. ^(\\w+)\\s+CSA$"
    );

  const current = isFormat
    ? config.nicknameFormat
    : isOffset
      ? field === "matchPreCloseReminderOffset"
        ? config.matchPreCloseReminderOffset
        : config.matchPreMatchReminderOffset
      : config.universityRolePattern;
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
      .reply({ content: "This panel can only be used in a server.", flags: MessageFlags.Ephemeral })
      .catch(() => {});
    return;
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction
      .reply({
        content: "❌ You need the **Administrator** permission to use this panel.",
        flags: MessageFlags.Ephemeral,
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
      case "matchReminderRoleId":
        result = setMatchReminderRoleId(guildId, values[0]);
        break;
      default:
        return;
    }

    const note: PanelNote = result.ok
      ? { kind: "success", text: `Updated **${getFieldMeta(field).label}**.` }
      : { kind: "error", text: result.error };
    await updatePanel(
      interaction,
      render(guildId, { kind: "section", section: getFieldSection(field) }, note, guild)
    );
    return;
  }

  if (action === "toggle" && interaction.isButton()) {
    const field = parts[2] as ConfigFieldKey | undefined;
    const config = getConfig(guildId);
    let result: ConfigResult;
    let successText: string;

    if (field === "universityRoleEnabled") {
      const enabled = !config.universityRoleEnabled;
      result = setUniversityRoleEnabled(guildId, enabled);
      successText = `University roles **${enabled ? "enabled" : "disabled"}**.`;
    } else if (field === "matchPreCloseReminderEnabled") {
      const enabled = !config.matchPreCloseReminderEnabled;
      result = setMatchPreCloseReminderEnabled(guildId, enabled);
      successText = `Pre-close reminder **${enabled ? "enabled" : "disabled"}**.`;
    } else if (field === "matchPreMatchReminderEnabled") {
      const enabled = !config.matchPreMatchReminderEnabled;
      result = setMatchPreMatchReminderEnabled(guildId, enabled);
      successText = `Pre-match reminder **${enabled ? "enabled" : "disabled"}**.`;
    } else {
      return;
    }

    const note: PanelNote = result.ok
      ? { kind: "success", text: successText }
      : { kind: "error", text: result.error };
    await updatePanel(
      interaction,
      render(guildId, { kind: "section", section: getFieldSection(field) }, note, guild)
    );
    return;
  }

  if (action === "nav") {
    const destination = parts[2];
    if (destination === "main") {
      await updatePanel(interaction, render(guildId, { kind: "main" }, undefined, guild));
    } else if (destination === "verification" || destination === "matches") {
      await updatePanel(
        interaction,
        render(
          guildId,
          { kind: "section", section: destination as PanelSection },
          undefined,
          guild
        )
      );
    }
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
        view = { kind: "section", section: getFieldSection(field) };
        successText = "Nickname format updated.";
      } else if (field === "universityRolePattern") {
        result = setUniversityRolePattern(guildId, value);
        view = { kind: "section", section: getFieldSection(field) };
        successText = "University role pattern updated.";
      } else if (field === "matchPreCloseReminderOffset") {
        result = setMatchPreCloseReminderOffset(guildId, value);
        view = { kind: "section", section: getFieldSection(field) };
        successText = "Pre-close reminder offset updated.";
      } else if (field === "matchPreMatchReminderOffset") {
        result = setMatchPreMatchReminderOffset(guildId, value);
        view = { kind: "section", section: getFieldSection(field) };
        successText = "Pre-match reminder offset updated.";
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
