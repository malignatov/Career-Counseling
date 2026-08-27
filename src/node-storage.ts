import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";
import type { Storage } from "./storage.ts";

export class NodeStorage implements Storage {
  private root: string;
  /** In-flight write per target path — concurrent writes to one file queue
   * behind each other instead of interleaving. */
  private writing = new Map<string, Promise<void>>();
  private seq = 0;

  constructor(root: string) {
    this.root = root;
  }

  private full(path: string): string {
    return join(this.root, path);
  }

  async read(path: string): Promise<string | null> {
    try {
      return await fs.readFile(this.full(path), "utf8");
    } catch {
      return null;
    }
  }

  async write(path: string, data: string): Promise<void> {
    // Two rules make a torn file impossible: writes to the same target are
    // SERIALIZED (unawaited progress saves fire in bursts — the atomic-card
    // path records question and answer back to back), and each write lands
    // ATOMICALLY (write beside, then rename) so a crash mid-write leaves the
    // previous good file, never a hybrid. Found the hard way: two racing
    // fs.writeFile calls interleaved truncate-and-write and left a session
    // file with one document's body and another's tail.
    const target = this.full(path);
    const prev = this.writing.get(target) ?? Promise.resolve();
    const job = prev.catch(() => {}).then(async () => {
      await fs.mkdir(dirname(target), { recursive: true });
      const tmp = `${target}.${process.pid}.${++this.seq}.tmp`;
      await fs.writeFile(tmp, data);
      await fs.rename(tmp, target);
    });
    this.writing.set(target, job);
    try {
      await job;
    } finally {
      if (this.writing.get(target) === job) this.writing.delete(target);
    }
  }

  async remove(path: string): Promise<void> {
    await fs.rm(this.full(path), { force: true });
  }

  async list(path: string): Promise<string[]> {
    try {
      return await fs.readdir(this.full(path));
    } catch {
      return [];
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await fs.access(this.full(path));
      return true;
    } catch {
      return false;
    }
  }
}

/** The default artifacts root, same env override as before. */
export function defaultStorage(): NodeStorage {
  return new NodeStorage(process.env.CC_ARTIFACTS_DIR ?? "artifacts");
}
