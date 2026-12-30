using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;

namespace DevDukaan.Api.Data;

public static class PostgresSetup
{
    public static void Ensure(AppDbContext db)
    {
        // EnsureCreated() does nothing on Supabase because the database already has tables
        // of its own, so check for one of ours and create the tables directly.
        var exists = db.Database
            .SqlQueryRaw<bool>("""SELECT to_regclass('public."RestaurantUsers"') IS NOT NULL AS "Value" """)
            .AsEnumerable()
            .Single();
        if (!exists)
        {
            db.GetService<IRelationalDatabaseCreator>().CreateTables();
        }

        db.Database.ExecuteSqlRaw(
            """
            CREATE TABLE IF NOT EXISTS public."RestaurantProducts" (
                "Id" uuid PRIMARY KEY,
                "OwnerId" uuid NOT NULL,
                "Name" varchar(120) NOT NULL,
                "Category" varchar(60) NOT NULL,
                "Price" numeric(12, 2) NOT NULL CHECK ("Price" > 0),
                "IsVegetarian" boolean NOT NULL,
                "IsActive" boolean NOT NULL,
                "CreatedAtUtc" timestamptz NOT NULL,
                "UpdatedAtUtc" timestamptz NOT NULL
            );
            ALTER TABLE public."RestaurantSettings"
                ADD COLUMN IF NOT EXISTS "TaxRate" numeric(5, 2) NOT NULL DEFAULT 5;
            CREATE INDEX IF NOT EXISTS "IX_RestaurantProducts_OwnerId"
                ON public."RestaurantProducts" ("OwnerId");
            CREATE TABLE IF NOT EXISTS public."RestaurantInventoryItems" (
                "Id" uuid PRIMARY KEY,
                "OwnerId" uuid NOT NULL,
                "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
                "ProductId" uuid NOT NULL REFERENCES public."RestaurantProducts" ("Id") ON DELETE RESTRICT,
                "Quantity" integer NOT NULL CHECK ("Quantity" >= 0),
                "IsAvailable" boolean NOT NULL,
                "UpdatedAtUtc" timestamptz NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantInventoryItems_OwnerId_BranchId_ProductId"
                ON public."RestaurantInventoryItems" ("OwnerId", "BranchId", "ProductId");
            CREATE TABLE IF NOT EXISTS public."RestaurantOrders" (
                "Id" uuid PRIMARY KEY,
                "OwnerId" uuid NOT NULL,
                "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
                "OrderNumber" varchar(40) NOT NULL,
                "OrderType" varchar(30) NOT NULL,
                "TableNumber" varchar(40),
                "PaymentMethod" varchar(30) NOT NULL,
                "Status" varchar(20) NOT NULL,
                "Subtotal" numeric(12, 2) NOT NULL,
                "TaxRate" numeric(5, 2) NOT NULL CHECK ("TaxRate" >= 0 AND "TaxRate" <= 100),
                "TaxAmount" numeric(12, 2) NOT NULL,
                "Total" numeric(12, 2) NOT NULL,
                "CreatedAtUtc" timestamptz NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_RestaurantOrders_OwnerId_BranchId_CreatedAtUtc"
                ON public."RestaurantOrders" ("OwnerId", "BranchId", "CreatedAtUtc");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantOrders_OwnerId_BranchId_OrderNumber"
                ON public."RestaurantOrders" ("OwnerId", "BranchId", "OrderNumber");
            CREATE TABLE IF NOT EXISTS public."RestaurantOrderItems" (
                "Id" uuid PRIMARY KEY,
                "OrderId" uuid NOT NULL REFERENCES public."RestaurantOrders" ("Id") ON DELETE CASCADE,
                "ProductId" uuid NOT NULL REFERENCES public."RestaurantProducts" ("Id") ON DELETE RESTRICT,
                "ProductName" varchar(120) NOT NULL,
                "UnitPrice" numeric(12, 2) NOT NULL,
                "Quantity" integer NOT NULL CHECK ("Quantity" > 0),
                "LineTotal" numeric(12, 2) NOT NULL
            );
            CREATE TABLE IF NOT EXISTS public."RestaurantIngredients" (
                "Id" uuid PRIMARY KEY,
                "OwnerId" uuid NOT NULL,
                "Name" varchar(120) NOT NULL,
                "Unit" varchar(10) NOT NULL,
                "CostPerUnit" numeric(12, 4) NOT NULL CHECK ("CostPerUnit" >= 0),
                "UpdatedAtUtc" timestamptz NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantIngredients_OwnerId_Name"
                ON public."RestaurantIngredients" ("OwnerId", "Name");
            CREATE TABLE IF NOT EXISTS public."RestaurantRecipeItems" (
                "Id" uuid PRIMARY KEY,
                "OwnerId" uuid NOT NULL,
                "ProductId" uuid NOT NULL REFERENCES public."RestaurantProducts" ("Id") ON DELETE CASCADE,
                "IngredientId" uuid NOT NULL REFERENCES public."RestaurantIngredients" ("Id") ON DELETE RESTRICT,
                "Quantity" numeric(12, 4) NOT NULL CHECK ("Quantity" > 0)
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantRecipeItems_ProductId_IngredientId"
                ON public."RestaurantRecipeItems" ("ProductId", "IngredientId");
            CREATE TABLE IF NOT EXISTS public."RestaurantProductCosts" (
                "ProductId" uuid PRIMARY KEY REFERENCES public."RestaurantProducts" ("Id") ON DELETE CASCADE,
                "OwnerId" uuid NOT NULL,
                "PackagingCost" numeric(12, 2) NOT NULL CHECK ("PackagingCost" >= 0)
            );
            """);

        // Supabase serves the public schema over its Data API. Row level security with no
        // policies blocks that route; this API connects as the table owner and is unaffected.
        foreach (var table in db.Model.GetEntityTypes().Select(type => type.GetTableName()).Distinct())
        {
#pragma warning disable EF1002 // table names come from the EF model, not from user input
            db.Database.ExecuteSqlRaw($"ALTER TABLE public.\"{table}\" ENABLE ROW LEVEL SECURITY;");
#pragma warning restore EF1002
        }
    }
}

public static class DbErrors
{
    public static bool IsUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is Microsoft.Data.Sqlite.SqliteException { SqliteErrorCode: 19 }
            or PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };
}

// PostgreSQL accepts only UTC DateTime values.
public class UtcDateTimeConverter : ValueConverter<DateTime, DateTime>
{
    public UtcDateTimeConverter() : base(
        value => value.Kind == DateTimeKind.Local ? value.ToUniversalTime() : DateTime.SpecifyKind(value, DateTimeKind.Utc),
        value => DateTime.SpecifyKind(value, DateTimeKind.Utc))
    {
    }
}
