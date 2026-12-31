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
  MODAL_FIELDS,
  PanelNote,
  PanelSection,
  PanelView,
  SECTION_META,
  getFieldMeta,
  getFieldSection,
  getFieldsForSection,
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
    case "matchPreCloseReminderEnabled":
      return config.matchPreCloseReminderEnabled ? "✅ Enabled" : "❌ Disabled";
    case "matchPreMatchReminderEnabled":
      return config.matchPreMatchReminderEnabled ? "✅ Enabled" : "❌ Disabled";
    case "matchPreCloseReminderOffset":
      return `\`${config.matchPreCloseReminderOffset}\``;
    case "matchPreMatchReminderOffset":
      return `\`${config.matchPreMatchReminderOffset}\``;
    case "matchReminderRoleId":
      return config.matchReminderRoleId
        ? formatRole(config.matchReminderRoleId)
        : "None (no ping)";
  }
}

function backButton(destination: "main" | PanelSection = "main"): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(panelId("nav", destination))
      .setLabel("Back")
      .setStyle(ButtonStyle.Secondary)
  );
}

function verificationFields(config: GuildConfig) {
  return [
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
    },
  ];
}

function matchFields(config: GuildConfig) {
  return [
    {
      name: "Pre-Close Reminder",
      value: config.matchPreCloseReminderEnabled
        ? `✅ Enabled — \`${config.matchPreCloseReminderOffset}\` before close`
        : "❌ Disabled",
      inline: true,
    },
    {
      name: "Pre-Match Reminder",
      value: config.matchPreMatchReminderEnabled
        ? `✅ Enabled — \`${config.matchPreMatchReminderOffset}\` before match`
        : "❌ Disabled",
      inline: true,
    },
    {
      name: "Reminder Ping Role",
      value: config.matchReminderRoleId
        ? `<@&${config.matchReminderRoleId}>`
        : "None (no ping)",
      inline: true,
    },
    {
      name: "IMLeagues Poll Interval",
      value: `Every ${config.imleaguesPollMinutes} minute(s) — change with \`/imleagues poll\``,
      inline: false,
    },
  ];
}

function sectionFields(config: GuildConfig, section: PanelSection) {
  return section === "verification" ? verificationFields(config) : matchFields(config);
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
    .addFields([
      ...verificationFields(config),
      ...matchFields(config),
    ]);
}

function buildSectionEmbed(
  config: GuildConfig,
  section: PanelSection,
  note?: PanelNote
): EmbedBuilder {
  const meta = SECTION_META[section];
  return new EmbedBuilder()
    .setTitle(`⚙️ ${meta.emoji} ${meta.label}`)
    .setColor(noteColor(note))
    .setDescription(
      `${notePrefix(note)}${meta.description}\n\nSelect a setting below to edit it. Changes apply immediately.`
    )
    .addFields(sectionFields(config, section));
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
  _config: GuildConfig,
  note?: PanelNote
): PanelPayload {
  const embed = new EmbedBuilder()
    .setTitle("⚙️ Server Config")
    .setColor(noteColor(note))
    .setDescription(
      `${notePrefix(note)}Choose a category below to configure. Changes apply immediately.`
    )
    .addFields(
      {
        name: `${SECTION_META.verification.emoji} ${SECTION_META.verification.label}`,
        value: SECTION_META.verification.description,
        inline: false,
      },
      {
        name: `${SECTION_META.matches.emoji} ${SECTION_META.matches.label}`,
        value: SECTION_META.matches.description,
        inline: false,
      }
    );

  const verificationButton = new ButtonBuilder()
    .setCustomId(panelId("nav", "verification"))
    .setLabel("Verification & Moderation")
    .setStyle(ButtonStyle.Primary);
  const matchesButton = new ButtonBuilder()
    .setCustomId(panelId("nav", "matches"))
    .setLabel("Match Announcements")
    .setStyle(ButtonStyle.Primary);
  const resetButton = new ButtonBuilder()
    .setCustomId(panelId("reset"))
    .setLabel("Reset Config")
    .setStyle(ButtonStyle.Danger);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        verificationButton,
        matchesButton
      ),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(resetButton),
    ],
  };
}

function renderSection(
  config: GuildConfig,
  section: PanelSection,
  note?: PanelNote
): PanelPayload {
  const meta = SECTION_META[section];
  const embed = buildSectionEmbed(config, section, note);

  const options = getFieldsForSection(section).map((field) =>
    new StringSelectMenuOptionBuilder()
      .setLabel(field.label)
      .setDescription(field.description)
      .setValue(field.key)
  );

  if (section === "verification") {
    options.push(
      new StringSelectMenuOptionBuilder()
        .setLabel(BANNED_WORDS_OPTION.label)
        .setDescription(BANNED_WORDS_OPTION.description)
        .setValue(BANNED_WORDS_OPTION.key)
    );
  }

  const settingsMenu = new StringSelectMenuBuilder()
    .setCustomId(panelId("pick"))
    .setPlaceholder(`Select a setting in ${meta.label}`)
    .addOptions(options);

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(settingsMenu),
      backButton("main"),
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
  } else if (
    field === "verifiedRoleId" ||
    field === "exemptRoleIds" ||
    field === "matchReminderRoleId"
  ) {
    const multi = field === "exemptRoleIds";
    const optional = multi || field === "matchReminderRoleId";
    const select = new RoleSelectMenuBuilder()
      .setCustomId(panelId("apply", field))
      .setPlaceholder(
        multi
          ? "Select exempt roles (optional)"
          : field === "matchReminderRoleId"
            ? "Select a role to ping on reminders (optional)"
            : "Select the verified role"
      )
      .setMinValues(optional ? 0 : 1)
      .setMaxValues(multi ? 25 : 1);

    const currentIds = multi
      ? config.exemptRoleIds
      : field === "matchReminderRoleId"
        ? config.matchReminderRoleId
          ? [config.matchReminderRoleId]
          : []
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
  } else if (
    field === "universityRoleEnabled" ||
    field === "matchPreCloseReminderEnabled" ||
    field === "matchPreMatchReminderEnabled"
  ) {
    const enabled =
      field === "universityRoleEnabled"
        ? config.universityRoleEnabled
        : field === "matchPreCloseReminderEnabled"
          ? config.matchPreCloseReminderEnabled
          : config.matchPreMatchReminderEnabled;
    const toggleLabel =
      field === "universityRoleEnabled"
        ? enabled
          ? "Disable University Roles"
          : "Enable University Roles"
        : field === "matchPreCloseReminderEnabled"
          ? enabled
            ? "Disable Pre-Close Reminder"
            : "Enable Pre-Close Reminder"
          : enabled
            ? "Disable Pre-Match Reminder"
            : "Enable Pre-Match Reminder";
    const toggle = new ButtonBuilder()
      .setCustomId(panelId("toggle", field))
      .setLabel(toggleLabel)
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

  components.push(backButton(getFieldSection(field)));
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
        .setCustomId(panelId("nav", "verification"))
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
    case "section":
      return renderSection(config, view.section, note);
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
