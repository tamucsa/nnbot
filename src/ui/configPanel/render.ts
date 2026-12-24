import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  Guild,
  MessageActionRowComponentBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from "discord.js";
import { getConfig } from "../../utils/guildConfig";
import { GuildConfig } from "../../types";
import {
  BANNED_WORDS_OPTION,
  ConfigFieldKey,
  FIELDS,
  MODAL_FIELDS,
  PanelNote,
  PanelView,
  getFieldMeta,
  panelId,
} from "./views";

export interface PanelPayload {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}

const BASE_COLOR = 0x5865f2;
const SUCCESS_COLOR = 0x57f287;
const ERROR_COLOR = 0xed4245;

function noteColor(note?: PanelNote): number {
  if (!note) return BASE_COLOR;
  return note.kind === "success" ? SUCCESS_COLOR : ERROR_COLOR;
}

function notePrefix(note?: PanelNote): string {
  if (!note) return "";
  return `${note.kind === "success" ? "✅" : "❌"} ${note.text}\n\n`;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatChannel(id?: string): string {
  return id ? `<#${id}>` : "❌ Not set";
}

function formatRole(id?: string): string {
  return id ? `<@&${id}>` : "❌ Not set";
}

function formatCurrentValue(config: GuildConfig, field: ConfigFieldKey): string {
  switch (field) {
    case "verificationCategoryId":
      return formatChannel(config.verificationCategoryId);
    case "verifiedRoleId":
      return formatRole(config.verifiedRoleId);
    case "modLogChannelId":
      return formatChannel(config.modLogChannelId);
    case "nicknameFormat":
      return `\`${config.nicknameFormat}\``;
    case "universityRolePattern":
      return config.universityRolePattern
        ? `\`${config.universityRolePattern}\``
        : "❌ Not set";
    case "universityRoleEnabled":
      return config.universityRoleEnabled ? "✅ Enabled" : "❌ Disabled";
    case "exemptRoleIds":
      return config.exemptRoleIds.length
        ? config.exemptRoleIds.map((r) => `<@&${r}>`).join(", ")
        : "None";
  }
}

function backButton(): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(panelId("nav", "main"))
      .setLabel("Back")
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildConfigEmbed(
  config: GuildConfig,
  note?: PanelNote,
  description?: string
): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("⚙️ Server Config")
    .setColor(noteColor(note))
    .setDescription(description ? `${notePrefix(note)}${description}` : null)
    .addFields(
      {
        name: "Verification Category",
        value: formatChannel(config.verificationCategoryId),
        inline: true,
      },
      {
        name: "Verified Role",
        value: formatRole(config.verifiedRoleId),
        inline: true,
      },
      {
        name: "Mod Log Channel",
        value: formatChannel(config.modLogChannelId),
        inline: true,
      },
      {
        name: "Nickname Format",
        value: `\`${config.nicknameFormat}\``,
        inline: true,
      },
      {
        name: "Exempt Roles",
        value: truncate(
          config.exemptRoleIds.length
            ? config.exemptRoleIds.map((r) => `<@&${r}>`).join(", ")
            : "None",
          1024
        ),
        inline: true,
      },
      {
        name: "Banned Words",
        value: truncate(
          config.bannedWords.length
            ? config.bannedWords.map((w) => `\`${w}\``).join(", ")
            : "None",
          1024
        ),
      },
      {
        name: "University Roles",
        value: config.universityRoleEnabled
          ? `✅ Enabled — Pattern: \`${config.universityRolePattern ?? "not set"}\``
          : "❌ Disabled",
        inline: false,
      }
    );
}

export function renderConfigSummary(guildId: string): { embeds: EmbedBuilder[] } {
  const config = getConfig(guildId);
  return {
    embeds: [
      buildConfigEmbed(config, undefined, "Current configuration for this server."),
    ],
  };
}

function renderMain(
  config: GuildConfig,
  note?: PanelNote
): PanelPayload {
  const embed = buildConfigEmbed(
    config,
    note,
    "Select a setting below to edit it. Changes apply immediately."
  );

  const settingsMenu = new StringSelectMenuBuilder()
    .setCustomId(panelId("pick"))
    .setPlaceholder("Select a setting to edit")
    .addOptions(
      ...FIELDS.map((field) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(field.label)
          .setDescription(field.description)
          .setValue(field.key)
      ),
      new StringSelectMenuOptionBuilder()
        .setLabel(BANNED_WORDS_OPTION.label)
        .setDescription(BANNED_WORDS_OPTION.description)
        .setValue(BANNED_WORDS_OPTION.key)
    );

  const resetButton = new ButtonBuilder()
    .setCustomId(panelId("reset"))
    .setLabel("Reset Config")
    .setStyle(ButtonStyle.Danger);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(settingsMenu),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(resetButton),
    ],
  };
}

