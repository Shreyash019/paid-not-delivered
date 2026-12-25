import { z } from 'zod';

const envSchema = z.object({
  FAKE_PROVIDER_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  FAKE_PROVIDER_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  PROVIDER_API_KEY: z.string().min(1),
  PROVIDER_WEBHOOK_SECRET: z.string().min(1),
  PROVIDER_WEBHOOK_URL: z.url({ protocol: /^https?$/ }),
});

export type Env = z.infer<typeof envSchema>;

/** Injection token for the settings. */
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment. ${problems}`);
  }
  return result.data;
}
