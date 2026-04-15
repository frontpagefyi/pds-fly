import cron from "node-cron";
import { execa } from "execa";

type ScheduleBackupConfig = {
  s3Endpoint: string;
  s3Bucket: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  password: string;
  path: string;
  schedule?: string;
};

export function readBackupEnv() {
  const s3Endpoint = process.env.PDS_BACKUP_S3_ENDPOINT;
  const s3Bucket = process.env.PDS_BACKUP_S3_BUCKET;
  const s3AccessKeyId = process.env.PDS_BACKUP_S3_ACCESS_KEY_ID;
  const s3SecretAccessKey = process.env.PDS_BACKUP_S3_SECRET_ACCESS_KEY;
  const password = process.env.PDS_BACKUP_PASSWORD;

  if (
    !s3Endpoint ||
    !s3Bucket ||
    !s3AccessKeyId ||
    !s3SecretAccessKey ||
    !password
  ) {
    throw new Error("Missing backup configuration in environment variables.");
  }

  return {
    s3Endpoint,
    s3Bucket,
    s3AccessKeyId,
    s3SecretAccessKey,
    password,
  };
}

export function scheduleBackup(cfg: ScheduleBackupConfig) {
  const schedule = cfg.schedule || "0 2 * * *"; // Default to every day at 2am
  console.log(`Scheduling backup with cron schedule: ${schedule}`);
  let controller = new AbortController();
  cron.schedule(schedule, async () => {
    controller.abort();
    controller = new AbortController();
    console.log("Starting backup...");
    try {
      const result = await backup({
        path: cfg.path,
        s3Endpoint: cfg.s3Endpoint,
        s3Bucket: cfg.s3Bucket,
        s3accessKeyId: cfg.s3AccessKeyId,
        s3secretAccessKey: cfg.s3SecretAccessKey,
        password: cfg.password,
        signal: controller.signal,
      });
      console.log("Backup completed successfully.");
    } catch (err) {
      console.error("Backup failed:", err);
    }
  });
}

type BackupOptions = {
  path: string;
  s3Endpoint: string;
  s3Bucket: string;
  s3accessKeyId: string;
  s3secretAccessKey: string;
  password: string;
  signal?: AbortSignal;
};

async function backup(opts: BackupOptions) {
  const env = {
    AWS_ACCESS_KEY_ID: opts.s3accessKeyId,
    AWS_SECRET_ACCESS_KEY: opts.s3secretAccessKey,
    RESTIC_PASSWORD: opts.password,
  };

  const repo = `s3:${opts.s3Endpoint}/${opts.s3Bucket}`;

  const result = await execa({
    env,
    extendEnv: false,
    cancelSignal: opts.signal,
    stdin: "ignore",
  })`restic --json -r ${repo} backup ${opts.path}`;

  if (result.exitCode === 0)
    return result.stdout
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter(Boolean);

  if (result.exitCode === 1) {
    throw new Error("Backup failed. No snapshot was created.", {
      cause: result.stderr,
    });
  }

  if (result.exitCode === 3) {
    throw new Error("Backup failed. Incomplete snapshot created.", {
      cause: result.stderr,
    });
  }

  throw new Error(`Backup failed with exit code ${result.exitCode}.`, {
    cause: result.stderr,
  });
}
