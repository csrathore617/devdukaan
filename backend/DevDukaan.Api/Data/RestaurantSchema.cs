using System.Data;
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
                "TaxRate" TEXT NOT NULL DEFAULT '5',
                "UpdatedAtUtc" TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS "RestaurantProducts" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_RestaurantProducts" PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "Name" TEXT NOT NULL,
                "Category" TEXT NOT NULL,
                "Price" TEXT NOT NULL,
                "IsVegetarian" INTEGER NOT NULL,
                "IsActive" INTEGER NOT NULL,
                "CreatedAtUtc" TEXT NOT NULL,
                "UpdatedAtUtc" TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_RestaurantProducts_OwnerId"
                ON "RestaurantProducts" ("OwnerId");
            CREATE TABLE IF NOT EXISTS "RestaurantInventoryItems" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_RestaurantInventoryItems" PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "BranchId" TEXT NOT NULL,
                "ProductId" TEXT NOT NULL,
                "Quantity" INTEGER NOT NULL CHECK ("Quantity" >= 0),
                "IsAvailable" INTEGER NOT NULL,
                "UpdatedAtUtc" TEXT NOT NULL,
                CONSTRAINT "FK_RestaurantInventoryItems_Branches_BranchId"
                    FOREIGN KEY ("BranchId") REFERENCES "Branches" ("Id") ON DELETE RESTRICT,
                CONSTRAINT "FK_RestaurantInventoryItems_RestaurantProducts_ProductId"
                    FOREIGN KEY ("ProductId") REFERENCES "RestaurantProducts" ("Id") ON DELETE RESTRICT
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantInventoryItems_OwnerId_BranchId_ProductId"
                ON "RestaurantInventoryItems" ("OwnerId", "BranchId", "ProductId");
            CREATE TABLE IF NOT EXISTS "RestaurantOrders" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_RestaurantOrders" PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "BranchId" TEXT NOT NULL,
                "OrderNumber" TEXT NOT NULL,
                "OrderType" TEXT NOT NULL,
                "TableNumber" TEXT NULL,
                "PaymentMethod" TEXT NOT NULL,
                "Status" TEXT NOT NULL,
                "Subtotal" TEXT NOT NULL,
                "TaxRate" TEXT NOT NULL,
                "TaxAmount" TEXT NOT NULL,
                "Total" TEXT NOT NULL,
                "CreatedAtUtc" TEXT NOT NULL,
                CONSTRAINT "FK_RestaurantOrders_Branches_BranchId"
                    FOREIGN KEY ("BranchId") REFERENCES "Branches" ("Id") ON DELETE RESTRICT
            );
            CREATE INDEX IF NOT EXISTS "IX_RestaurantOrders_OwnerId_BranchId_CreatedAtUtc"
                ON "RestaurantOrders" ("OwnerId", "BranchId", "CreatedAtUtc");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantOrders_OwnerId_BranchId_OrderNumber"
                ON "RestaurantOrders" ("OwnerId", "BranchId", "OrderNumber");
            CREATE TABLE IF NOT EXISTS "RestaurantOrderItems" (
                "Id" TEXT NOT NULL CONSTRAINT "PK_RestaurantOrderItems" PRIMARY KEY,
                "OrderId" TEXT NOT NULL,
                "ProductId" TEXT NOT NULL,
                "ProductName" TEXT NOT NULL,
                "UnitPrice" TEXT NOT NULL,
                "Quantity" INTEGER NOT NULL CHECK ("Quantity" > 0),
                "LineTotal" TEXT NOT NULL,
                CONSTRAINT "FK_RestaurantOrderItems_RestaurantOrders_OrderId"
                    FOREIGN KEY ("OrderId") REFERENCES "RestaurantOrders" ("Id") ON DELETE CASCADE,
                CONSTRAINT "FK_RestaurantOrderItems_RestaurantProducts_ProductId"
                    FOREIGN KEY ("ProductId") REFERENCES "RestaurantProducts" ("Id") ON DELETE RESTRICT
            );
            CREATE TABLE IF NOT EXISTS "RestaurantIngredients" (
                "Id" TEXT PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "Name" TEXT NOT NULL,
                "Unit" TEXT NOT NULL,
                "CostPerUnit" TEXT NOT NULL ,
                "UpdatedAtUtc" TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantIngredients_OwnerId_Name"
                ON "RestaurantIngredients" ("OwnerId", "Name");
            CREATE TABLE IF NOT EXISTS "RestaurantRecipeItems" (
                "Id" TEXT PRIMARY KEY,
                "OwnerId" TEXT NOT NULL,
                "ProductId" TEXT NOT NULL REFERENCES "RestaurantProducts" ("Id") ON DELETE CASCADE,
                "IngredientId" TEXT NOT NULL REFERENCES "RestaurantIngredients" ("Id") ON DELETE RESTRICT,
                "Quantity" TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantRecipeItems_ProductId_IngredientId"
                ON "RestaurantRecipeItems" ("ProductId", "IngredientId");
            CREATE TABLE IF NOT EXISTS "RestaurantProductCosts" (
                "ProductId" TEXT PRIMARY KEY REFERENCES "RestaurantProducts" ("Id") ON DELETE CASCADE,
                "OwnerId" TEXT NOT NULL,
                "PackagingCost" TEXT NOT NULL
            );
            """);

        var connection = db.Database.GetDbConnection();
        var closeConnection = connection.State != ConnectionState.Open;
        if (closeConnection)
        {
            connection.Open();
        }

        var hasTaxRate = false;
        using (var command = connection.CreateCommand())
        {
            command.CommandText = """PRAGMA table_info("RestaurantSettings");""";
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                if (string.Equals(reader.GetString(1), "TaxRate", StringComparison.Ordinal))
                {
                    hasTaxRate = true;
                    break;
                }
            }
        }

        if (!hasTaxRate)
        {
            db.Database.ExecuteSqlRaw(
                """ALTER TABLE "RestaurantSettings" ADD COLUMN "TaxRate" TEXT NOT NULL DEFAULT '5';""");
        }

        if (closeConnection)
        {
            connection.Close();
        }
    }
}