function renderEdit(
  config: GuildConfig,
  field: ConfigFieldKey,
  note: PanelNote | undefined,
  guild?: Guild
): PanelPayload {
  const meta = getFieldMeta(field);
  const embed = new EmbedBuilder()
    .setTitle(`⚙️ Config — ${meta.label}`)
    .setColor(noteColor(note))
    .setDescription(
      truncate(
        `${notePrefix(note)}${meta.description}\n\n**Current:** ${formatCurrentValue(config, field)}`,
        4096
      )
    );

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  if (field === "verificationCategoryId" || field === "modLogChannelId") {
    const currentId =
      field === "verificationCategoryId"
        ? config.verificationCategoryId
        : config.modLogChannelId;
    const channelType =
      field === "verificationCategoryId" ? ChannelType.GuildCategory : ChannelType.GuildText;

    const select = new ChannelSelectMenuBuilder()
      .setCustomId(panelId("apply", field))
      .setPlaceholder(
        field === "verificationCategoryId"
          ? "Select a category"
          : "Select a text channel"
      )
      .addChannelTypes(channelType)
      .setMinValues(1)
      .setMaxValues(1);

    if (currentId && guild?.channels.cache.has(currentId)) {
      select.addDefaultChannels(currentId);
    }

    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)
    );
  } else if (field === "verifiedRoleId" || field === "exemptRoleIds") {
    const multi = field === "exemptRoleIds";
    const select = new RoleSelectMenuBuilder()
      .setCustomId(panelId("apply", field))
      .setPlaceholder(
        multi ? "Select exempt roles (optional)" : "Select the verified role"
      )
      .setMinValues(multi ? 0 : 1)
      .setMaxValues(multi ? 25 : 1);

    const currentIds = multi
      ? config.exemptRoleIds
      : config.verifiedRoleId
        ? [config.verifiedRoleId]
        : [];
    const validIds = guild
      ? currentIds.filter((id) => guild.roles.cache.has(id))
      : currentIds;
    if (validIds.length) select.addDefaultRoles(...validIds.slice(0, 25));

    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)
    );
  } else if (field === "universityRoleEnabled") {
    const enabled = config.universityRoleEnabled;
    const toggle = new ButtonBuilder()
      .setCustomId(panelId("toggle", field))
      .setLabel(enabled ? "Disable University Roles" : "Enable University Roles")
      .setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success);
    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(toggle)
    );
  } else if (MODAL_FIELDS.includes(field)) {
    const editButton = new ButtonBuilder()
      .setCustomId(panelId("modal", field))
      .setLabel(`Edit ${meta.label}`)
      .setStyle(ButtonStyle.Primary);
    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(editButton)
    );
  }

  components.push(backButton());
  return { embeds: [embed], components };
}

function renderBannedWords(
  config: GuildConfig,
  note?: PanelNote
): PanelPayload {
  const list = config.bannedWords.length
    ? config.bannedWords.map((w) => `\`${w}\``).join(", ")
    : "No banned words set.";

  const embed = new EmbedBuilder()
    .setTitle("🚫 Banned Words")
    .setColor(noteColor(note))
    .setDescription(truncate(`${notePrefix(note)}${list}`, 4096));

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  if (config.bannedWords.length) {
    const options = config.bannedWords.slice(0, 25).map((word) =>
      new StringSelectMenuOptionBuilder()
        .setLabel(word.slice(0, 100) || "(empty)")
        .setValue(word.slice(0, 100))
    );
    const removeMenu = new StringSelectMenuBuilder()
      .setCustomId(panelId("bannedwords", "remove"))
      .setPlaceholder("Select a word to remove")
      .addOptions(options);
    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(removeMenu)
    );
  }

  const addButton = new ButtonBuilder()
    .setCustomId(panelId("bannedwords", "add"))
    .setLabel("Add Word")
    .setStyle(ButtonStyle.Primary);

  components.push(
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      addButton,
      new ButtonBuilder()
        .setCustomId(panelId("nav", "main"))
        .setLabel("Back")
        .setStyle(ButtonStyle.Secondary)
    )
  );

  return { embeds: [embed], components };
}

function renderReset(note?: PanelNote): PanelPayload {
  const embed = new EmbedBuilder()
    .setTitle("⚠️ Reset Server Config")
    .setColor(note ? noteColor(note) : ERROR_COLOR)
    .setDescription(
      `${notePrefix(note)}This will reset **all** configuration for this server to the defaults. This cannot be undone.`
    );

  const confirm = new ButtonBuilder()
    .setCustomId(panelId("reset", "confirm"))
    .setLabel("Confirm Reset")
    .setStyle(ButtonStyle.Danger);
  const cancel = new ButtonBuilder()
    .setCustomId(panelId("nav", "main"))
    .setLabel("Cancel")
    .setStyle(ButtonStyle.Secondary);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(confirm, cancel),
    ],
  };
}

export function renderConfigPanel(
  guildId: string,
  view: PanelView = { kind: "main" },
  note?: PanelNote,
  guild?: Guild
): PanelPayload {
  const config = getConfig(guildId);

  switch (view.kind) {
    case "edit":
      return renderEdit(config, view.field, note, guild);
    case "bannedwords":
      return renderBannedWords(config, note);
    case "reset":
      return renderReset(note);
    case "main":
    default:
      return renderMain(config, note);
  }
}
