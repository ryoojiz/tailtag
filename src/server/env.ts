import { z } from 'zod'

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    APP_URL: z.string().url().default('http://localhost:3000'),
    DATABASE_URL: z.string().min(1),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
    SIGNUP_PASSWORD_KEY: z.string().min(1),
    STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
    LOCAL_STORAGE_PATH: z.string().min(1).default('./.data/storage'),
    R2_ENDPOINT: z
      .string()
      .url()
      .default(
        'https://404b645308758a7b5d4d9c3408f5c8c1.r2.cloudflarestorage.com',
      ),
    R2_BUCKET: z.string().min(1).default('tailtag-prod'),
    R2_REGION: z.string().min(1).default('auto'),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.STORAGE_DRIVER !== 'r2') return

    if (!value.R2_BUCKET) {
      ctx.addIssue({
        code: 'custom',
        path: ['R2_BUCKET'],
        message: 'R2_BUCKET is required when STORAGE_DRIVER=r2',
      })
    }
    if (!value.R2_ACCESS_KEY_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['R2_ACCESS_KEY_ID'],
        message: 'R2_ACCESS_KEY_ID is required when STORAGE_DRIVER=r2',
      })
    }
    if (!value.R2_SECRET_ACCESS_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['R2_SECRET_ACCESS_KEY'],
        message: 'R2_SECRET_ACCESS_KEY is required when STORAGE_DRIVER=r2',
      })
    }
  })

export const env = schema.parse(process.env)
export type Env = typeof env
