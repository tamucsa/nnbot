import fs from "fs-extra";
import path from "path";
import { MatchAnnouncement } from "../types";

const DATA_DIR = path.join(__dirname, "../../data");
const STORE_PATH = path.join(DATA_DIR, "announcements.json");

function readAll(): MatchAnnouncement[] {
  fs.ensureDirSync(DATA_DIR);
  if (!fs.existsSync(STORE_PATH)) return [];

  try {
    const data = fs.readJsonSync(STORE_PATH);
    return Array.isArray(data) ? (data as MatchAnnouncement[]) : [];
  } catch (err) {
    console.error("Failed to read announcements store:", err);
    return [];
  }
}

function writeAll(announcements: MatchAnnouncement[]): void {
  fs.ensureDirSync(DATA_DIR);
  fs.writeJsonSync(STORE_PATH, announcements, { spaces: 2 });
}

export function listAnnouncements(): MatchAnnouncement[] {
  return readAll();
}

export function getAnnouncement(id: string): MatchAnnouncement | undefined {
  return readAll().find((announcement) => announcement.id === id);
}

export function createAnnouncement(
  announcement: MatchAnnouncement
): MatchAnnouncement {
  const all = readAll();
  all.push(announcement);
  writeAll(all);
  return announcement;
}

export function updateAnnouncement(
  id: string,
  partial: Partial<MatchAnnouncement>
): MatchAnnouncement | undefined {
  const all = readAll();
  const index = all.findIndex((announcement) => announcement.id === id);
  if (index === -1) return undefined;

  const updated = { ...all[index], ...partial };
  all[index] = updated;
  writeAll(all);
  return updated;
}

export function deleteAnnouncements(ids: string[]): number {
  if (ids.length === 0) return 0;
  const all = readAll();
  const idSet = new Set(ids);
  const next = all.filter((announcement) => !idSet.has(announcement.id));
  const removed = all.length - next.length;
  if (removed > 0) writeAll(next);
  return removed;
}
