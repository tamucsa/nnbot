import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";

const BRAND_COLOR = 0x5865f2;

function buildOverviewEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("📖 Bot Help")
    .setColor(BRAND_COLOR)
    .setDescription(
      "This bot handles **server verification** and **intramural match RSVPs**.\nUse `/help command:<name>` for details about a specific command."
    )
    .addFields(
      {
        name: "🪪 Getting Verified",
        value:
          "When you join, the bot creates a private verification channel for you.\n" +
          "Type your **first and last name** there (2–32 letters, spaces, `'` or `-`).\n" +
          "The bot sets your nickname, gives you the verified role, and deletes the channel after 5 seconds.\n" +
          "Names containing banned words are rejected.",
      },
      {
        name: "📣 Match Announcements & RSVPs",
        value:
          "Match announcements appear with three reaction options:\n" +
          "✅ **Available** · ❌ **Unavailable** · ❓ **Maybe**\n" +
          "React to RSVP. When collection closes, the bot posts the final tally and lists who responded.\n" +
          "Optional reminders are sent before RSVPs close and before the match starts.",
      },
      {
        name: "👥 General Commands",
        value: [
          "`/help` — Show this overview.",
          "`/help command:<name>` — Detailed help for a command.",
          "`/match announce` — Post a match announcement (requires **Manage Messages**).",
        ].join("\n"),
      },
      {
        name: "🛡️ Staff Commands",
        value: [
          "`/match list` — List announcements (requires **Administrator**).",
          "`/match close` — Close RSVPs immediately (requires **Administrator**).",
          "`/match cancel` — Cancel an announcement and delete its message (requires **Administrator**).",
          "`/setnickname` — Manually set a member's nickname (requires **Manage Nicknames**).",
          "`/config` — View server configuration (requires **Administrator**).",
          "`/panel` — Open the interactive configuration panel (requires **Administrator**).",
        ].join("\n"),
      },
      {
        name: "💡 Formats",
        value:
          "**Dates/times:** ISO 8601 or `YYYY-MM-DD HH:mm` (server local time), e.g. `2026-12-27 18:00`.\n" +
          "**Durations:** combine units like `90m`, `24h`, `1d12h`, or `2w`.",
      }
    );
}

function buildMatchEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("📖 `/match` Help")
    .setColor(BRAND_COLOR)
    .setDescription(
      "Create and manage intramural match announcements with reaction-based RSVPs."
    )
    .addFields(
      {
        name: "/match announce",
        value:
          "Post a match announcement and start collecting RSVPs.\n" +
          "**Required:** `team`, `opponent`, `match_time`.\n" +
          "**Optional:** `closes_in` (default `24h`) or `closes_at` (not both), `sport`, `location`, `ping_role`, `channel` (defaults to current channel).\n" +
          "The RSVP close time must be in the future and before the match time.\n" +
          "Requires **Manage Messages** and the bot needs Send Messages, Embed Links, Add Reactions, and Read Message History in the target channel.",
      },
      {
        name: "/match list",
        value:
          "List announcements in this server, optionally filtered by `status` (`all`, `open`, `closed`, `cancelled`). Shows each ID and RSVP counts. Requires **Administrator**.",
      },
      {
        name: "/match close",
        value:
          "Immediately collect reactions and close an announcement using its `id`. Posts the final ✅/❌/❓ tally in the announcement embed. Requires **Administrator**.",
      },
      {
        name: "/match cancel",
        value:
          "Cancel an announcement using its `id`, stop its scheduled reminders/close, and delete its message. Requires **Administrator**.",
      },
      {
        name: "How RSVPs work",
        value:
          "The bot adds ✅, ❌, and ❓ reactions to every announcement. React with one to respond.\n" +
          "When RSVP collection closes, the bot replaces the embed with the final results.",
      }
    );
}

function buildSetNicknameEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("📖 `/setnickname` Help")
    .setColor(BRAND_COLOR)
    .setDescription(
      "Manually set a member's nickname.\n\n" +
        "**Options:** `user` (member to update), `name` (their new name).\n" +
        "The name must be 2–32 characters using letters, spaces, `'` or `-`, and must not contain banned words. " +
        "The configured nickname format is applied automatically.\n\n" +
        "Requires **Manage Nicknames**."
    );
}

function buildConfigEmbed(subject: "config" | "panel"): EmbedBuilder {
  const isPanel = subject === "panel";
  return new EmbedBuilder()
    .setTitle(`📖 \`/${subject}\` Help`)
    .setColor(BRAND_COLOR)
    .setDescription(
      isPanel
        ? "Opens an interactive panel for editing this server's configuration.\n\n" +
            "You can change the verification category, verified role, mod log channel, nickname format, " +
            "exempt roles, banned words, university tag settings, reminder toggles/offsets, and reminder ping role. " +
            "**Reset Config** restores all settings to their defaults and cannot be undone.\n\n" +
            "Requires **Administrator**."
        : "Shows the current server configuration, including verification settings, nickname format, " +
            "banned words, exempt roles, university tag settings, and match reminder settings.\n\n" +
            "Use `/panel` to change these settings. Requires **Administrator**."
    );
}

function buildDetailEmbed(command: string): EmbedBuilder | null {
  switch (command) {
    case "match":
      return buildMatchEmbed();
    case "setnickname":
      return buildSetNicknameEmbed();
    case "config":
      return buildConfigEmbed("config");
    case "panel":
      return buildConfigEmbed("panel");
    default:
      return null;
  }
}

export default {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("Learn how the bot works and how to use its commands")
    .addStringOption((o) =>
      o
        .setName("command")
        .setDescription("Show detailed help for a specific command")
        .setRequired(false)
        .addChoices(
          { name: "match", value: "match" },
          { name: "setnickname", value: "setnickname" },
          { name: "config", value: "config" },
          { name: "panel", value: "panel" }
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const command = interaction.options.getString("command");
    const embed = (command && buildDetailEmbed(command)) || buildOverviewEmbed();

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
