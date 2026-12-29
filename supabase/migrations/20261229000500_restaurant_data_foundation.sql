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
CREATE INDEX IF NOT EXISTS "IX_RestaurantProducts_OwnerId"
    ON public."RestaurantProducts" ("OwnerId");
ALTER TABLE public."RestaurantSettings"
    ADD COLUMN IF NOT EXISTS "TaxRate" numeric(5, 2) NOT NULL DEFAULT 5;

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

ALTER TABLE public."RestaurantProducts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantInventoryItems" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantOrders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantOrderItems" ENABLE ROW LEVEL SECURITY;
