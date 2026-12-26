import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import {
  CHUNKS_DIR,
  OBJECTS_DIR,
  ensureStorageDirs,
  resolveSafeChunkDir,
  resolveSafeObjectPath,
} from './storageStore.ts';

/**
 * OBJECT STORAGE ADAPTER.
 * Decouples binary media storage from database metadata documents.
 * Replace this local filesystem driver with a Supabase Storage driver without
 * changing upload handlers, permission checks, or database schemas.
 */
export interface ObjectStorageAdapter {
  readonly driverName: 'local-private-fs';
  putChunk(uploadId: string, chunkIndex: number, data: Buffer): void;
  assembleFromChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string
  ): Promise<{ sizeBytes: number; sha256: string; header: Buffer }>;
  cleanupChunks(uploadId: string): void;
  exists(storageKey: string): boolean;
  stat(storageKey: string): fs.Stats;
  createReadStream(storageKey: string, options?: { start?: number; end?: number }): fs.ReadStream;
  remove(storageKey: string): void;
  listObjectKeys(): string[];
}

export class LocalObjectStorage implements ObjectStorageAdapter {
  readonly driverName = 'local-private-fs' as const;

  constructor() {
    ensureStorageDirs();
  }

  putChunk(uploadId: string, chunkIndex: number, data: Buffer): void {
    const dir = resolveSafeChunkDir(uploadId);
    fs.mkdirSync(dir, { recursive: true });
    const chunkPath = path.resolve(dir, `${chunkIndex}.part`);
    if (!chunkPath.startsWith(dir + path.sep)) {
      throw new Error('Invalid chunk path.');
    }
    fs.writeFileSync(chunkPath, data);
  }

  async assembleFromChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string
  ): Promise<{ sizeBytes: number; sha256: string; header: Buffer }> {
    const chunkDir = resolveSafeChunkDir(uploadId);
    const finalPath = resolveSafeObjectPath(storageKey);

    const hash = crypto.createHash('sha256');
    let totalWritten = 0;
    let headerBuf = Buffer.alloc(0);

    const writeStream = fs.createWriteStream(finalPath);
    try {
      for (let i = 0; i < totalChunks; i += 1) {
        const chunkPath = path.resolve(chunkDir, `${i}.part`);
        if (!chunkPath.startsWith(chunkDir + path.sep)) {
          throw new Error('Invalid chunk path.');
        }
        const chunk = await fs.promises.readFile(chunkPath);
        if (headerBuf.length < 4096) {
          const needed = 4096 - headerBuf.length;
          headerBuf = Buffer.concat([headerBuf, chunk.subarray(0, needed)]);
        }
        hash.update(chunk);
        totalWritten += chunk.length;
        if (!writeStream.write(chunk)) {
          await once(writeStream, 'drain');
        }
      }
      await new Promise<void>((resolve, reject) => {
        writeStream.on('finish', () => resolve());
        writeStream.on('error', reject);
        writeStream.end();
      });
      return { sizeBytes: totalWritten, sha256: hash.digest('hex'), header: headerBuf };
    } catch (err) {
      writeStream.destroy();
      try {
        fs.rmSync(finalPath, { force: true });
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }

  cleanupChunks(uploadId: string): void {
    try {
      const chunkDir = resolveSafeChunkDir(uploadId);
      if (chunkDir.startsWith(CHUNKS_DIR + path.sep)) {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup error
    }
  }

  exists(storageKey: string): boolean {
    try {
      return fs.existsSync(resolveSafeObjectPath(storageKey));
    } catch {
      return false;
    }
  }

  stat(storageKey: string): fs.Stats {
    return fs.statSync(resolveSafeObjectPath(storageKey));
  }

  createReadStream(
    storageKey: string,
    options?: { start?: number; end?: number; highWaterMark?: number }
  ): fs.ReadStream {
    return fs.createReadStream(resolveSafeObjectPath(storageKey), {
      highWaterMark: 1024 * 1024, // 1 MB smooth read buffer for large HD/4K video streams
      ...options,
    });
  }

  remove(storageKey: string): void {
    try {
      fs.rmSync(resolveSafeObjectPath(storageKey), { force: true });
    } catch {
      // ignore missing file
    }
  }

  listObjectKeys(): string[] {
    ensureStorageDirs();
    try {
      return fs
        .readdirSync(OBJECTS_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }
}

export const objectStorage: ObjectStorageAdapter = new LocalObjectStorage();
