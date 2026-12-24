import fs from "fs";
import path from "path";
import { Command } from "../types";

const MODULE_EXTENSIONS = [".ts", ".js"];
const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

function isIgnoredName(name: string): boolean {
  return name.startsWith(".") || IGNORED_NAMES.has(name);
}

function isDirectory(targetPath: string): boolean {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Recursively finds module files under a root directory.
 * Non-directory entries are never treated as folders, and hidden / OS metadata
 * files (e.g. .DS_Store) are ignored at every level.
 */
export function findModuleFiles(rootDir: string): string[] {
  const results: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir)) {
      if (isIgnoredName(entry)) continue;

      const fullPath = path.join(dir, entry);
      if (isDirectory(fullPath)) {
        walk(fullPath);
        continue;
      }

      if (MODULE_EXTENSIONS.some((ext) => entry.endsWith(ext))) {
        results.push(fullPath);
      }
    }
  };

  walk(path.resolve(rootDir));
  return results.sort();
}

export function loadCommands(rootDir: string): Command[] {
  const commands: Command[] = [];

  for (const file of findModuleFiles(rootDir)) {
    const command = require(file).default as Partial<Command> | undefined;
    if (command?.data && typeof command.execute === "function") {
      commands.push(command as Command);
    }
  }

  return commands;
}
