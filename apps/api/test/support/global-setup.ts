import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    adminDatabaseUrl: string;
  }
}

/** Satu container untuk semua file test; setiap file membuat database sendiri. */
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:18.7').start();
  project.provide('adminDatabaseUrl', container.getConnectionUri());
  return () => container.stop();
}
