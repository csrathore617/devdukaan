// Restaurant Autopilot AI (RESTAURANT BRAIN) — Core intelligence layer
// Features: 1 (NLQ Assistant in Hindi/English), 11 (Unified Intelligence & Outcome Tracking), 12 (Control Center)
// Strictly uses real authorized SQL data. Never invents missing financial figures.
import { ApiError, audit, fail, text, uuid } from './restaurant-operations.js';

export const round2 = value => Math.round((Number(value) || 0) * 100) / 100;

export async function getBrainSettings(db, ownerId) {
  const res = await db.query(
    `SELECT "AiEnabled" AS "aiEnabled",
       "TaxRate"::float8 AS "taxRate",
       COALESCE("MinMarginPercent", 25)::float8 AS "minMarginPercent",
       COALESCE("DefaultTransactionFeePercent", 2)::float8 AS "defaultTransactionFeePercent",
       COALESCE("DefaultVariableCostPercent", 8)::float8 AS "defaultVariableCostPercent",
       COALESCE("MaxAutoCompensation", 100)::float8 AS "maxAutoCompensation",
       COALESCE("BriefingLanguage", 'both') AS "briefingLanguage",
       COALESCE("BriefingHour", 8)::int AS "briefingHour",
       COALESCE("BriefingChannel", 'in_app') AS "briefingChannel",
       COALESCE("KitchenStationCapacity", 4)::int AS "kitchenStationCapacity",
       COALESCE("ActiveKitchenStaff", 2)::int AS "activeKitchenStaff",
       COALESCE("DataSharingConsent", FALSE) AS "dataSharingConsent",
       "ExternalAiConsent" AS "externalAiConsent",
       "UpdatedAtUtc" AS "updatedAtUtc"
     FROM "RestaurantSettings" WHERE "OwnerId" = $1`,
    [ownerId],
  );
  return res.rows[0] || {
    aiEnabled: false,
    taxRate: 5,
    minMarginPercent: 25,
    defaultTransactionFeePercent: 2,
    defaultVariableCostPercent: 8,
    maxAutoCompensation: 100,
    briefingLanguage: 'both',
    briefingHour: 8,
    briefingChannel: 'in_app',
    kitchenStationCapacity: 4,
    activeKitchenStaff: 2,
    dataSharingConsent: false,
    externalAiConsent: false,
    updatedAtUtc: null,
  };
}

export async function loadProductCostMap(db, ownerId, settings) {
  const products = await db.query(
    `SELECT p."Id" AS "productId", p."Name" AS name, p."Category" AS category,
       p."Price"::float8 AS price, p."IsActive" AS "isActive",
       COALESCE(c."PackagingCost", 0)::float8 AS "packagingCost",
       COALESCE(c."VariableCostPerUnit", 0)::float8 AS "variableCostPerUnit",
       c."MinMarginPercent"::float8 AS "minMarginPercent",
       COALESCE(p."StandardPrepMinutes", 12)::int AS "prepMinutes",
       COALESCE(p."DishComplexity", 'Medium') AS complexity,
       COALESCE(p."KitchenStation", 'Main Kitchen') AS "kitchenStation",
       p."PortionSize" AS "portionSize",
       p."PrepInstructions" AS "prepInstructions",
       p."QualityChecklist" AS "qualityChecklist",
       COALESCE(p."RecipeVersion", 1)::int AS "recipeVersion",
       COALESCE((SELECT SUM(r."Quantity" * ing."CostPerUnit")
         FROM "RestaurantRecipeItems" r
         JOIN "RestaurantIngredients" ing ON ing."Id" = r."IngredientId"
         WHERE r."ProductId" = p."Id" AND r."OwnerId" = $1), -1)::float8 AS "recipeIngredientCost",
       (SELECT COUNT(*)::int FROM "RestaurantRecipeItems" r WHERE r."ProductId" = p."Id" AND r."OwnerId" = $1) AS "recipeLineCount"
     FROM "RestaurantProducts" p
     LEFT JOIN "RestaurantProductCosts" c ON c."ProductId" = p."Id" AND c."OwnerId" = $1
     WHERE p."OwnerId" = $1
     ORDER BY p."Name"`,
    [ownerId],
  );
  const map = new Map();
  for (const row of products.rows) {
    const hasRecipe = row.recipeLineCount > 0;
    const ingredientCost = hasRecipe ? round2(row.recipeIngredientCost) : null;
    const feeCost = round2((row.price * settings.defaultTransactionFeePercent) / 100);
    const variableCost = row.variableCostPerUnit > 0
      ? round2(row.variableCostPerUnit)
      : round2((row.price * settings.defaultVariableCostPercent) / 100);
    const threshold = row.minMarginPercent ?? settings.minMarginPercent;
    const totalCost = hasRecipe ? round2(ingredientCost + row.packagingCost + feeCost + variableCost) : null;
    const contributionMargin = hasRecipe ? round2(row.price - totalCost) : null;
    const marginPercent = hasRecipe && row.price > 0 ? round2((contributionMargin / row.price) * 100) : null;
    map.set(row.productId, {
      ...row,
      hasRecipe,
      ingredientCost,
      estimatedTransactionFee: feeCost,
      estimatedVariableCost: variableCost,
      totalCost,
      contributionMargin,
      marginPercent,
      minMarginThreshold: threshold,
    });
  }
  return map;
}

