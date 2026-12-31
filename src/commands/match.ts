import {
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextChannel,
} from "discord.js";
import {
  cancelAnnouncement,
  closeAnnouncement,
  postMatchAnnouncement,
  removeAnnouncementRecords,
  rescheduleAnnouncement,
} from "../services/matchAnnouncementService";
import { getAnnouncement, listAnnouncements } from "../services/announcementStore";
import { discordTimestamp, parseDateTime, parseDurationMs } from "../utils/time";

const DEFAULT_CLOSE_DURATION = "24h";
const ADMIN_ONLY_SUBCOMMANDS = new Set(["list", "clear", "close", "cancel"]);

async function handleList(interaction: ChatInputCommandInteraction): Promise<void> {
  const status = interaction.options.getString("status") ?? "all";
  const all = listAnnouncements()
    .filter((announcement) => announcement.guildId === interaction.guildId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const filtered = status === "all" ? all : all.filter((a) => a.status === status);

  if (filtered.length === 0) {
    await interaction.reply({
      content: "No match announcements found.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const shown = filtered.slice(0, 15);
  const embed = new EmbedBuilder()
    .setTitle("📋 Match Announcements")
    .setColor(0x5865f2)
    .setDescription(
      `Showing ${shown.length} of ${filtered.length} announcement(s).`
    );

  for (const announcement of shown) {
    const closeDate = new Date(announcement.closesAt);
    const results = announcement.results
      ? `✅ ${announcement.results.available.length} · ❌ ${announcement.results.unavailable.length} · ❓ ${announcement.results.maybe.length}`
      : "Not collected";
    embed.addFields({
      name: `${announcement.teamName} vs ${announcement.opponent} — ${announcement.status}`,
      value: `ID: \`${announcement.id}\`\nRSVP closes: ${discordTimestamp(
        closeDate,
        "R"
      )}\nResults: ${results}`,
    });
  }

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleClear(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const status = interaction.options.getString("status") ?? "finished";
  const all = listAnnouncements().filter(
    (announcement) => announcement.guildId === interaction.guildId
  );
  const openCount = all.filter((announcement) => announcement.status === "open").length;
  const targets =
    status === "finished"
      ? all.filter(
          (announcement) =>
            announcement.status === "closed" || announcement.status === "cancelled"
        )
      : all.filter((announcement) => announcement.status === status);

  if (targets.length === 0) {
    await interaction.editReply({
      content:
        `No ${status === "finished" ? "closed or cancelled" : status} announcement records to clear.` +
        (openCount > 0 ? ` ${openCount} open announcement(s) preserved.` : ""),
    });
    return;
  }

  const closedCount = targets.filter((a) => a.status === "closed").length;
  const cancelledCount = targets.filter((a) => a.status === "cancelled").length;
  const removed = removeAnnouncementRecords(targets.map((a) => a.id));

  const removedParts = [
    closedCount > 0 ? `${closedCount} closed` : undefined,
    cancelledCount > 0 ? `${cancelledCount} cancelled` : undefined,
  ].filter((part): part is string => Boolean(part));

  const lines = [
    `🧹 Cleared **${removed}** announcement record(s)${removedParts.length ? ` (${removedParts.join(", ")})` : ""}.`,
  ];
  if (openCount > 0) {
    lines.push(`• ${openCount} open announcement(s) were preserved.`);
  }
  lines.push("• Stored records and their timers were removed; Discord messages were left in place.");

  await interaction.editReply({ content: lines.join("\n") });
}

async function handleClose(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const id = interaction.options.getString("id", true).trim();
  const existing = getAnnouncement(id);
  if (!existing || existing.guildId !== interaction.guildId) {
    await interaction.editReply({ content: "❌ Announcement not found in this server." });
    return;
  }
  if (existing.status !== "open") {
    await interaction.editReply({
      content: `❌ Announcement is already **${existing.status}**.`,
    });
    return;
  }

  const client = interaction.client as Client;
  const updated = await closeAnnouncement(client, id);
  rescheduleAnnouncement(client, id);

  if (!updated) {
    await interaction.editReply({ content: "❌ Announcement record no longer exists." });
    return;
  }
  if (!updated.results) {
    await interaction.editReply({
      content: `⚠️ Announcement closed, but results could not be read${
        updated.closeError ? `: ${updated.closeError}` : "."
      }`,
    });
    return;
  }

  const results = updated.results;
  await interaction.editReply({
    content: `✅ Closed announcement \`${id}\`.\n✅ Available (${results.available.length}) · ❌ Unavailable (${results.unavailable.length}) · ❓ Maybe (${results.maybe.length})`,
  });
}

async function handleCancel(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const id = interaction.options.getString("id", true).trim();
  const existing = getAnnouncement(id);
  if (!existing || existing.guildId !== interaction.guildId) {
    await interaction.editReply({ content: "❌ Announcement not found in this server." });
    return;
  }
  if (existing.status === "cancelled") {
    await interaction.editReply({ content: "❌ Announcement is already cancelled." });
    return;
  }

  const updated = await cancelAnnouncement(interaction.client as Client, id);
  if (!updated) {
    await interaction.editReply({ content: "❌ Announcement record no longer exists." });
    return;
  }

  await interaction.editReply({
    content: `🗑️ Cancelled announcement \`${id}\`, stopped its timers, and removed its message.`,
  });
}

export default {
  data: new SlashCommandBuilder()
    .setName("match")
    .setDescription("Manage intramural match announcements")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((sub) =>
      sub
        .setName("announce")
        .setDescription("Post a match announcement and start collecting RSVPs")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Your team name")
            .setRequired(true)
            .setMaxLength(100)
        )
        .addStringOption((o) =>
          o
            .setName("opponent")
            .setDescription("Opponent team name")
            .setRequired(true)
            .setMaxLength(100)
        )
        .addStringOption((o) =>
          o
            .setName("match_time")
            .setDescription(
              "Match date/time (ISO 8601 or YYYY-MM-DD HH:mm, server local time)"
            )
            .setRequired(true)
        )
        .addStringOption((o) =>
          o
            .setName("closes_in")
            .setDescription(
              "Close RSVPs after a duration, e.g. 90m, 24h, 2d (default: 24h)"
            )
            .setRequired(false)
        )
        .addStringOption((o) =>
          o
            .setName("closes_at")
            .setDescription(
              "Close RSVPs at a date/time (ISO 8601 or YYYY-MM-DD HH:mm, server local time)"
            )
            .setRequired(false)
        )
        .addStringOption((o) =>
          o.setName("sport").setDescription("Sport").setRequired(false).setMaxLength(100)
        )
        .addStringOption((o) =>
          o
            .setName("location")
            .setDescription("Location or field")
            .setRequired(false)
            .setMaxLength(100)
        )
        .addRoleOption((o) =>
          o
            .setName("ping_role")
            .setDescription("Role to ping on reminders (overrides the configured role)")
            .setRequired(false)
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Channel to post in (defaults to the current channel)")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("List match announcements in this server")
        .addStringOption((o) =>
          o
            .setName("status")
            .setDescription("Filter by announcement status")
            .setRequired(false)
            .addChoices(
              { name: "All", value: "all" },
              { name: "Open", value: "open" },
              { name: "Closed", value: "closed" },
              { name: "Cancelled", value: "cancelled" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("clear")
        .setDescription("Clear stored finished announcement records from /match list")
        .addStringOption((o) =>
          o
            .setName("status")
            .setDescription("Which records to remove (default: Closed and cancelled)")
            .setRequired(false)
            .addChoices(
              { name: "Closed and cancelled", value: "finished" },
              { name: "Closed", value: "closed" },
              { name: "Cancelled", value: "cancelled" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("close")
        .setDescription("Immediately collect reactions and close an announcement")
        .addStringOption((o) =>
          o
            .setName("id")
            .setDescription("Announcement/message ID")
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("Cancel an announcement, stop its timers, and delete its message")
        .addStringOption((o) =>
          o
            .setName("id")
            .setDescription("Announcement/message ID")
            .setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guildId || !interaction.guild) {
      return interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const subcommand = interaction.options.getSubcommand();

    if (ADMIN_ONLY_SUBCOMMANDS.has(subcommand)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return interaction.reply({
          content:
            "❌ You need the **Administrator** permission to use that subcommand.",
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    if (subcommand === "list") return handleList(interaction);
    if (subcommand === "clear") return handleClear(interaction);
    if (subcommand === "close") return handleClose(interaction);
    if (subcommand === "cancel") return handleCancel(interaction);
    if (subcommand !== "announce") return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const fail = (content: string) => interaction.editReply({ content });

    const team = interaction.options.getString("team", true).trim();
    const opponent = interaction.options.getString("opponent", true).trim();
    if (!team) return fail("❌ Team name cannot be empty.");
    if (!opponent) return fail("❌ Opponent name cannot be empty.");

    const matchTimeRaw = interaction.options.getString("match_time", true);
    const matchTime = parseDateTime(matchTimeRaw);
    if (!matchTime) {
      return fail(
        "❌ Invalid `match_time`. Use ISO 8601 or `YYYY-MM-DD HH:mm` (server local time)."
      );
    }
    if (matchTime.getTime() <= Date.now()) {
      return fail("❌ `match_time` must be in the future.");
    }

    const closesInRaw = interaction.options.getString("closes_in");
    const closesAtRaw = interaction.options.getString("closes_at");
    if (closesInRaw && closesAtRaw) {
      return fail("❌ Provide either `closes_in` or `closes_at`, not both.");
    }

    let closesAt: Date;
    if (closesAtRaw) {
      const parsed = parseDateTime(closesAtRaw);
      if (!parsed) {
        return fail(
          "❌ Invalid `closes_at`. Use ISO 8601 or `YYYY-MM-DD HH:mm` (server local time)."
        );
      }
      closesAt = parsed;
    } else {
      const durationRaw = closesInRaw ?? DEFAULT_CLOSE_DURATION;
      const durationMs = parseDurationMs(durationRaw);
      if (!durationMs) {
        return fail(
          "❌ Invalid `closes_in`. Use a duration with units, e.g. `90m`, `24h`, or `2d`."
        );
      }
      closesAt = new Date(Date.now() + durationMs);
    }

    if (closesAt.getTime() <= Date.now()) {
      return fail("❌ RSVP close time must be in the future.");
    }
    if (closesAt.getTime() > matchTime.getTime()) {
      return fail("❌ RSVP close time must be before the match time.");
    }

    const selectedChannel = interaction.options.getChannel("channel");
    const targetChannel = selectedChannel ?? interaction.channel;
    if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
      return fail("❌ Please choose a text channel for the announcement.");
    }
    const channel = targetChannel as TextChannel;

    const me = interaction.guild.members.me;
    if (me) {
      const permissions = channel.permissionsFor(me);
      const required = [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AddReactions,
        PermissionFlagsBits.ReadMessageHistory,
      ];
      if (!permissions?.has(required)) {
        return fail(
          "❌ I need Send Messages, Embed Links, Add Reactions, and Read Message History permissions in that channel."
        );
      }
    }

    const pingRole = interaction.options.getRole("ping_role");

    try {
      const announcement = await postMatchAnnouncement({
        client: interaction.client as Client,
        guildId: interaction.guildId,
        channel,
        teamName: team.slice(0, 100),
        opponent: opponent.slice(0, 100),
        matchTime,
        closesAt,
        sport: interaction.options.getString("sport")?.trim() || undefined,
        location: interaction.options.getString("location")?.trim() || undefined,
        pingRoleId: pingRole?.id,
        source: "manual",
        createdBy: interaction.user.id,
      });

      const link = `https://discord.com/channels/${interaction.guildId}/${channel.id}/${announcement.messageId}`;
      return interaction.editReply({
        content: `✅ Match announcement posted: ${link}\n⏰ RSVPs close ${discordTimestamp(
          closesAt,
          "F"
        )} (${discordTimestamp(closesAt, "R")}).\n📋 ID: \`${announcement.id}\``,
      });
    } catch (err) {
      console.error("Failed to post match announcement:", err);
      const message = err instanceof Error ? err.message : String(err);
      return fail(`❌ Failed to post announcement: ${message}`);
    }
  },
};
