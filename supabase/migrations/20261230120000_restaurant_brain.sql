-- Restaurant Autopilot AI (RESTAURANT BRAIN) schema extension
-- Strictly tenant-isolated (OwnerId) and branch-scoped (BranchId) with RLS enabled.

ALTER TABLE public."RestaurantSettings"
    ADD COLUMN IF NOT EXISTS "MinMarginPercent" numeric(5, 2) NOT NULL DEFAULT 25 CHECK ("MinMarginPercent" >= 0 AND "MinMarginPercent" <= 99),
    ADD COLUMN IF NOT EXISTS "DefaultTransactionFeePercent" numeric(5, 2) NOT NULL DEFAULT 2 CHECK ("DefaultTransactionFeePercent" >= 0 AND "DefaultTransactionFeePercent" <= 25),
    ADD COLUMN IF NOT EXISTS "DefaultVariableCostPercent" numeric(5, 2) NOT NULL DEFAULT 8 CHECK ("DefaultVariableCostPercent" >= 0 AND "DefaultVariableCostPercent" <= 60),
    ADD COLUMN IF NOT EXISTS "MaxAutoCompensation" numeric(12, 2) NOT NULL DEFAULT 100 CHECK ("MaxAutoCompensation" >= 0),
    ADD COLUMN IF NOT EXISTS "BriefingLanguage" varchar(8) NOT NULL DEFAULT 'both',
    ADD COLUMN IF NOT EXISTS "BriefingHour" integer NOT NULL DEFAULT 8 CHECK ("BriefingHour" BETWEEN 0 AND 23),
    ADD COLUMN IF NOT EXISTS "BriefingChannel" varchar(30) NOT NULL DEFAULT 'in_app',
    ADD COLUMN IF NOT EXISTS "KitchenStationCapacity" integer NOT NULL DEFAULT 4 CHECK ("KitchenStationCapacity" BETWEEN 1 AND 50),
    ADD COLUMN IF NOT EXISTS "ActiveKitchenStaff" integer NOT NULL DEFAULT 2 CHECK ("ActiveKitchenStaff" BETWEEN 1 AND 100),
    ADD COLUMN IF NOT EXISTS "DataSharingConsent" boolean NOT NULL DEFAULT false;

ALTER TABLE public."RestaurantProducts"
    ADD COLUMN IF NOT EXISTS "StandardPrepMinutes" integer NOT NULL DEFAULT 12 CHECK ("StandardPrepMinutes" BETWEEN 1 AND 240),
    ADD COLUMN IF NOT EXISTS "DishComplexity" varchar(16) NOT NULL DEFAULT 'Medium',
    ADD COLUMN IF NOT EXISTS "KitchenStation" varchar(40) NOT NULL DEFAULT 'Main Kitchen',
    ADD COLUMN IF NOT EXISTS "PortionSize" varchar(60),
    ADD COLUMN IF NOT EXISTS "PrepInstructions" text,
    ADD COLUMN IF NOT EXISTS "QualityChecklist" text,
    ADD COLUMN IF NOT EXISTS "RecipeVersion" integer NOT NULL DEFAULT 1 CHECK ("RecipeVersion" >= 1);

ALTER TABLE public."RestaurantProductCosts"
    ADD COLUMN IF NOT EXISTS "VariableCostPerUnit" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("VariableCostPerUnit" >= 0),
    ADD COLUMN IF NOT EXISTS "MinMarginPercent" numeric(5, 2) CHECK ("MinMarginPercent" IS NULL OR ("MinMarginPercent" >= 0 AND "MinMarginPercent" <= 99));

-- Feature 5: Customer Taste DNA (privacy-conscious, opt-in personalization)
CREATE TABLE IF NOT EXISTS public."RestaurantCustomers" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "DisplayName" varchar(120) NOT NULL,
    "Phone" varchar(24),
    "Email" varchar(256),
    "PreferredBranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE SET NULL,
    "DietaryPreference" varchar(80),
    "OfferPreference" varchar(80),
    "FavoriteNotes" varchar(240),
    "PersonalizationOptIn" boolean NOT NULL DEFAULT false,
    "ConsentUpdatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "UpdatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantCustomers_OwnerId"
    ON public."RestaurantCustomers" ("OwnerId");

