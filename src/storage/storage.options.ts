import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  InMemoryDisk,
  S3Disk,
  type StorageModuleOptions,
} from '@nestjs/storage';

/** Disk holding technical source documents (SE-04). */
export const SOURCE_DISK = 'technical-sources';
/**
 * Disk that signs upload URLs. Same as SOURCE_DISK unless STORAGE_PUBLIC_ENDPOINT is set: then the
 * URLs name the host clients can reach (http://localhost:9000) while the API talks to another one
 * (http://minio:9000 inside docker compose). Signing needs no connection.
 */
export const SOURCE_SIGNER_DISK = 'technical-sources-signer';

/**
 * Files live in an S3-compatible bucket: Cloudflare R2 in shared environments, MinIO in local
 * development (docker compose up -d minio). Without STORAGE_BUCKET outside production, files are
 * kept in memory and lost on restart, and upload URLs cannot be issued.
 */
export function storageOptions(config: ConfigService): StorageModuleOptions {
  const bucket = config.get<string>('STORAGE_BUCKET');
  if (!bucket) {
    new Logger('Storage').warn(
      'STORAGE_BUCKET is not set: technical source files are kept in memory (docker compose up -d minio for local storage)',
    );
    const memory = new InMemoryDisk();
    return {
      default: SOURCE_DISK,
      disks: { [SOURCE_DISK]: memory, [SOURCE_SIGNER_DISK]: memory },
    };
  }

  const s3 = (endpoint: string) =>
    new S3Disk({
      bucket,
      endpoint,
      region: config.get<string>('STORAGE_REGION') ?? 'auto',
      // R2 and MinIO both accept path-style URLs (endpoint/bucket/key); MinIO needs them.
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.getOrThrow<string>('STORAGE_ACCESS_KEY'),
        secretAccessKey: config.getOrThrow<string>('STORAGE_SECRET_KEY'),
      },
    });
  const endpoint = config.getOrThrow<string>('STORAGE_ENDPOINT');
  const disk = s3(endpoint);
  const publicEndpoint = config.get<string>('STORAGE_PUBLIC_ENDPOINT');
  return {
    default: SOURCE_DISK,
    disks: {
      [SOURCE_DISK]: disk,
      [SOURCE_SIGNER_DISK]:
        publicEndpoint && publicEndpoint !== endpoint
          ? s3(publicEndpoint)
          : disk,
    },
  };
}
