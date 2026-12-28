import { Events, Client } from "discord.js";
import { restoreOpenAnnouncements } from "../services/matchAnnouncementService";

export default {
  name: Events.ClientReady,
  once: true,
  execute(client: Client) {
    console.log(`✅ Logged in as ${client.user?.tag}`);
    console.log(`📡 Serving ${client.guilds.cache.size} guild(s)`);
    restoreOpenAnnouncements(client);
  },
};