ALTER TABLE public."RestaurantOrders"
    ADD COLUMN IF NOT EXISTS "DiscountAmount" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("DiscountAmount" >= 0),
    ADD COLUMN IF NOT EXISTS "DiscountReason" varchar(120),
    ADD COLUMN IF NOT EXISTS "TransactionCharge" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("TransactionCharge" >= 0),
    ADD COLUMN IF NOT EXISTS "RefundAmount" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("RefundAmount" >= 0),
    ADD COLUMN IF NOT EXISTS "CustomerId" uuid REFERENCES public."RestaurantCustomers" ("Id") ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS "PromisedPrepMinutes" integer CHECK ("PromisedPrepMinutes" IS NULL OR "PromisedPrepMinutes" > 0),
    ADD COLUMN IF NOT EXISTS "ActualPrepMinutes" integer CHECK ("ActualPrepMinutes" IS NULL OR "ActualPrepMinutes" >= 0),
    ADD COLUMN IF NOT EXISTS "PreparingStartedAtUtc" timestamptz,
    ADD COLUMN IF NOT EXISTS "ReadyAtUtc" timestamptz,
    ADD COLUMN IF NOT EXISTS "ServedAtUtc" timestamptz,
    ADD COLUMN IF NOT EXISTS "DelayedAlertSent" boolean NOT NULL DEFAULT false;

-- Feature 2: Branch-level raw ingredient inventory & expiry tracking
CREATE TABLE IF NOT EXISTS public."RestaurantIngredientStock" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE CASCADE,
    "IngredientId" uuid NOT NULL REFERENCES public."RestaurantIngredients" ("Id") ON DELETE CASCADE,
    "Quantity" numeric(12, 4) NOT NULL DEFAULT 0 CHECK ("Quantity" >= 0),
    "MinLevel" numeric(12, 4) NOT NULL DEFAULT 0 CHECK ("MinLevel" >= 0),
    "MaxCapacity" numeric(12, 4) NOT NULL DEFAULT 100 CHECK ("MaxCapacity" >= 0),
    "DailyDemand" numeric(12, 4) NOT NULL DEFAULT 0 CHECK ("DailyDemand" >= 0),
    "ExpiryDate" date,
    "StorageTemp" varchar(40) NOT NULL DEFAULT 'Ambient',
    "FoodSafetyNote" varchar(200),
    "LastMovedAtUtc" timestamptz,
    "UpdatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantIngredientStock_Owner_Branch_Ingredient"
    ON public."RestaurantIngredientStock" ("OwnerId", "BranchId", "IngredientId");

-- Feature 2: Cross-branch stock transfer workflow (approval -> dispatch -> receive)
CREATE TABLE IF NOT EXISTS public."RestaurantStockTransfers" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "FromBranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "ToBranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "IngredientId" uuid NOT NULL REFERENCES public."RestaurantIngredients" ("Id") ON DELETE RESTRICT,
    "Quantity" numeric(12, 4) NOT NULL CHECK ("Quantity" > 0),
    "EstimatedTransportCost" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("EstimatedTransportCost" >= 0),
    "EstimatedSavings" numeric(12, 2) NOT NULL DEFAULT 0,
    "EstimatedTransferMinutes" integer NOT NULL DEFAULT 45 CHECK ("EstimatedTransferMinutes" >= 0),
    "FoodSafetyVerified" boolean NOT NULL DEFAULT false,
    "Reason" text NOT NULL,
    "Status" varchar(24) NOT NULL DEFAULT 'Suggested',
    "Notes" text,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "ApprovedAtUtc" timestamptz,
    "DispatchedAtUtc" timestamptz,
    "ReceivedAtUtc" timestamptz,
    CONSTRAINT "CHK_RestaurantStockTransfers_Branches" CHECK ("FromBranchId" <> "ToBranchId")
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantStockTransfers_Owner_Created"
    ON public."RestaurantStockTransfers" ("OwnerId", "CreatedAtUtc" DESC);

