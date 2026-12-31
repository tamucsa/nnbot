export const PANEL_PREFIX = "panel";

export function panelId(...parts: string[]): string {
  return [PANEL_PREFIX, ...parts].join(":");
}

export type ConfigFieldKey =
  | "verificationCategoryId"
  | "verifiedRoleId"
  | "modLogChannelId"
  | "nicknameFormat"
  | "universityRolePattern"
  | "universityRoleEnabled"
  | "exemptRoleIds"
  | "matchPreCloseReminderEnabled"
  | "matchPreMatchReminderEnabled"
  | "matchPreCloseReminderOffset"
  | "matchPreMatchReminderOffset"
  | "matchReminderRoleId";

export type PanelSelectValue = ConfigFieldKey | "bannedWords";

export type PanelSection = "verification" | "matches";

export interface SectionMeta {
  key: PanelSection;
  label: string;
  description: string;
  emoji: string;
}

export const SECTION_META: Record<PanelSection, SectionMeta> = {
  verification: {
    key: "verification",
    label: "Verification & Moderation",
    description:
      "Configure member verification, nickname rules, and moderation logging.",
    emoji: "🛡️",
  },
  matches: {
    key: "matches",
    label: "Match Announcements",
    description:
      "Configure match announcements, reminders, and ping behavior for intramural/IMLeagues matches.",
    emoji: "🏐",
  },
};

export interface FieldMeta {
  key: ConfigFieldKey;
  label: string;
  description: string;
  section: PanelSection;
}

export const FIELDS: FieldMeta[] = [
  {
    key: "verificationCategoryId",
    label: "Verification Category",
    description: "Category where private verification channels are created",
    section: "verification",
  },
  {
    key: "verifiedRoleId",
    label: "Verified Role",
    description: "Role granted after a member completes verification",
    section: "verification",
  },
  {
    key: "modLogChannelId",
    label: "Mod Log Channel",
    description: "Channel that receives verification logs",
    section: "verification",
  },
  {
    key: "nicknameFormat",
    label: "Nickname Format",
    description: "Template for nicknames, must include {name}",
    section: "verification",
  },
  {
    key: "universityRolePattern",
    label: "University Role Pattern",
    description: "Regex used to extract a university tag from roles or name",
    section: "verification",
  },
  {
    key: "universityRoleEnabled",
    label: "University Role Toggle",
    description: "Enable or disable university tags on nicknames",
    section: "verification",
  },
  {
    key: "exemptRoleIds",
    label: "Exempt Roles",
    description: "Roles exempt from nickname rules",
    section: "verification",
  },
  {
    key: "matchPreCloseReminderEnabled",
    label: "Pre-Close Reminder",
    description: "Remind players before RSVPs close",
    section: "matches",
  },
  {
    key: "matchPreMatchReminderEnabled",
    label: "Pre-Match Reminder",
    description: "Remind players before the match starts",
    section: "matches",
  },
  {
    key: "matchPreCloseReminderOffset",
    label: "Pre-Close Offset",
    description: "How long before RSVP close to send the reminder",
    section: "matches",
  },
  {
    key: "matchPreMatchReminderOffset",
    label: "Pre-Match Offset",
    description: "How long before the match to send the reminder",
    section: "matches",
  },
  {
    key: "matchReminderRoleId",
    label: "Reminder Ping Role",
    description: "Role pinged on match reminders when available (optional)",
    section: "matches",
  },
];

export const BANNED_WORDS_OPTION = {
  key: "bannedWords" as const,
  label: "Banned Words",
  description: "Words disallowed in member names",
  section: "verification" as PanelSection,
};

export function getFieldsForSection(section: PanelSection): FieldMeta[] {
  return FIELDS.filter((field) => field.section === section);
}

export function getFieldSection(key: ConfigFieldKey): PanelSection {
  return getFieldMeta(key).section;
}

export const MODAL_FIELDS: ConfigFieldKey[] = [
  "nicknameFormat",
  "universityRolePattern",
  "matchPreCloseReminderOffset",
  "matchPreMatchReminderOffset",
];

export function getFieldMeta(key: ConfigFieldKey): FieldMeta {
  return FIELDS.find((field) => field.key === key)!;
}

export type PanelView =
  | { kind: "main" }
  | { kind: "section"; section: PanelSection }
  | { kind: "edit"; field: ConfigFieldKey }
  | { kind: "bannedwords" }
  | { kind: "reset" };

export interface PanelNote {
  kind: "success" | "error";
  text: string;
}
