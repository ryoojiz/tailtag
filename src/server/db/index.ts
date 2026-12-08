import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '../env'
import * as schema from './schema'

function createDatabase() {
  const sql = postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === 'production' ? 20 : 10,
    idle_timeout: 20,
    connect_timeout: 10,
  })

  return {
    sql,
    db: drizzle(sql, { schema }),
  }
}

type DatabaseClient = ReturnType<typeof createDatabase>

const globalForDb = globalThis as unknown as {
  __tailtagDb?: DatabaseClient
}

const client = globalForDb.__tailtagDb ?? createDatabase()

if (env.NODE_ENV !== 'production') {
  globalForDb.__tailtagDb = client
}

export const db = client.db
export const sqlClient = client.sql
export { schema }
