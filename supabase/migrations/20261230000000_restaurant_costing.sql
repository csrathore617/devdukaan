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
ALTER TABLE public."RestaurantIngredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantRecipeItems" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantProductCosts" ENABLE ROW LEVEL SECURITY;
