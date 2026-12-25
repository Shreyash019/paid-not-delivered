import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  PROVIDER_API_URL: z.url({ protocol: /^https?$/ }),
  PROVIDER_API_KEY: z.string().min(1),
  PROVIDER_WEBHOOK_SECRET: z.string().min(1),
  ADMIN_API_KEY: z.string().min(1),
  /** How often the worker compares payments, orders and access. */
  RECONCILE_EVERY_SECONDS: z.coerce.number().int().min(1).default(300),
  /** A mismatch younger than this may still fix itself, so leave it alone. */
  RECONCILE_WAITING_SECONDS: z.coerce.number().int().min(0).default(300),
  /** Turns on the /v1/demo endpoints. */
  DEMO_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** The waiting period for demo orders, short enough to watch. */
  DEMO_WAITING_SECONDS: z.coerce.number().int().min(0).default(5),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

export type Env = z.infer<typeof envSchema>;

/** Stops the process early, with the variable name, if a setting is wrong. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Names and reasons only. Values can contain passwords.
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment. ${problems}`);
  }
  return result.data;
}
