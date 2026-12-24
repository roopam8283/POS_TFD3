import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const STORED_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.jpg$/i;

export type StoredPhotoNames = {
  storageName: string;
  thumbName: string;
};

export function createStoredPhotoNames(): StoredPhotoNames {
  const id = randomUUID();
  return {
    storageName: `${id}.jpg`,
    thumbName: `${id}-thumb.jpg`,
  };
}

export function resolveStoredPhotoPath(uploadDir: string, name: string): string {
  if (!STORED_NAME.test(name)) {
    throw new Error("Invalid stored photo name");
  }
  const root = path.resolve(uploadDir);
  const resolved = path.resolve(root, name);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (resolved !== root && !resolved.startsWith(prefix)) {
    throw new Error("Stored photo path escaped the upload directory");
  }
  return resolved;
}

export async function ensureUploadDir(uploadDir: string): Promise<void> {
  await mkdir(uploadDir, { recursive: true, mode: 0o700 });
}

export async function writeStoredPhoto(
  uploadDir: string,
  names: StoredPhotoNames,
  display: Buffer,
  thumb: Buffer,
): Promise<void> {
  await ensureUploadDir(uploadDir);
  await writeFile(resolveStoredPhotoPath(uploadDir, names.storageName), display, {
    mode: 0o600,
  });
  await writeFile(resolveStoredPhotoPath(uploadDir, names.thumbName), thumb, {
    mode: 0o600,
  });
}

export async function readStoredPhoto(
  uploadDir: string,
  name: string,
): Promise<Buffer> {
  return readFile(resolveStoredPhotoPath(uploadDir, name));
}

export async function deleteStoredPhoto(
  uploadDir: string,
  names: StoredPhotoNames,
): Promise<void> {
  await unlink(resolveStoredPhotoPath(uploadDir, names.storageName)).catch(
    () => undefined,
  );
  await unlink(resolveStoredPhotoPath(uploadDir, names.thumbName)).catch(
    () => undefined,
  );
}
