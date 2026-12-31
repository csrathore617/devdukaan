CREATE TABLE IF NOT EXISTS public."RestaurantOrderIngredientUsage" (
    "OrderId" uuid NOT NULL REFERENCES public."RestaurantOrders" ("Id") ON DELETE CASCADE,
    "IngredientId" uuid NOT NULL REFERENCES public."RestaurantIngredients" ("Id") ON DELETE CASCADE,
    "Quantity" numeric(12, 4) NOT NULL CHECK ("Quantity" >= 0),
    PRIMARY KEY ("OrderId", "IngredientId")
);
CREATE TABLE IF NOT EXISTS public."RestaurantStaff" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL REFERENCES public."RestaurantUsers" ("Id") ON DELETE CASCADE,
    "FullName" varchar(120) NOT NULL,
    "Email" varchar(256) NOT NULL UNIQUE,
    "PasswordHash" varchar(100) NOT NULL,
    "Role" varchar(20) NOT NULL CHECK ("Role" IN ('Manager', 'Cashier')),
    "IsActive" boolean NOT NULL DEFAULT TRUE,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public."RestaurantSettings"
    ADD COLUMN IF NOT EXISTS "ExternalAiConsent" boolean NOT NULL DEFAULT FALSE;
ALTER TABLE public."RestaurantOrderIngredientUsage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantStaff" ENABLE ROW LEVEL SECURITY;
