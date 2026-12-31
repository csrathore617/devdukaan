-- One public QR menu link per branch, and where each order came from.
CREATE TABLE IF NOT EXISTS "RestaurantMenuLinks" (
  "BranchId" uuid PRIMARY KEY REFERENCES "Branches" ("Id") ON DELETE CASCADE,
  "OwnerId" uuid NOT NULL REFERENCES "RestaurantUsers" ("Id") ON DELETE CASCADE,
  "Token" varchar(40) NOT NULL UNIQUE,
  "DisplayName" varchar(120) NOT NULL DEFAULT '',
  "IsEnabled" boolean NOT NULL DEFAULT TRUE,
  "CreatedAtUtc" timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE "RestaurantMenuLinks" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "RestaurantOrders" ADD COLUMN IF NOT EXISTS "Source" varchar(10) NOT NULL DEFAULT 'POS';
ALTER TABLE "RestaurantOrders" ADD COLUMN IF NOT EXISTS "GuestName" varchar(60);