export async function getBranchSnapshots(db, ownerId, settings) {
  const branches = await db.query(
    `SELECT "Id" AS id, "Name" AS name, "Address" AS address, "IsActive" AS "isActive"
     FROM "Branches" WHERE "OwnerId" = $1 ORDER BY "Name"`,
    [ownerId],
  );
  const costMap = await loadProductCostMap(db, ownerId, settings);

  const ordersRes = await db.query(
    `SELECT o."Id" AS id, o."BranchId" AS "branchId", o."CreatedAtUtc" AS "createdAt",
       o."Status" AS status, o."Subtotal"::float8 AS subtotal, o."Total"::float8 AS total,
       COALESCE(o."DiscountAmount", 0)::float8 AS discount,
       COALESCE(o."TransactionCharge", 0)::float8 AS "txCharge",
       COALESCE(o."RefundAmount", 0)::float8 AS refund,
       o."PromisedPrepMinutes" AS promised, o."ActualPrepMinutes" AS actual,
       (SELECT json_agg(json_build_object('productId', i."ProductId", 'quantity', i."Quantity", 'lineTotal', i."LineTotal"::float8))
         FROM "RestaurantOrderItems" i WHERE i."OrderId" = o."Id") AS items
     FROM "RestaurantOrders" o
     WHERE o."OwnerId" = $1 AND o."CreatedAtUtc" >= NOW() - INTERVAL '60 days'`,
    [ownerId],
  );

  const wasteRes = await db.query(
    `SELECT "BranchId" AS "branchId", COALESCE(SUM("EstimatedCost"), 0)::float8 AS cost, COUNT(*)::int AS count
     FROM "RestaurantWastageLogs"
     WHERE "OwnerId" = $1 AND "LoggedAtUtc" >= NOW() - INTERVAL '30 days'
     GROUP BY "BranchId"`,
    [ownerId],
  );
  const wasteByBranch = new Map(wasteRes.rows.map(r => [r.branchId, r]));

  const expRes = await db.query(
    `SELECT "BranchId" AS "branchId", COALESCE(SUM("Amount"), 0)::float8 AS amount
     FROM "RestaurantExpenses"
     WHERE "OwnerId" = $1 AND "ExpenseDate" >= (CURRENT_DATE - INTERVAL '30 days')
     GROUP BY "BranchId"`,
    [ownerId],
  );
  const expByBranch = new Map(expRes.rows.map(r => [r.branchId, Number(r.amount)]));

  const stockAlertsRes = await db.query(
    `SELECT "BranchId" AS "branchId",
       COUNT(*) FILTER (WHERE "MinLevel" > 0 AND "Quantity" < "MinLevel")::int AS "lowCount",
       COUNT(*) FILTER (WHERE "ExpiryDate" IS NOT NULL AND "ExpiryDate" <= CURRENT_DATE + 3)::int AS "expiringCount",
       COUNT(*)::int AS "trackedCount"
     FROM "RestaurantIngredientStock"
     WHERE "OwnerId" = $1
     GROUP BY "BranchId"`,
    [ownerId],
  );
  const stockByBranch = new Map(stockAlertsRes.rows.map(r => [r.branchId, r]));

  const feedbackRes = await db.query(
    `SELECT "BranchId" AS "branchId", AVG("Rating")::float8 AS "avgRating", COUNT(*)::int AS count
     FROM "RestaurantFeedback"
     WHERE "OwnerId" = $1 AND "CreatedAtUtc" >= NOW() - INTERVAL '30 days'
     GROUP BY "BranchId"`,
    [ownerId],
  );
  const fbByBranch = new Map(feedbackRes.rows.map(r => [r.branchId, r]));

  const now = Date.now();
  const d30 = now - 30 * 86400_000;
  const d1 = now - 1 * 86400_000;

  return branches.rows.map(branch => {
    const bOrders = ordersRes.rows.filter(o => o.branchId === branch.id && o.status !== 'Cancelled');
    const orders30 = bOrders.filter(o => new Date(o.createdAt).getTime() >= d30);
    const ordersToday = bOrders.filter(o => new Date(o.createdAt).getTime() >= d1);
    const revenue30 = round2(orders30.reduce((s, o) => s + o.total, 0));
    const revenueToday = round2(ordersToday.reduce((s, o) => s + o.total, 0));
    const discounts30 = round2(orders30.reduce((s, o) => s + o.discount, 0));
    const refunds30 = round2(orders30.reduce((s, o) => s + o.refund, 0));

    let knownCostRevenue = 0;
    let knownMargin = 0;
    let missingRecipeLines = 0;
    for (const o of orders30) {
      for (const item of o.items || []) {
        const meta = costMap.get(item.productId);
        if (meta && meta.hasRecipe) {
          const itemRevenue = Number(item.lineTotal) || 0;
          const itemCost = (meta.ingredientCost + meta.packagingCost + meta.estimatedVariableCost) * item.quantity;
          knownCostRevenue += itemRevenue;
          knownMargin += itemRevenue - itemCost;
        } else {
          missingRecipeLines += 1;
        }
      }
      knownMargin -= o.discount + o.txCharge + o.refund;
    }

    const prepSamples = orders30.filter(o => o.promised !== null && o.actual !== null);
    const onTimeCount = prepSamples.filter(o => o.actual <= o.promised).length;
    const onTimeRate = prepSamples.length ? round2((onTimeCount / prepSamples.length) * 100) : null;
    const avgPrep = prepSamples.length
      ? round2(prepSamples.reduce((s, o) => s + o.actual, 0) / prepSamples.length)
      : null;

    const waste = wasteByBranch.get(branch.id) || { cost: 0, count: 0 };
    const expenses30 = round2(expByBranch.get(branch.id) || 0);
    const stock = stockByBranch.get(branch.id) || { lowCount: 0, expiringCount: 0, trackedCount: 0 };
    const fb = fbByBranch.get(branch.id) || { avgRating: null, count: 0 };

    const marginAvailable = knownCostRevenue > 0;
    const contributionMargin30 = marginAvailable ? round2(knownMargin) : null;
    const marginPercent30 = marginAvailable ? round2((knownMargin / knownCostRevenue) * 100) : null;

    // Composite performance score ONLY from metrics that actually have data
    const parts = [];
    if (marginPercent30 !== null) parts.push(Math.max(0, Math.min(100, (marginPercent30 / Math.max(10, settings.minMarginPercent)) * 80)));
    if (onTimeRate !== null) parts.push(onTimeRate);
    if (fb.avgRating !== null) parts.push((fb.avgRating / 5) * 100);
    if (stock.trackedCount > 0) parts.push(Math.max(0, 100 - stock.lowCount * 15 - stock.expiringCount * 20));
    const performanceScore = parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : null;

    return {
      ...branch,
      orders30: orders30.length,
      ordersToday: ordersToday.length,
      revenue30,
      revenueToday,
      discounts30,
      refunds30,
      expenses30,
      wastage30: round2(waste.cost),
      wastageEvents30: waste.count,
      contributionMargin30,
      marginPercent30,
      missingRecipeLines,
      onTimeRate,
      avgPrepMinutes: avgPrep,
      lowStockIngredients: stock.lowCount,
      expiringIngredients: stock.expiringCount,
      trackedIngredients: stock.trackedCount,
      avgRating: fb.avgRating !== null ? round2(fb.avgRating) : null,
      feedbackCount: fb.count,
      performanceScore,
    };
  });
}

