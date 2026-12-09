import { describe, expect, test } from 'bun:test';

import { loadServerConfig } from './config';

describe('loadServerConfig — AUTH_DRIVER', () => {
  test('defaults to none: sign-in is opt-in', () => {
    expect(loadServerConfig({ DB_DRIVER: 'memory' }).authDriver).toBe('none');
  });

  test('dev is allowed outside production', () => {
    for (const appEnv of ['local', 'development']) {
      // Outside local, STORAGE_DRIVER=local would need a directory; memory keeps this test on auth.
      const env = { APP_ENV: appEnv, DB_DRIVER: 'memory', STORAGE_DRIVER: 'memory' };
      expect(loadServerConfig({ ...env, AUTH_DRIVER: 'dev' }).authDriver).toBe('dev');
    }
  });

  test('dev refuses to boot in production — anyone knowing an id could sign in as it', () => {
    expect(() =>
      loadServerConfig({ APP_ENV: 'production', DB_DRIVER: 'memory', AUTH_DRIVER: 'dev' }),
    ).toThrow('AUTH_DRIVER=dev must never run with APP_ENV=production');
  });
});

describe('loadServerConfig — STORAGE_DRIVER', () => {
  const base = { DB_DRIVER: 'memory' };

  test('defaults to a local directory, ./storage, when running locally', () => {
    const config = loadServerConfig(base);
    expect(config.storageDriver).toBe('local');
    expect(config.storageLocalDir).toBe('storage');
  });

  test('outside local the directory must be named: the default would sit in the build output', () => {
    expect(() => loadServerConfig({ ...base, APP_ENV: 'production' })).toThrow(
      'STORAGE_LOCAL_DIR is required',
    );
    const config = loadServerConfig({
      ...base,
      APP_ENV: 'production',
      STORAGE_LOCAL_DIR: '/var/lib/app/uploads',
    });
    expect(config.storageLocalDir).toBe('/var/lib/app/uploads');
  });

  test('s3 names every setting it is missing; region and endpoint are optional', () => {
    expect(() => loadServerConfig({ ...base, STORAGE_DRIVER: 's3', S3_BUCKET: 'b' })).toThrow(
      'S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY required when STORAGE_DRIVER=s3',
    );
    const config = loadServerConfig({
      ...base,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'b',
      S3_ACCESS_KEY_ID: 'k',
      S3_SECRET_ACCESS_KEY: 's',
      S3_REGION: '',
      S3_ENDPOINT: 'http://home.example.com:9000',
    });
    expect(config.s3).toEqual({
      bucket: 'b',
      accessKeyId: 'k',
      secretAccessKey: 's',
      endpoint: 'http://home.example.com:9000',
    });
  });

  test('gdrive names every setting it is missing', () => {
    expect(() =>
      loadServerConfig({ ...base, STORAGE_DRIVER: 'gdrive', GDRIVE_CLIENT_ID: 'c' }),
    ).toThrow(
      'GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN, GDRIVE_FOLDER_ID required when STORAGE_DRIVER=gdrive',
    );
  });

  test('sftp names every setting it is missing; the port defaults to 22', () => {
    expect(() => loadServerConfig({ ...base, STORAGE_DRIVER: 'sftp', SFTP_HOST: 'h' })).toThrow(
      'SFTP_USERNAME, SFTP_PRIVATE_KEY_PATH, SFTP_HOST_FINGERPRINT, SFTP_DIRECTORY required when STORAGE_DRIVER=sftp',
    );
    const sftp = {
      ...base,
      STORAGE_DRIVER: 'sftp',
      SFTP_HOST: 'home.example.com',
      SFTP_USERNAME: 'uploader',
      SFTP_PRIVATE_KEY_PATH: '/etc/app/sftp_key',
      SFTP_HOST_FINGERPRINT: `SHA256:${'a'.repeat(43)}`,
      SFTP_DIRECTORY: '/srv/uploads',
    };
    expect(loadServerConfig(sftp).sftp).toEqual({
      host: 'home.example.com',
      port: 22,
      username: 'uploader',
      privateKeyPath: '/etc/app/sftp_key',
      hostFingerprint: `SHA256:${'a'.repeat(43)}`,
      directory: '/srv/uploads',
    });
    // The fingerprint is how the server knows it talks to the right machine: no other form passes.
    expect(() => loadServerConfig({ ...sftp, SFTP_HOST_FINGERPRINT: 'aa:bb:cc' })).toThrow();
    expect(() => loadServerConfig({ ...sftp, SFTP_DIRECTORY: 'uploads' })).toThrow();
  });

  test('the upload limit defaults to 10 MiB and cannot pass what the server can read', () => {
    expect(loadServerConfig(base).uploadMaxBytes).toBe(10 * 1024 * 1024);
    expect(() => loadServerConfig({ ...base, UPLOAD_MAX_BYTES: String(1024 ** 3) })).toThrow();
  });

  test('CDN_BASE_URL must be a URL when set, and blank means unset', () => {
    expect(loadServerConfig({ ...base, CDN_BASE_URL: '' }).cdnBaseUrl).toBeUndefined();
    expect(() => loadServerConfig({ ...base, CDN_BASE_URL: 'cdn.example.com' })).toThrow();
  });
});

describe('loadServerConfig — Hydra', () => {
  test('optional: without it the pages work on their own', () => {
    const config = loadServerConfig({ DB_DRIVER: 'memory', HYDRA_PUBLIC_URL: '' });
    expect(config.hydraPublicUrl).toBeUndefined();
    expect(config.hydraAdminUrl).toBeUndefined();
  });

  test('the public and admin URLs come together or not at all', () => {
    const both = loadServerConfig({
      DB_DRIVER: 'memory',
      HYDRA_PUBLIC_URL: 'http://localhost:4444',
      HYDRA_ADMIN_URL: 'http://localhost:4445',
    });
    expect(both.hydraPublicUrl).toBe('http://localhost:4444');
    expect(() =>
      loadServerConfig({ DB_DRIVER: 'memory', HYDRA_PUBLIC_URL: 'http://localhost:4444' }),
    ).toThrow('HYDRA_PUBLIC_URL and HYDRA_ADMIN_URL are set together or not at all');
  });
});

describe('loadServerConfig — PUBLIC_URL', () => {
  const hydra = {
    DB_DRIVER: 'memory',
    HYDRA_PUBLIC_URL: 'http://hydra.test',
    HYDRA_ADMIN_URL: 'http://hydra.test:4445',
  };

  test('locally it defaults to localhost on the server’s port', () => {
    expect(loadServerConfig({ DB_DRIVER: 'memory', PORT: '3100' }).publicUrl).toBe(
      'http://localhost:3100',
    );
  });

  test('with Hydra outside local it is required: services get absolute picture addresses', () => {
    const deployed = { ...hydra, APP_ENV: 'development', STORAGE_LOCAL_DIR: '/data' };
    expect(() => loadServerConfig(deployed)).toThrow(
      'PUBLIC_URL is required with Hydra outside APP_ENV=local',
    );
    expect(
      loadServerConfig({ ...deployed, PUBLIC_URL: 'https://auth.dev.hwahee.com' }).publicUrl,
    ).toBe('https://auth.dev.hwahee.com');
  });

  test('without Hydra outside local it may stay unset', () => {
    const config = loadServerConfig({
      DB_DRIVER: 'memory',
      APP_ENV: 'development',
      STORAGE_LOCAL_DIR: '/data',
    });
    expect(config.publicUrl).toBeUndefined();
  });
});
