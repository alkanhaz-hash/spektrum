import { PassThrough, Readable } from "node:stream";
import { S3Client, DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { adminBucket } from "./firebase-admin";

export type AudioStorageProvider = "firebase" | "r2";
export type AudioStorageRange = { start: number; end: number } | null;
export type AudioObjectStore = {
  provider: AudioStorageProvider;
  upload(key: string, source: Readable, contentType: string): Promise<void>;
  read(key: string, range?: AudioStorageRange): Readable;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
  prefixExists(prefix: string): Promise<boolean>;
};

export function createFirebaseAudioStore(bucketProvider: typeof adminBucket = adminBucket): AudioObjectStore {
  return {
    provider: "firebase",
    async upload(key, source, contentType) {
      await new Promise<void>((resolve, reject) => {
        const destination = bucketProvider().file(key).createWriteStream({
          resumable: false,
          metadata: { contentType, cacheControl: "private, no-store" },
        });
        source.once("error", reject);
        destination.once("error", reject);
        destination.once("finish", resolve);
        source.pipe(destination);
      });
    },
    read(key, range) {
      return bucketProvider().file(key).createReadStream(range ? { start: range.start, end: range.end } : {});
    },
    async delete(key) {
      await bucketProvider().file(key).delete({ ignoreNotFound: true });
    },
    async deletePrefix(prefix) {
      const [files] = await bucketProvider().getFiles({ prefix });
      await Promise.all(files.map(file => file.delete({ ignoreNotFound: true })));
      return files.length;
    },
    async prefixExists(prefix) {
      const [files] = await bucketProvider().getFiles({ prefix, maxResults: 1 });
      return files.length > 0;
    },
  };
}

type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };
function readR2Config(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET_NAME?.trim();
  if (!accountId && !accessKeyId && !secretAccessKey && !bucket) return null;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 ses depolaması eksik yapılandırılmış; dört R2 ayarının tamamı gereklidir.");
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export function createR2AudioStore(env: NodeJS.ProcessEnv = process.env): AudioObjectStore | null {
  const config = readR2Config(env);
  if (!config) return null;
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
  });

  return {
    provider: "r2",
    async upload(key, source, contentType) {
      const upload = new Upload({
        client,
        params: { Bucket: config.bucket, Key: key, Body: source, ContentType: contentType, CacheControl: "private, no-store" },
        queueSize: 2,
        partSize: 5 * 1024 * 1024,
        leavePartsOnError: false,
      });
      await upload.done();
    },
    read(key, range) {
      const output = new PassThrough();
      const rangeHeader = range ? `bytes=${range.start}-${range.end}` : undefined;
      void client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key, ...(rangeHeader ? { Range: rangeHeader } : {}) }))
        .then(response => {
          const body = response.Body as (Readable & { pipe?: unknown }) | undefined;
          if (!body || typeof body.pipe !== "function") throw new Error("R2 returned no readable audio stream");
          body.pipe(output);
        })
        .catch(error => output.destroy(error instanceof Error ? error : new Error("R2 read failed")));
      return output;
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
    },
    async deletePrefix(prefix) {
      let continuationToken: string | undefined;
      let deleted = 0;
      do {
        const listed = await client.send(new ListObjectsV2Command({
          Bucket: config.bucket, Prefix: prefix, ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
        }));
        const objects = (listed.Contents ?? []).flatMap(item => item.Key ? [{ Key: item.Key }] : []);
        if (objects.length) {
          const deletedObjects = await client.send(new DeleteObjectsCommand({ Bucket: config.bucket, Delete: { Objects: objects, Quiet: true } }));
          if (deletedObjects.Errors?.length) {
            throw new Error(`R2 failed to delete ${deletedObjects.Errors.length} chapter audio object(s).`);
          }
          deleted += objects.length;
        }
        continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
      } while (continuationToken);
      return deleted;
    },
    async prefixExists(prefix) {
      const listed = await client.send(new ListObjectsV2Command({ Bucket: config.bucket, Prefix: prefix, MaxKeys: 1 }));
      return (listed.Contents?.length ?? 0) > 0;
    },
  };
}

export async function deleteR2AudioPrefixIfConfigured(prefix: string): Promise<number> {
  const store = createR2AudioStore();
  return store ? store.deletePrefix(prefix) : 0;
}

export async function r2AudioPrefixExistsIfConfigured(prefix: string): Promise<boolean> {
  const store = createR2AudioStore();
  return store ? store.prefixExists(prefix) : false;
}

export async function deleteR2AudioObject(key: string): Promise<void> {
  const store = createR2AudioStore();
  if (!store) throw new Error("R2 ses depolaması yapılandırılmadığı için dosya silinemedi.");
  await store.delete(key);
}
