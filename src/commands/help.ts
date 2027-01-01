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
      "This bot handles **server verification** and **intramural match RSVPs**.\nUse `/help command:<name>` for details about a specific command.",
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
          "Optional reminders are sent before RSVPs close and before the match starts.\n" +
          "Tracked IMLeagues teams have future games announced automatically and kept in sync with schedule changes; use `/imleagues results` to check completed match outcomes.",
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
          "`/match clear` — Remove stored closed/cancelled announcement records from the list (requires **Administrator**).",
          "`/match close` — Close RSVPs immediately (requires **Administrator**).",
          "`/match cancel` — Cancel an announcement and delete its message (requires **Administrator**).",
          "`/imleagues` — Track IMLeagues teams and manage automatic game announcements (requires **Administrator**).",
          "`/setnickname` — Manually set a member's nickname (requires **Manage Nicknames**).",
          "`/config` — View server configuration (requires **Administrator**).",
          "`/panel` — Open the interactive configuration panel (requires **Administrator**).",
        ].join("\n"),
      },
      {
        name: "💡 Formats",
        value:
          "**Dates/times:** ISO 8601 or `YYYY-MM-DD HH:mm` (server local time), e.g. `2026-12-27 18:00`.\n" +
          "**Durations:** combine units like `90m`, `24h`, `1d12h`, or `2w`.\n" +
          "**IMLeagues:** use full school/team URLs or IDs; **timezones:** IANA names like `America/Chicago` or `UTC`.\n" +
          "Use `/help command:imleagues` for every `/imleagues` field format.",
      },
    );
}

function buildMatchEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("📖 `/match` Help")
    .setColor(BRAND_COLOR)
    .setDescription("Create and manage intramural match announcements with reaction-based RSVPs.")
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
        name: "/match clear",
        value:
          "Remove stored announcement records from `/match list` without deleting Discord messages. **Optional:** `status` = Closed and cancelled (default), Closed, or Cancelled. Open announcements are preserved. Stops any timers for removed records. Requires **Administrator**.",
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
      },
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
        "Requires **Manage Nicknames**.",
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
            "Use `/panel` to change these settings. Requires **Administrator**.",
    );
}

function buildImleaguesEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("📖 `/imleagues` Help")
    .setColor(BRAND_COLOR)
    .setDescription(
      "Automatically track IMLeagues teams, announce newly discovered future games, and keep announcements updated as schedules change.\n\n" +
        "All `/imleagues` subcommands require **Administrator**.",
    )
    .addFields(
      {
        name: "/imleagues track — required fields",
        value: [
          "• `network`: full school URL like `https://www.imleagues.com/spa/intramural/<networkId>/home`, or just the `<networkId>` ID.",
          "• `team`: full team URL like `https://www.imleagues.com/spa/team/<teamId>/home`, or just the `<teamId>`. Use `/imleagues search` if you don't know the team ID.",
          "• `role`: Discord role selected from this server; pinged on the initial announcement and reminders.",
          "• `timezone`: IANA timezone name, e.g. `America/Chicago`, `America/New_York`, `America/Los_Angeles`, or `UTC`. Used to interpret IMLeagues local game times.",
        ].join("\n"),
      },
      {
        name: "/imleagues track — optional fields",
        value: [
          "• `channel`: standard text channel for announcements; defaults to current channel. Bot needs Send Messages, Embed Links, Add Reactions, Read Message History.",
          "• `name`: display name, max 100 chars. If omitted, uses the IMLeagues team name once found; otherwise the team ID.",
          "• `timing`: `Immediate` (default), `Relative`, or `Fixed time of day`.",
          "• `offset`: required for `Relative`. Duration format: `<number><unit>` with units `s`, `m`, `h`, `d`, `w`; combine units if needed (e.g. `90m`, `2h`, `1d12h`).",
          "• `time`: required for `Fixed`. Clock time in the team timezone as 24-hour `HH:mm` (e.g. `18:00`) or 12-hour (e.g. `6:00pm`).",
          "• `close_offset`: RSVP close duration before match using the same duration format; default `24h` (e.g. `24h`, `12h`, `90m`).",
        ].join("\n"),
      },
      {
        name: "Timing rules",
        value:
          "**Immediate:** post as soon as a game with a known time is discovered.\n" +
          "**Relative:** post `offset` before match time.\n" +
          "**Fixed time of day:** post at the next occurrence of `time` in the team's timezone. If that time would be after RSVP close or match start, post immediately instead.\n" +
          "Timing rules apply only to initial announcements; reposts after a time change happen immediately.",
      },
      {
        name: "Schedule changes",
        value:
          "**Time/date changed:** delete the old announcement and repost a fresh one with new reactions, timers, and reminders.\n" +
          "**Time removed/TBD:** cancel any announcement and wait until a time is posted.\n" +
          "**Opponent or location only changed:** edit the existing embed without resetting RSVPs or timers.\n" +
          "**Game removed/cancelled:** delete the announcement and stop its timers.\n" +
          "**Completed result posted:** send a final Win/Loss/Tie result update with scores when available to the announcement channel, without pinging.\n" +
          "Automated announcements and reminders ping the team role. Reminder toggles/offsets are configured with `/panel`.",
      },
      {
        name: "Other subcommands — fields",
        value: [
          "• `edit team` / `sync team` / `remove team`: tracked team ID shown by `/imleagues list`, or exact team name (if names repeat, use the ID). Omitting `sync team` refreshes all teams.",
          "• `edit` other fields: same formats as `/imleagues track`; `enabled` is `true` to enable or `false` to disable tracking.",
          "• `list`: no fields; shows tracked teams, game counts, sync status, and errors.",
          "• `results team`: tracked team ID or exact name. **Optional:** `days` = lookback whole number 1–730 (default `180`); `limit` = max matches shown 1–25 (default `10`). Shows record and newest-first W/L/T with scores.",
          "• `search`: `network` = network URL or ID; `query` = case-insensitive team name or team ID fragment; `start_date`/`end_date` = `YYYY-MM-DD` (defaults: 180 days ago to 365 days ahead).",
          "• `poll`: `minutes` = whole number 1–1440 (default `15`).",
        ].join("\n"),
      },
    );
}

function buildDetailEmbed(command: string): EmbedBuilder | null {
  switch (command) {
    case "match":
      return buildMatchEmbed();
    case "imleagues":
      return buildImleaguesEmbed();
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
          { name: "imleagues", value: "imleagues" },
          { name: "setnickname", value: "setnickname" },
          { name: "config", value: "config" },
          { name: "panel", value: "panel" },
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const command = interaction.options.getString("command");
    const embed = (command && buildDetailEmbed(command)) || buildOverviewEmbed();

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
