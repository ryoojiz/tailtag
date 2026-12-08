import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { db, schema } from './db'
import { env } from './env'

export const auth = betterAuth({
  appName: 'Tailtag',
  baseURL: env.APP_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
  },
  user: {
    additionalFields: {
      globalRole: {
        type: 'string',
        required: false,
        defaultValue: 'member',
        input: false,
      },
      defaultCullMode: {
        type: 'string',
        required: false,
        defaultValue: 'stars',
        input: true,
      },
    },
  },
  trustedOrigins: [
    env.APP_URL,
    ...(process.env.TRUSTED_ORIGINS?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? []),
  ],
  plugins: [tanstackStartCookies()],
})
