import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";

describe("test branch", () => {
  it("has every migration in prisma/migrations applied", async () => {
    const folders = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const applied = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name
    `;
    expect(applied.map((m) => m.migration_name)).toEqual(folders);
  });
});