-- Feature 2, 4, 9: Wastage logs
CREATE TABLE IF NOT EXISTS public."RestaurantWastageLogs" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "IngredientId" uuid REFERENCES public."RestaurantIngredients" ("Id") ON DELETE SET NULL,
    "ProductId" uuid REFERENCES public."RestaurantProducts" ("Id") ON DELETE SET NULL,
    "Quantity" numeric(12, 4) NOT NULL CHECK ("Quantity" > 0),
    "Unit" varchar(16) NOT NULL DEFAULT 'unit',
    "EstimatedCost" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("EstimatedCost" >= 0),
    "Reason" varchar(40) NOT NULL,
    "Notes" text,
    "LoggedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantWastageLogs_Owner_Branch_Logged"
    ON public."RestaurantWastageLogs" ("OwnerId", "BranchId", "LoggedAtUtc" DESC);

-- Feature 4: Taste consistency recipe deviations & quality checklists
CREATE TABLE IF NOT EXISTS public."RestaurantRecipeDeviations" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "ProductId" uuid NOT NULL REFERENCES public."RestaurantProducts" ("Id") ON DELETE CASCADE,
    "RecipeVersion" integer NOT NULL DEFAULT 1,
    "DeviationType" varchar(40) NOT NULL,
    "ExpectedValue" varchar(120),
    "ActualValue" varchar(120),
    "Severity" varchar(16) NOT NULL DEFAULT 'Medium',
    "ChecklistPassed" boolean NOT NULL DEFAULT true,
    "Notes" text,
    "LoggedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantRecipeDeviations_Owner_Product"
    ON public."RestaurantRecipeDeviations" ("OwnerId", "ProductId", "LoggedAtUtc" DESC);

-- Feature 4 & 8: Customer feedback
CREATE TABLE IF NOT EXISTS public."RestaurantFeedback" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "OrderId" uuid REFERENCES public."RestaurantOrders" ("Id") ON DELETE SET NULL,
    "CustomerId" uuid REFERENCES public."RestaurantCustomers" ("Id") ON DELETE SET NULL,
    "Rating" integer NOT NULL CHECK ("Rating" BETWEEN 1 AND 5),
    "Category" varchar(40) NOT NULL DEFAULT 'Overall',
    "Comment" text,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantFeedback_Owner_Created"
    ON public."RestaurantFeedback" ("OwnerId", "CreatedAtUtc" DESC);

-- Feature 8: Automated service recovery queue
CREATE TABLE IF NOT EXISTS public."RestaurantServiceRecoveries" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid NOT NULL REFERENCES public."Branches" ("Id") ON DELETE RESTRICT,
    "OrderId" uuid REFERENCES public."RestaurantOrders" ("Id") ON DELETE SET NULL,
    "CustomerId" uuid REFERENCES public."RestaurantCustomers" ("Id") ON DELETE SET NULL,
    "IssueType" varchar(40) NOT NULL,
    "Severity" varchar(16) NOT NULL DEFAULT 'Medium',
    "Description" text NOT NULL,
    "SuggestedAction" text NOT NULL,
    "ProposedCompensation" numeric(12, 2) NOT NULL DEFAULT 0 CHECK ("ProposedCompensation" >= 0),
    "RequiresApproval" boolean NOT NULL DEFAULT false,
    "Status" varchar(24) NOT NULL DEFAULT 'Open',
    "ResolutionNotes" text,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "ResolvedAtUtc" timestamptz
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantServiceRecoveries_Owner_Status"
    ON public."RestaurantServiceRecoveries" ("OwnerId", "Status", "CreatedAtUtc" DESC);

-- Feature 10: Configurable IF/THEN automation engine
CREATE TABLE IF NOT EXISTS public."RestaurantAutomationRules" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "Name" varchar(120) NOT NULL,
    "TriggerEvent" varchar(50) NOT NULL,
    "ConditionJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "ActionType" varchar(50) NOT NULL,
    "ActionConfigJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "RequiredRole" varchar(40) NOT NULL DEFAULT 'Owner',
    "RequiresApproval" boolean NOT NULL DEFAULT true,
    "IsEnabled" boolean NOT NULL DEFAULT true,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "UpdatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantAutomationRules_OwnerId"
    ON public."RestaurantAutomationRules" ("OwnerId");

