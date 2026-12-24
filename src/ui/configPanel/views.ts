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
  | "exemptRoleIds";

export type PanelSelectValue = ConfigFieldKey | "bannedWords";

export interface FieldMeta {
  key: ConfigFieldKey;
  label: string;
  description: string;
}

export const FIELDS: FieldMeta[] = [
  {
    key: "verificationCategoryId",
    label: "Verification Category",
    description: "Category where private verification channels are created",
  },
  {
    key: "verifiedRoleId",
    label: "Verified Role",
    description: "Role granted after a member completes verification",
  },
  {
    key: "modLogChannelId",
    label: "Mod Log Channel",
    description: "Channel that receives verification logs",
  },
  {
    key: "nicknameFormat",
    label: "Nickname Format",
    description: "Template for nicknames, must include {name}",
  },
  {
    key: "universityRolePattern",
    label: "University Role Pattern",
    description: "Regex used to extract a university tag from roles or name",
  },
  {
    key: "universityRoleEnabled",
    label: "University Role Toggle",
    description: "Enable or disable university tags on nicknames",
  },
  {
    key: "exemptRoleIds",
    label: "Exempt Roles",
    description: "Roles exempt from nickname rules",
  },
];

export const BANNED_WORDS_OPTION = {
  key: "bannedWords" as const,
  label: "Banned Words",
  description: "Words disallowed in member names",
};

export const MODAL_FIELDS: ConfigFieldKey[] = ["nicknameFormat", "universityRolePattern"];

export function getFieldMeta(key: ConfigFieldKey): FieldMeta {
  return FIELDS.find((field) => field.key === key)!;
}

export type PanelView =
  | { kind: "main" }
  | { kind: "edit"; field: ConfigFieldKey }
  | { kind: "bannedwords" }
  | { kind: "reset" };

export interface PanelNote {
  kind: "success" | "error";
  text: string;
}