async function computeControlCenter(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  const branches = await getBranchSnapshots(db, ownerId, settings);
  const costMap = await loadProductCostMap(db, ownerId, settings);
  const products = [...costMap.values()];
  const lowMarginProducts = products.filter(p => p.hasRecipe && p.marginPercent < p.minMarginThreshold);
  const negativeMarginProducts = products.filter(p => p.hasRecipe && p.marginPercent < 0);

  const recsRes = await db.query(
    `SELECT "Id" AS id, "BranchId" AS "branchId", "Module" AS module, "Title" AS title,
       "WhatHappened" AS "whatHappened", "WhyItHappened" AS "whyItHappened",
       "EvidenceJson" AS evidence, "RecommendedAction" AS "recommendedAction",
       "EstimatedImpact"::float8 AS "estimatedImpact", "Assumptions" AS assumptions,
       "Risks" AS risks, "ApproverRole" AS "approverRole", "Confidence" AS confidence,
       "Status" AS status, "OutcomeNotes" AS "outcomeNotes",
       "OutcomeAchieved" AS "outcomeAchieved", "ActualImpact"::float8 AS "actualImpact",
       "CreatedAtUtc" AS "createdAtUtc"
     FROM "RestaurantBrainRecommendations"
     WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC LIMIT 50`,
    [ownerId],
  );

  const autoRes = await db.query(
    `SELECT COUNT(*) FILTER (WHERE "IsEnabled")::int AS enabled, COUNT(*)::int AS total
     FROM "RestaurantAutomationRules" WHERE "OwnerId" = $1`,
    [ownerId],
  );

  const transferRes = await db.query(
    `SELECT COALESCE(SUM("EstimatedSavings") FILTER (WHERE "Status" = 'Received'), 0)::float8 AS "realizedSavings",
       COALESCE(SUM("EstimatedSavings") FILTER (WHERE "Status" IN ('Suggested','Approved','Dispatched')), 0)::float8 AS "potentialSavings",
       COUNT(*) FILTER (WHERE "Status" IN ('Suggested','Approved','Dispatched'))::int AS "activeTransfers"
     FROM "RestaurantStockTransfers" WHERE "OwnerId" = $1`,
    [ownerId],
  );

  const custRes = await db.query(
    `WITH customer_orders AS (
       SELECT "CustomerId", COUNT(*)::int AS cnt FROM "RestaurantOrders"
       WHERE "OwnerId" = $1 AND "CustomerId" IS NOT NULL AND "Status" <> 'Cancelled'
       GROUP BY "CustomerId"
     )
     SELECT COUNT(*)::int AS "withOrders",
       COUNT(*) FILTER (WHERE cnt >= 2)::int AS "repeatCustomers"
     FROM customer_orders`,
    [ownerId],
  );

  const totalOrders30 = branches.reduce((s, b) => s + b.orders30, 0);
  const totalRevenue30 = round2(branches.reduce((s, b) => s + b.revenue30, 0));
  const totalWastage30 = round2(branches.reduce((s, b) => s + b.wastage30, 0));
  const marginsWithData = branches.filter(b => b.marginPercent30 !== null);
  const avgMarginPct = marginsWithData.length
    ? round2(marginsWithData.reduce((s, b) => s + b.marginPercent30, 0) / marginsWithData.length)
    : null;
  const onTimeWithData = branches.filter(b => b.onTimeRate !== null);
  const kitchenEfficiency = onTimeWithData.length
    ? round2(onTimeWithData.reduce((s, b) => s + b.onTimeRate, 0) / onTimeWithData.length)
    : null;
  const cRow = custRes.rows[0] || { withOrders: 0, repeatCustomers: 0 };
  const retentionRate = cRow.withOrders > 0 ? round2((cRow.repeatCustomers / cRow.withOrders) * 100) : null;

  const totalTrackedIng = branches.reduce((s, b) => s + b.trackedIngredients, 0);
  const totalLowIng = branches.reduce((s, b) => s + b.lowStockIngredients, 0);
  const totalExpIng = branches.reduce((s, b) => s + b.expiringIngredients, 0);
  const inventoryHealth = totalTrackedIng > 0
    ? Math.max(0, Math.min(100, Math.round(100 - ((totalLowIng * 12 + totalExpIng * 18) / Math.max(1, totalTrackedIng)) * 10)))
    : null;

  const healthParts = [
    avgMarginPct !== null ? Math.max(0, Math.min(100, (avgMarginPct / Math.max(10, settings.minMarginPercent)) * 80)) : null,
    inventoryHealth,
    kitchenEfficiency,
    retentionRate,
  ].filter(v => v !== null);
  const businessHealthScore = healthParts.length
    ? Math.round(healthParts.reduce((a, b) => a + b, 0) / healthParts.length)
    : null;

  const recRows = recsRes.rows;
  const outcomesTracked = recRows.filter(r => r.outcomeAchieved !== null);
  const outcomesAchieved = outcomesTracked.filter(r => r.outcomeAchieved === true).length;

  const recoveryOpenRes = await db.query(
    `SELECT COUNT(*)::int AS open FROM "RestaurantServiceRecoveries"
     WHERE "OwnerId" = $1 AND "Status" IN ('Open', 'Pending Approval')`,
    [ownerId],
  );

  // Daily revenue series (last 7 days) from real DB orders
  const trendRes = await db.query(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
       COALESCE(SUM(o."Total") FILTER (WHERE o."Status" <> 'Cancelled'), 0)::float8 AS revenue,
       COUNT(o."Id") FILTER (WHERE o."Status" <> 'Cancelled')::int AS orders
     FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, INTERVAL '1 day') AS d(day)
     LEFT JOIN "RestaurantOrders" o
       ON o."OwnerId" = $1 AND (o."CreatedAtUtc" AT TIME ZONE 'UTC')::date = d.day::date
     GROUP BY d.day ORDER BY d.day`,
    [ownerId],
  );

  const potentialSavings = round2(
    (transferRes.rows[0]?.potentialSavings ?? 0) +
    recRows.filter(r => r.status === 'Pending' && (r.estimatedImpact || 0) > 0)
      .reduce((s, r) => s + r.estimatedImpact, 0),
  );

  return {
    aiEnabled: settings.aiEnabled,
    settings,
    dataFreshnessUtc: new Date().toISOString(),
    dataCoverage: {
      branches: branches.length,
      products: products.length,
      recipesConfigured: products.filter(p => p.hasRecipe).length,
      orders30Days: totalOrders30,
      trackedIngredients: totalTrackedIng,
    },
    scores: {
      businessHealthScore,
      inventoryHealth,
      kitchenEfficiency,
      customerRetentionRate: retentionRate,
      avgMarginPercent: avgMarginPct,
    },
    totals: {
      revenue30: totalRevenue30,
      orders30: totalOrders30,
      wastage30: totalWastage30,
      lowMarginProducts: lowMarginProducts.length,
      negativeMarginProducts: negativeMarginProducts.length,
      openRecoveries: recoveryOpenRes.rows[0]?.open ?? 0,
      approvedAutomations: autoRes.rows[0]?.enabled ?? 0,
      totalAutomations: autoRes.rows[0]?.total ?? 0,
      activeTransfers: transferRes.rows[0]?.activeTransfers ?? 0,
      realizedSavings: round2(transferRes.rows[0]?.realizedSavings ?? 0),
      potentialSavings,
      outcomesTracked: outcomesTracked.length,
      outcomesAchieved,
    },
    revenueTrend7d: trendRes.rows,
    branches,
    pendingRecommendations: recRows.filter(r => r.status === 'Pending'),
    recommendations: recRows,
  };
}

// Rule-based deterministic insight generator strictly derived from real DB records
async function generateRecommendations(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  if (!settings.aiEnabled) fail(403, 'Enable Restaurant Brain AI in settings first.');

  const branches = await getBranchSnapshots(db, ownerId, settings);
  const costMap = await loadProductCostMap(db, ownerId, settings);
  const created = [];

  async function upsertRec(rec) {
    const existing = await db.query(
      `SELECT 1 FROM "RestaurantBrainRecommendations"
       WHERE "OwnerId" = $1 AND "Module" = $2 AND "Title" = $3 AND "Status" = 'Pending'
         AND "CreatedAtUtc" >= NOW() - INTERVAL '7 days'`,
      [ownerId, rec.module, rec.title],
    );
    if (existing.rowCount) return;
    const inserted = await db.query(
      `INSERT INTO "RestaurantBrainRecommendations"
         ("Id", "OwnerId", "BranchId", "Module", "Title", "WhatHappened", "WhyItHappened",
          "EvidenceJson", "RecommendedAction", "EstimatedImpact", "Assumptions", "Risks",
          "ApproverRole", "Confidence", "Status")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, 'Pending')
       RETURNING "Id" AS id, "Title" AS title, "Module" AS module`,
      [ownerId, rec.branchId || null, rec.module, rec.title, rec.what, rec.why,
        JSON.stringify(rec.evidence), rec.action, rec.impact ?? null, rec.assumptions,
        rec.risks, rec.approver || 'Owner', rec.confidence],
    );
    created.push(inserted.rows[0]);
  }

  for (const p of costMap.values()) {
    if (p.hasRecipe && p.marginPercent < p.minMarginThreshold) {
      await upsertRec({
        module: 'profit',
        title: `Low margin on ${p.name} (${p.marginPercent}%)`,
        what: `${p.name} yields ${p.marginPercent}% contribution margin (₹${p.contributionMargin}/unit), below your ${p.minMarginThreshold}% threshold.`,
        why: `Ingredient cost (₹${p.ingredientCost}) + packaging (₹${p.packagingCost}) + est. fee (₹${p.estimatedTransactionFee}) + est. variable cost (₹${p.estimatedVariableCost}) = ₹${p.totalCost} vs price ₹${p.price}.`,
        evidence: { productId: p.productId, price: p.price, totalCost: p.totalCost, marginPercent: p.marginPercent, threshold: p.minMarginThreshold },
        action: `Review supplier cost or portioning for ${p.name}. No price is changed automatically.`,
        impact: null,
        assumptions: `Uses configured ${settings.defaultTransactionFeePercent}% tx fee and ${settings.defaultVariableCostPercent}% variable cost.`,
        risks: 'Raising price without checking demand may reduce order volume.',
        confidence: 'High',
      });
    }
  }

  for (const b of branches) {
    if (b.wastage30 > 0) {
      await upsertRec({
        branchId: b.id,
        module: 'food_rescue',
        title: `Food wastage alert: ${b.name} (₹${b.wastage30} in 30d)`,
        what: `${b.name} recorded ${b.wastageEvents30} wastage entries worth ₹${b.wastage30} over the last 30 days.`,
        why: 'Excess stock, spoilage, or over-prep logged in branch wastage records.',
        evidence: { branchId: b.id, wastageCost: b.wastage30, events: b.wastageEvents30 },
        action: 'Audit near-expiry batches and lower prep par levels or transfer surplus to higher-demand branches.',
        impact: round2(b.wastage30 * 0.4),
        assumptions: 'Illustrative 40% reduction assumption from tighter par levels; actual savings vary.',
        risks: 'Under-prepping during peak hours could cause stockouts.',
        confidence: b.wastageEvents30 >= 3 ? 'Medium' : 'Low',
      });
    }
    if (b.expiringIngredients > 0 || b.lowStockIngredients > 0) {
      await upsertRec({
        branchId: b.id,
        module: 'food_rescue',
        title: `Inventory risk at ${b.name}`,
        what: `${b.lowStockIngredients} ingredient(s) below minimum level and ${b.expiringIngredients} expiring within 3 days.`,
        why: 'Tracked branch ingredient stock crossed configured min-level or expiry window.',
        evidence: { branchId: b.id, lowStockIngredients: b.lowStockIngredients, expiringIngredients: b.expiringIngredients },
        action: 'Open Food Rescue to review cross-branch transfer matches or prepare a purchase order.',
        impact: null,
        assumptions: 'Based on currently logged branch ingredient quantities and expiry dates.',
        risks: 'Unlogged physical consumption can cause variance.',
        confidence: 'High',
      });
    }
    if (b.onTimeRate !== null && b.onTimeRate < 80) {
      await upsertRec({
        branchId: b.id,
        module: 'promise',
        title: `ETA accuracy below target at ${b.name} (${b.onTimeRate}%)`,
        what: `Only ${b.onTimeRate}% of measured orders met their promised preparation time (avg ${b.avgPrepMinutes} min).`,
        why: 'Active kitchen queue or dish prep assumptions may be tighter than actual station throughput.',
        evidence: { branchId: b.id, onTimeRate: b.onTimeRate, avgPrepMinutes: b.avgPrepMinutes },
        action: 'Review dish standard prep minutes and kitchen station capacity settings.',
        impact: null,
        assumptions: 'Calculated from orders with recorded Preparing and Ready timestamps.',
        risks: 'Higher promised ETAs may slightly lower online order conversion.',
        confidence: b.orders30 >= 10 ? 'High' : 'Low',
      });
    }
  }

  await audit(db, ownerId, null, 'brain.recommendations.generated', `created=${created.length}`);
  return { created, count: created.length };
}

// Hindi + English natural-language question router (real SQL answers, zero hallucination!)
function detectLanguage(q) {
  if (/[\u0900-\u097F]/.test(q)) return 'hi';
  const hinglish = /\b(aaj|kal|kaun|kaunse|kaunsi|kis|kyu|zyada|kam|mahine|kitna|chahiye|mera|mere|behtar|nuksan|profit|wastage|branch|stock|margin|batao)\b/i;
  return hinglish.test(q) ? 'hi' : 'en';
}

function detectIntent(q) {
  if (/(profit|margin|kam ho raha|munafa|earning|contribution|loss)/i.test(q)) return 'profit_margin';
  if (/(stock|purchase|kharid|inventory|expiry|expire|transfer|shortage)/i.test(q)) return 'inventory_stock';
  if (/(wastage|waste|barbad|spoil|phenk)/i.test(q)) return 'wastage';
  if (/(compare|mahine|month|kyu kam|drop|trend|sales|bikri)/i.test(q)) return 'sales_comparison';
  if (/(top|suggest|improve|recommendation|sujhav|5|kya kare|better)/i.test(q)) return 'recommendations';
  if (/(eta|delay|late|time|kitchen|prep)/i.test(q)) return 'kitchen_eta';
  if (/(customer|repeat|feedback|complaint|rating)/i.test(q)) return 'customers';
  if (/(overview|summary|revenue|order|kitne|kitna|business|haal|report)/i.test(q)) return 'overview';
  return 'unknown';
}

async function answerQuestion(db, ownerId, question, requestedLang) {
  const settings = await getBrainSettings(db, ownerId);
  if (!settings.aiEnabled) fail(403, 'Enable Restaurant Brain AI in Control Center first.');

  const q = text(question);
  if (!q || q.length > 500) fail(400, 'Please enter a question (up to 500 characters).');

  const lang = ['hi', 'en'].includes(requestedLang) ? requestedLang : detectLanguage(q);
  const intent = detectIntent(q);
  const branches = await getBranchSnapshots(db, ownerId, settings);
  const costMap = await loadProductCostMap(db, ownerId, settings);
  const products = [...costMap.values()];
  const freshness = new Date().toISOString();

  let summary;
  let explanation = '';
  let recommendations = [];
  let chart = [];
  let confidence = 'Low';
  let dataStatus = 'real';

  const hasOrders = branches.some(b => b.orders30 > 0);
  const hasBranches = branches.length > 0;

  if (!hasBranches) {
    summary = lang === 'hi'
      ? 'Abhi koi branch add nahi hui hai. Isliye financial data available nahi hai.'
      : 'No branches have been created yet, so there is no business data to analyze.';
    explanation = lang === 'hi' ? 'Restaurant Brain kabhi bhi fake numbers invent nahi karta.' : 'Restaurant Brain never invents missing financial figures.';
    recommendations = [lang === 'hi' ? 'Pehle Branches page par apni branch add karein.' : 'Add your first branch on the Branches page.'];
    dataStatus = 'insufficient';
  } else if (intent === 'profit_margin') {
    const withMargin = branches.filter(b => b.contributionMargin30 !== null).sort((a, b) => b.contributionMargin30 - a.contributionMargin30);
    const lowProducts = products.filter(p => p.hasRecipe && p.marginPercent < p.minMarginThreshold)
      .sort((a, b) => a.marginPercent - b.marginPercent).slice(0, 5);
    if (!withMargin.length && !lowProducts.length) {
      summary = lang === 'hi'
        ? 'Profit/margin calculate karne ke liye abhi recipe costs aur orders dono ki kami hai.'
        : 'Recipes with ingredient costs and non-cancelled orders are required to calculate profit and contribution margins.';
      dataStatus = 'insufficient';
      recommendations = [lang === 'hi' ? 'Costing page par dishes ki recipes aur ingredient costs add karein.' : 'Add dish recipes and ingredient costs on the Costing page.'];
    } else {
      const top = withMargin[0];
      summary = top
        ? (lang === 'hi'
          ? `Pichhle 30 din mein "${top.name}" ka contribution margin sabse zyada hai: ₹${top.contributionMargin30} (${top.marginPercent30}%).`
          : `"${top.name}" has the highest 30-day contribution margin: ₹${top.contributionMargin30} (${top.marginPercent30}%).`)
        : (lang === 'hi'
          ? `${lowProducts.length} dishes apne minimum margin threshold (${settings.minMarginPercent}%) se neeche hain.`
          : `${lowProducts.length} dish(es) are below your ${settings.minMarginPercent}% minimum margin threshold.`);
      chart = withMargin.map(b => ({ label: b.name, value: b.contributionMargin30, unit: 'INR' }));
      explanation = `Margin = item revenue − (recipe ingredient cost + packaging + ${settings.defaultVariableCostPercent}% variable cost est.) − discount − transaction charge − refund.`;
      confidence = hasOrders ? 'Medium' : 'Low';
      recommendations = lowProducts.map(p => lang === 'hi'
        ? `${p.name} ka margin sirf ${p.marginPercent}% hai (cost ₹${p.totalCost} vs price ₹${p.price}). Recipe ya supplier rate check karein.`
        : `${p.name} is at ${p.marginPercent}% margin (cost ₹${p.totalCost} vs price ₹${p.price}). Review supplier costs or portioning.`);
      if (!recommendations.length) recommendations = [lang === 'hi' ? 'Sabhi recipe-linked dishes threshold ke upar hain.' : 'All recipe-linked dishes are above your configured threshold.'];
    }
  } else if (intent === 'inventory_stock') {
    const lowRes = await db.query(
      `SELECT b."Name" AS branch, ing."Name" AS ingredient, ing."Unit" AS unit,
         s."Quantity"::float8 AS qty, s."MinLevel"::float8 AS min, s."DailyDemand"::float8 AS demand,
         s."ExpiryDate" AS expiry
       FROM "RestaurantIngredientStock" s
       JOIN "Branches" b ON b."Id" = s."BranchId"
       JOIN "RestaurantIngredients" ing ON ing."Id" = s."IngredientId"
       WHERE s."OwnerId" = $1
       ORDER BY (s."MinLevel" - s."Quantity") DESC LIMIT 15`,
      [ownerId],
    );
    if (!lowRes.rowCount) {
      summary = lang === 'hi'
        ? 'Kal kitna stock purchase karna chahiye — iske liye abhi Food Rescue mein branch ingredient stock aur daily demand add karna hoga.'
        : 'To estimate tomorrow’s stock purchases, log branch ingredient stock, minimum levels, and daily demand in Food Rescue.';
      dataStatus = 'insufficient';
    } else {
      const suggestions = lowRes.rows.map(r => {
        const needed = Math.max(0, round2(Math.max(r.min, r.demand * 2) - r.qty));
        return { ...r, suggestedPurchase: needed };
      }).filter(r => r.suggestedPurchase > 0);
      summary = suggestions.length
        ? (lang === 'hi'
          ? `${suggestions.length} ingredients ke liye restock/purchase ki zaroorat hai.`
          : `${suggestions.length} ingredient(s) need replenishment based on min levels and 2-day demand coverage.`)
        : (lang === 'hi' ? 'Abhi sabhi tracked ingredients minimum stock ke upar hain.' : 'All tracked ingredients are currently above minimum stock levels.');
      chart = suggestions.slice(0, 6).map(s => ({ label: `${s.ingredient} (${s.branch})`, value: s.suggestedPurchase, unit: s.unit }));
      explanation = 'Suggested purchase = max(minLevel, dailyDemand × 2 days) − currentStock.';
      confidence = 'Medium';
      recommendations = suggestions.slice(0, 5).map(s => `${s.branch}: ${s.ingredient} — ${s.suggestedPurchase} ${s.unit} (current: ${s.qty})`);
    }
  } else if (intent === 'wastage') {
    const sorted = [...branches].sort((a, b) => b.wastage30 - a.wastage30);
    const total = round2(sorted.reduce((s, b) => s + b.wastage30, 0));
    if (total === 0) {
      summary = lang === 'hi'
        ? 'Pichhle 30 din mein koi food wastage log nahi hui hai.'
        : 'No food wastage has been logged in the last 30 days.';
      dataStatus = 'insufficient';
      recommendations = [lang === 'hi' ? 'Food Rescue page par expiry/spoilage logs record karna shuru karein.' : 'Start recording expiry and spoilage events in Food Rescue for wastage tracking.'];
    } else {
      const top = sorted[0];
      summary = lang === 'hi'
        ? `"${top.name}" mein sabse zyada food wastage hui hai: ₹${top.wastage30} (${top.wastageEvents30} events, total ₹${total}).`
        : `"${top.name}" has the highest food wastage: ₹${top.wastage30} (${top.wastageEvents30} events out of ₹${total} total).`;
      chart = sorted.map(b => ({ label: b.name, value: b.wastage30, unit: 'INR' }));
      explanation = 'Sum of EstimatedCost in RestaurantWastageLogs for the past 30 days per branch.';
      confidence = 'High';
      recommendations = [lang === 'hi' ? `${top.name} ke near-expiry ingredients ko dusri branch mein transfer ya prep par-level kam karein.` : `Review near-expiry batches and lower prep par levels at ${top.name}.`];
    }
  } else if (intent === 'sales_comparison') {
    const periodRes = await db.query(
      `SELECT
         COALESCE(SUM("Total") FILTER (WHERE "CreatedAtUtc" >= NOW() - INTERVAL '30 days' AND "Status" <> 'Cancelled'), 0)::float8 AS current30,
         COUNT(*) FILTER (WHERE "CreatedAtUtc" >= NOW() - INTERVAL '30 days' AND "Status" <> 'Cancelled')::int AS currentOrders,
         COALESCE(SUM("Total") FILTER (WHERE "CreatedAtUtc" >= NOW() - INTERVAL '60 days' AND "CreatedAtUtc" < NOW() - INTERVAL '30 days' AND "Status" <> 'Cancelled'), 0)::float8 AS prev30,
         COUNT(*) FILTER (WHERE "CreatedAtUtc" >= NOW() - INTERVAL '60 days' AND "CreatedAtUtc" < NOW() - INTERVAL '30 days' AND "Status" <> 'Cancelled')::int AS prevOrders
       FROM "RestaurantOrders" WHERE "OwnerId" = $1`,
      [ownerId],
    );
    const p = periodRes.rows[0];
    if (p.currentOrders === 0 && p.prevOrders === 0) {
      summary = lang === 'hi'
        ? 'Comparison ke liye pichhle 60 din mein koi orders recorded nahi hain.'
        : 'There are no recorded orders in the past 60 days to compare month-over-month sales.';
      dataStatus = 'insufficient';
    } else {
      const diff = round2(p.current30 - p.prev30);
      const pct = p.prev30 > 0 ? round2((diff / p.prev30) * 100) : null;
      summary = lang === 'hi'
        ? `Pichhle 30 din sales ₹${p.current30} (${p.currentOrders} orders) vs usse pehle ₹${p.prev30} (${p.prevOrders} orders)${pct !== null ? ` (${pct >= 0 ? '+' : ''}${pct}%)` : ''}.`
        : `Last 30 days sales: ₹${p.current30} (${p.currentOrders} orders) vs prior 30 days: ₹${p.prev30} (${p.prevOrders} orders)${pct !== null ? ` (${pct >= 0 ? '+' : ''}${pct}%)` : ''}.`;
      chart = branches.map(b => ({ label: b.name, value: b.revenue30, unit: 'INR' }));
      explanation = 'Compares sum of non-cancelled RestaurantOrders.Total across two consecutive 30-day UTC windows.';
      confidence = p.prevOrders >= 5 && p.currentOrders >= 5 ? 'High' : 'Low';
      recommendations = [
        pct !== null && pct < 0
          ? (lang === 'hi' ? 'Orders drop hue hain — delayed orders, low-margin combos aur branch ratings check karein.' : 'Revenue dipped — inspect delayed orders, menu ratings, and discount effectiveness.')
          : (lang === 'hi' ? 'Business Time Machine mein naye combos simulate karein growth ke liye.' : 'Use Business Time Machine to simulate combo or hour-extension scenarios.'),
      ];
    }
  } else if (intent === 'recommendations') {
    const recs = await db.query(
      `SELECT "Title" AS title, "RecommendedAction" AS action FROM "RestaurantBrainRecommendations"
       WHERE "OwnerId" = $1 AND "Status" = 'Pending' ORDER BY "CreatedAtUtc" DESC LIMIT 5`,
      [ownerId],
    );
    if (recs.rowCount) {
      summary = lang === 'hi'
        ? `Aapke business ke liye ${recs.rowCount} priority AI suggestions ready hain.`
        : `Here are your top ${recs.rowCount} pending data-backed improvement suggestions.`;
      recommendations = recs.rows.map(r => `${r.title}: ${r.action}`);
      confidence = 'Medium';
    } else {
      summary = lang === 'hi'
        ? 'Abhi koi pending recommendation nahi hai. Control Center se "Scan Insights" chalayein.'
        : 'No pending recommendations right now. Click "Generate Insights" in Control Center after adding orders, recipes, or stock.';
      dataStatus = 'insufficient';
    }
    explanation = 'Derived directly from pending explainable records in RestaurantBrainRecommendations.';
  } else if (intent === 'unknown') {
    summary = lang === 'hi'
      ? 'Is sawaal ka jawab main abhi nahi de sakta. Profit, stock, wastage, sales ya kitchen time ke baare mein poochhiye.'
      : 'I cannot answer that yet. Ask about profit, stock, wastage, sales or kitchen time.';
    dataStatus = 'insufficient';
  } else {
    const totalRev = round2(branches.reduce((s, b) => s + b.revenue30, 0));
    const totalOrd = branches.reduce((s, b) => s + b.orders30, 0);
    summary = lang === 'hi'
      ? `Aapke ${branches.length} branch(es) mein pichhle 30 din mein ${totalOrd} orders aur ₹${totalRev} revenue record hua hai.`
      : `Across ${branches.length} branch(es), you recorded ${totalOrd} orders and ₹${totalRev} revenue in the last 30 days.`;
    chart = branches.map(b => ({ label: b.name, value: b.revenue30, unit: 'INR' }));
    explanation = 'Live SQL aggregation across authorized Branches and non-cancelled RestaurantOrders.';
    confidence = totalOrd >= 10 ? 'High' : totalOrd > 0 ? 'Medium' : 'Low';
    recommendations = [
      lang === 'hi'
        ? 'Aap poochh sakte hain: "Aaj kis branch ka profit sabse zyada hai?", "Kaunsi branch mein wastage zyada hai?", ya "Kal kitna stock purchase karna chahiye?"'
        : 'Try asking: "Which branch has the highest profit?", "Which branch has the most wastage?", or "What stock should I buy tomorrow?"',
    ];
  }

  const answer = {
    question: q,
    language: lang,
    intent,
    summary,
    explanation,
    recommendations,
    chart,
    confidence,
    dataStatus,
    dataFreshnessUtc: freshness,
  };

  await db.query(
    `INSERT INTO "RestaurantBrainQueries" ("Id", "OwnerId", "Language", "Question", "Intent", "AnswerJson")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::jsonb)`,
    [ownerId, lang, q, intent, JSON.stringify(answer)],
  );
  return answer;
}

export async function handleBrain({ method, path, body, ownerId, pool, transaction }) {
  if (!path.startsWith('brain/')) return null;
  try {
    if (path === 'brain/control-center' && method === 'GET') {
      return { status: 200, data: await computeControlCenter(pool, ownerId) };
    }
    if (path === 'brain/settings' && method === 'GET') {
      return { status: 200, data: await getBrainSettings(pool, ownerId) };
    }
    if (path === 'brain/settings' && method === 'PUT') {
      const b = body || {};
      const num = (v, min, max, fallback) => (v === undefined ? fallback : (typeof v === 'number' && v >= min && v <= max ? v : fail(400, 'Invalid setting value.')));
      const curr = await getBrainSettings(pool, ownerId);
      const aiEnabled = typeof b.aiEnabled === 'boolean' ? b.aiEnabled : curr.aiEnabled;
      const minMarginPercent = num(b.minMarginPercent, 0, 99, curr.minMarginPercent);
      const defaultTransactionFeePercent = num(b.defaultTransactionFeePercent, 0, 25, curr.defaultTransactionFeePercent);
      const defaultVariableCostPercent = num(b.defaultVariableCostPercent, 0, 60, curr.defaultVariableCostPercent);
      const maxAutoCompensation = num(b.maxAutoCompensation, 0, 100000, curr.maxAutoCompensation);
      const briefingLanguage = ['en', 'hi', 'both'].includes(b.briefingLanguage) ? b.briefingLanguage : curr.briefingLanguage;
      const briefingHour = Number.isInteger(b.briefingHour) && b.briefingHour >= 0 && b.briefingHour <= 23 ? b.briefingHour : curr.briefingHour;
      const briefingChannel = 'in_app';
      const kitchenStationCapacity = Number.isInteger(b.kitchenStationCapacity) && b.kitchenStationCapacity >= 1 && b.kitchenStationCapacity <= 50 ? b.kitchenStationCapacity : curr.kitchenStationCapacity;
      const activeKitchenStaff = Number.isInteger(b.activeKitchenStaff) && b.activeKitchenStaff >= 1 && b.activeKitchenStaff <= 100 ? b.activeKitchenStaff : curr.activeKitchenStaff;
      const dataSharingConsent = typeof b.dataSharingConsent === 'boolean' ? b.dataSharingConsent : curr.dataSharingConsent;

      const externalAiConsent = typeof b.externalAiConsent === 'boolean' ? b.externalAiConsent : curr.externalAiConsent;

      const saved = await transaction(async db => {
        await db.query(
          `INSERT INTO "RestaurantSettings" ("OwnerId", "AiEnabled", "TaxRate", "MinMarginPercent",
             "DefaultTransactionFeePercent", "DefaultVariableCostPercent", "MaxAutoCompensation",
             "BriefingLanguage", "BriefingHour", "BriefingChannel", "KitchenStationCapacity",
             "ActiveKitchenStaff", "DataSharingConsent", "UpdatedAtUtc")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
           ON CONFLICT ("OwnerId") DO UPDATE SET
             "AiEnabled" = EXCLUDED."AiEnabled",
             "MinMarginPercent" = EXCLUDED."MinMarginPercent",
             "DefaultTransactionFeePercent" = EXCLUDED."DefaultTransactionFeePercent",
             "DefaultVariableCostPercent" = EXCLUDED."DefaultVariableCostPercent",
             "MaxAutoCompensation" = EXCLUDED."MaxAutoCompensation",
             "BriefingLanguage" = EXCLUDED."BriefingLanguage",
             "BriefingHour" = EXCLUDED."BriefingHour",
             "BriefingChannel" = EXCLUDED."BriefingChannel",
             "KitchenStationCapacity" = EXCLUDED."KitchenStationCapacity",
             "ActiveKitchenStaff" = EXCLUDED."ActiveKitchenStaff",
             "DataSharingConsent" = EXCLUDED."DataSharingConsent",
             "UpdatedAtUtc" = NOW()`,
          [ownerId, aiEnabled, curr.taxRate, minMarginPercent, defaultTransactionFeePercent,
            defaultVariableCostPercent, maxAutoCompensation, briefingLanguage, briefingHour,
            briefingChannel, kitchenStationCapacity, activeKitchenStaff, dataSharingConsent],
        );
        await db.query(`UPDATE "RestaurantSettings" SET "ExternalAiConsent" = $2 WHERE "OwnerId" = $1`, [ownerId, externalAiConsent]);
        await audit(db, ownerId, null, 'brain.settings.updated', `aiEnabled=${aiEnabled}; minMargin=${minMarginPercent}%`);
        return getBrainSettings(db, ownerId);
      });
      return { status: 200, data: saved };
    }
    if (path === 'brain/ask' && method === 'POST') {
      return { status: 200, data: await transaction(db => answerQuestion(db, ownerId, body?.question, body?.language)) };
    }
    if (path === 'brain/queries' && method === 'GET') {
      const res = await pool.query(
        `SELECT "Id" AS id, "Language" AS language, "Question" AS question, "Intent" AS intent,
           "AnswerJson" AS answer, "CreatedAtUtc" AS "createdAtUtc"
         FROM "RestaurantBrainQueries" WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC LIMIT 25`,
        [ownerId],
      );
      return { status: 200, data: res.rows };
    }
    if (path === 'brain/recommendations/generate' && method === 'POST') {
      return { status: 200, data: await transaction(db => generateRecommendations(db, ownerId)) };
    }
    const recMatch = /^brain\/recommendations\/([^/]+)$/.exec(path);
    if (recMatch && method === 'PATCH') {
      const id = recMatch[1];
      if (!uuid.test(id)) fail(404, 'Recommendation not found.');
      const status = body?.status;
      if (!['Pending', 'Approved', 'Rejected', 'Applied'].includes(status)) fail(400, 'Invalid recommendation status.');
      const outcomeAchieved = typeof body?.outcomeAchieved === 'boolean' ? body.outcomeAchieved : null;
      const actualImpact = typeof body?.actualImpact === 'number' && Number.isFinite(body.actualImpact) ? body.actualImpact : null;
      const outcomeNotes = text(body?.outcomeNotes).slice(0, 500) || null;
      const res = await transaction(async db => {
        const updated = await db.query(
          `UPDATE "RestaurantBrainRecommendations"
           SET "Status" = $1, "OutcomeAchieved" = COALESCE($2, "OutcomeAchieved"),
             "ActualImpact" = COALESCE($3, "ActualImpact"),
             "OutcomeNotes" = COALESCE($4, "OutcomeNotes"), "UpdatedAtUtc" = NOW()
           WHERE "Id" = $5 AND "OwnerId" = $6
           RETURNING "Id" AS id, "Title" AS title, "Status" AS status,
             "OutcomeAchieved" AS "outcomeAchieved", "ActualImpact"::float8 AS "actualImpact"`,
          [status, outcomeAchieved, actualImpact, outcomeNotes, id, ownerId],
        );
        if (!updated.rowCount) fail(404, 'Recommendation not found.');
        await audit(db, ownerId, null, 'brain.recommendation.updated', `${updated.rows[0].title}; status=${status}`);
        return updated.rows[0];
      });
      return { status: 200, data: res };
    }
    if (path === 'brain/expenses' && method === 'GET') {
      const res = await pool.query(
        `SELECT e."Id" AS id, e."BranchId" AS "branchId", b."Name" AS "branchName",
           e."Title" AS title, e."Category" AS category, e."Amount"::float8 AS amount,
           to_char(e."ExpenseDate", 'YYYY-MM-DD') AS date, e."CreatedAtUtc" AS "createdAtUtc"
         FROM "RestaurantExpenses" e
         LEFT JOIN "Branches" b ON b."Id" = e."BranchId"
         WHERE e."OwnerId" = $1 ORDER BY e."ExpenseDate" DESC, e."CreatedAtUtc" DESC LIMIT 200`,
        [ownerId],
      );
      return { status: 200, data: res.rows };
    }
    if (path === 'brain/expenses' && method === 'POST') {
      const title = text(body?.title);
      const category = text(body?.category) || 'Other';
      const amount = Number(body?.amount);
      const branchId = body?.branchId && uuid.test(body.branchId) ? body.branchId : null;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body?.date || '') ? body.date : new Date().toISOString().slice(0, 10);
      if (!title || title.length > 140 || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        fail(400, 'Enter a valid expense title and amount.');
      }
      const created = await transaction(async db => {
        if (branchId) {
          const bCheck = await db.query(`SELECT 1 FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`, [branchId, ownerId]);
          if (!bCheck.rowCount) fail(404, 'Branch not found.');
        }
        const row = (await db.query(
          `INSERT INTO "RestaurantExpenses" ("Id", "OwnerId", "BranchId", "Title", "Category", "Amount", "ExpenseDate")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6::date)
           RETURNING "Id" AS id, "BranchId" AS "branchId", "Title" AS title, "Category" AS category,
             "Amount"::float8 AS amount, to_char("ExpenseDate", 'YYYY-MM-DD') AS date`,
          [ownerId, branchId, title, category, round2(amount), date],
        )).rows[0];
        await audit(db, ownerId, branchId, 'expense.created', `${title}; amount=${round2(amount)}`);
        return row;
      });
      return { status: 200, data: created };
    }
    return null;
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
