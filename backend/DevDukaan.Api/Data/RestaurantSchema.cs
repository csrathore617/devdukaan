using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Data;

// EnsureCreated() does not add tables to an existing database, so create them here.
public static class RestaurantSchema
{
    public static void Ensure(AppDbContext db)
    {
        db.Database.ExecuteSqlRaw(
            """
            CREATE TABLE IF NOT EXISTS "Branches" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_Branches" PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "Name" TEXT NOT NULL,
                "Address" TEXT NOT NULL,
                "IsActive" INTEGER NOT NULL,
                "CreatedAtUtc" TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Branches_OwnerId_Name" ON "Branches" ("OwnerId", "Name");
            CREATE TABLE IF NOT EXISTS "AuditEntries" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_AuditEntries" PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "BranchId" TEXT NULL,
                "Action" TEXT NOT NULL,
                "Details" TEXT NOT NULL,
                "CreatedAtUtc" TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_AuditEntries_OwnerId_CreatedAtUtc" ON "AuditEntries" ("OwnerId", "CreatedAtUtc");
            CREATE TABLE IF NOT EXISTS "RestaurantSettings" (
                "OwnerId" TEXT NOT NULL CONSTRAINT "PK_RestaurantSettings" PRIMARY KEY,
                "AiEnabled" INTEGER NOT NULL,
                "UpdatedAtUtc" TEXT NOT NULL
            );
            """);
    }
}
