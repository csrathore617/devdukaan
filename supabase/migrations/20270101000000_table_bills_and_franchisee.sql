-- One bill per table: later orders join the unpaid bill. Orders without a BillId are their own bill.
ALTER TABLE public."RestaurantOrders" ADD COLUMN IF NOT EXISTS "BillId" uuid;

-- A franchisee login is limited to one branch.
ALTER TABLE public."RestaurantStaff"
    ADD COLUMN IF NOT EXISTS "BranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE CASCADE;
ALTER TABLE public."RestaurantStaff" DROP CONSTRAINT IF EXISTS "RestaurantStaff_Role_check";
ALTER TABLE public."RestaurantStaff" ADD CONSTRAINT "RestaurantStaff_Role_check"
    CHECK ("Role" IN ('Manager', 'Cashier', 'Franchisee') AND ("Role" <> 'Franchisee' OR "BranchId" IS NOT NULL));