CREATE TABLE IF NOT EXISTS public."RestaurantAutomationLogs" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE SET NULL,
    "RuleId" uuid REFERENCES public."RestaurantAutomationRules" ("Id") ON DELETE SET NULL,
    "TriggerEvent" varchar(50) NOT NULL,
    "Status" varchar(24) NOT NULL,
    "Summary" text NOT NULL,
    "PayloadJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "ErrorMessage" text,
    "RollbackNote" text,
    "ExecutedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantAutomationLogs_Owner_Executed"
    ON public."RestaurantAutomationLogs" ("OwnerId", "ExecutedAtUtc" DESC);

-- Feature 11 & 12: Explainable intelligence recommendations & outcome tracking
CREATE TABLE IF NOT EXISTS public."RestaurantBrainRecommendations" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE SET NULL,
    "Module" varchar(40) NOT NULL,
    "Title" varchar(160) NOT NULL,
    "WhatHappened" text NOT NULL,
    "WhyItHappened" text NOT NULL,
    "EvidenceJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "RecommendedAction" text NOT NULL,
    "EstimatedImpact" numeric(12, 2),
    "Assumptions" text,
    "Risks" text,
    "ApproverRole" varchar(40) NOT NULL DEFAULT 'Owner',
    "Confidence" varchar(20) NOT NULL DEFAULT 'Medium',
    "Status" varchar(24) NOT NULL DEFAULT 'Pending',
    "OutcomeNotes" text,
    "OutcomeAchieved" boolean,
    "ActualImpact" numeric(12, 2),
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now(),
    "UpdatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantBrainRecommendations_Owner_Status"
    ON public."RestaurantBrainRecommendations" ("OwnerId", "Status", "CreatedAtUtc" DESC);

-- Server-synced expenses for real profitability & daily briefing
CREATE TABLE IF NOT EXISTS public."RestaurantExpenses" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE SET NULL,
    "Title" varchar(140) NOT NULL,
    "Category" varchar(40) NOT NULL,
    "Amount" numeric(12, 2) NOT NULL CHECK ("Amount" > 0),
    "ExpenseDate" date NOT NULL,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantExpenses_Owner_Date"
    ON public."RestaurantExpenses" ("OwnerId", "ExpenseDate" DESC);

-- Feature 9: Saved AI daily business briefings
CREATE TABLE IF NOT EXISTS public."RestaurantBriefings" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BriefingDate" date NOT NULL,
    "Language" varchar(8) NOT NULL DEFAULT 'both',
    "Channel" varchar(30) NOT NULL DEFAULT 'in_app',
    "SummaryJson" jsonb NOT NULL,
    "GeneratedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantBriefings_Owner_Date_Lang"
    ON public."RestaurantBriefings" ("OwnerId", "BriefingDate", "Language");

-- Feature 7: Business Time Machine saved simulations
CREATE TABLE IF NOT EXISTS public."RestaurantSimulations" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "BranchId" uuid REFERENCES public."Branches" ("Id") ON DELETE SET NULL,
    "ScenarioType" varchar(40) NOT NULL,
    "Title" varchar(140) NOT NULL,
    "InputsJson" jsonb NOT NULL,
    "ResultsJson" jsonb NOT NULL,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantSimulations_Owner_Created"
    ON public."RestaurantSimulations" ("OwnerId", "CreatedAtUtc" DESC);

-- Feature 1: Owner NLQ history (audit & learning)
CREATE TABLE IF NOT EXISTS public."RestaurantBrainQueries" (
    "Id" uuid PRIMARY KEY,
    "OwnerId" uuid NOT NULL,
    "Language" varchar(8) NOT NULL DEFAULT 'en',
    "Question" text NOT NULL,
    "Intent" varchar(40) NOT NULL,
    "AnswerJson" jsonb NOT NULL,
    "CreatedAtUtc" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IX_RestaurantBrainQueries_Owner_Created"
    ON public."RestaurantBrainQueries" ("OwnerId", "CreatedAtUtc" DESC);

-- Enable Row Level Security on every exposed table
ALTER TABLE public."RestaurantCustomers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantIngredientStock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantStockTransfers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantWastageLogs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantRecipeDeviations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantFeedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantServiceRecoveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantAutomationRules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantAutomationLogs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantBrainRecommendations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantExpenses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantBriefings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantSimulations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RestaurantBrainQueries" ENABLE ROW LEVEL SECURITY;
