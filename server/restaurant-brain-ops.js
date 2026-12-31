// Restaurant Autopilot AI — Operational Intelligence Modules (Features 2, 3, 4, 5, 6, 7, 8, 9, 10)
import { ApiError, audit, fail, text, uuid } from './restaurant-operations.js';
import { getBrainSettings, getBranchSnapshots, loadProductCostMap, round2 } from './restaurant-brain.js';

const TRANSFER_NEXT = {
  Suggested: ['Approved', 'Rejected', 'Cancelled'],
  Approved: ['Dispatched', 'Cancelled'],
  Dispatched: ['Received', 'Cancelled'],
};

const VALID_TRIGGERS = [
  'low_ingredient_stock',
  'online_order_accepted',
  'printer_failed',
  'excess_branch_stock',
  'service_issue_feedback',
  'low_margin_order',
];

const VALID_ACTIONS = [
  'purchase_suggestion',
  'route_kitchen_station',
  'print_retry_alert',
  'recommend_transfer',
  'create_manager_task',
  'margin_alert',
];

async function requireBranch(db, ownerId, branchId) {
  if (!uuid.test(branchId || '')) fail(400, 'Select a valid branch.');
  const res = await db.query(`SELECT "Id" AS id, "Name" AS name FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`, [branchId, ownerId]);
  if (!res.rowCount) fail(404, 'Branch was not found.');
  return res.rows[0];
}

// ============================================================
// FEATURE 2: FOOD RESCUE INTELLIGENCE
// ============================================================
async function readFoodRescue(db, ownerId) {
  const branches = (await db.query(`SELECT "Id" AS id, "Name" AS name FROM "Branches" WHERE "OwnerId" = $1 AND "IsActive" ORDER BY "Name"`, [ownerId])).rows;
  const ingredients = (await db.query(`SELECT "Id" AS id, "Name" AS name, "Unit" AS unit, "CostPerUnit"::float8 AS "costPerUnit" FROM "RestaurantIngredients" WHERE "OwnerId" = $1 ORDER BY "Name"`, [ownerId])).rows;
  const stock = (await db.query(
    `SELECT s."Id" AS id, s."BranchId" AS "branchId", b."Name" AS "branchName",
       s."IngredientId" AS "ingredientId", ing."Name" AS "ingredientName", ing."Unit" AS unit,
       ing."CostPerUnit"::float8 AS "costPerUnit", s."Quantity"::float8 AS quantity,
       s."MinLevel"::float8 AS "minLevel", s."MaxCapacity"::float8 AS "maxCapacity",
       s."DailyDemand"::float8 AS "dailyDemand", to_char(s."ExpiryDate", 'YYYY-MM-DD') AS "expiryDate",
       s."StorageTemp" AS "storageTemp", s."FoodSafetyNote" AS "foodSafetyNote",
       s."UpdatedAtUtc" AS "updatedAtUtc"
     FROM "RestaurantIngredientStock" s
     JOIN "Branches" b ON b."Id" = s."BranchId"
     JOIN "RestaurantIngredients" ing ON ing."Id" = s."IngredientId"
     WHERE s."OwnerId" = $1 ORDER BY ing."Name", b."Name"`,
    [ownerId],
  )).rows;

  const today = Date.now();
  const stockWithStatus = stock.map(s => {
    const daysToExpiry = s.expiryDate ? Math.ceil((new Date(s.expiryDate).getTime() - today) / 86400_000) : null;
    const daysCover = s.dailyDemand > 0 ? round2(s.quantity / s.dailyDemand) : null;
    const tags = [];
    if (s.minLevel > 0 && s.quantity < s.minLevel) tags.push('Shortage');
    if (daysToExpiry !== null && daysToExpiry <= 3) tags.push(daysToExpiry < 0 ? 'Expired' : 'Near Expiry');
    if (daysCover !== null && daysCover > 7) tags.push('Excess');
    if (s.maxCapacity > 0 && s.quantity > s.maxCapacity * 0.9) tags.push('High Utilization');
    if (s.dailyDemand === 0 && s.quantity > 0) tags.push('Slow Moving');
    return { ...s, daysToExpiry, daysCover, tags };
  });

  // Compute cross-branch rescue recommendations mathematically
  const matches = [];
  const byIngredient = new Map();
  for (const row of stockWithStatus) {
    if (!byIngredient.has(row.ingredientId)) byIngredient.set(row.ingredientId, []);
    byIngredient.get(row.ingredientId).push(row);
  }
  for (const rows of byIngredient.values()) {
    const donors = rows.filter(r => r.quantity > Math.max(r.minLevel, r.dailyDemand * 2) && (r.daysToExpiry === null || r.daysToExpiry >= 1));
    const receivers = rows.filter(r => r.quantity < Math.max(r.minLevel, r.dailyDemand * 2));
    for (const d of donors) {
      for (const r of receivers) {
        if (d.branchId === r.branchId) continue;
        const surplus = d.quantity - Math.max(d.minLevel, d.dailyDemand * 1.5);
        const deficit = Math.max(r.minLevel, r.dailyDemand * 2) - r.quantity;
        const room = r.maxCapacity > 0 ? Math.max(0, r.maxCapacity - r.quantity) : deficit;
        const transferQty = round2(Math.min(surplus, deficit, room));
        if (transferQty <= 0) continue;
        const value = round2(transferQty * d.costPerUnit);
        const estTransport = round2(Math.min(250, Math.max(40, value * 0.1)));
        const estSavings = round2(value - estTransport);
        if (estSavings <= 0) continue;
        matches.push({
          ingredientId: d.ingredientId,
          ingredientName: d.ingredientName,
          unit: d.unit,
          fromBranchId: d.branchId,
          fromBranchName: d.branchName,
          toBranchId: r.branchId,
          toBranchName: r.branchName,
          quantity: transferQty,
          ingredientValue: value,
          estimatedTransportCost: estTransport,
          estimatedSavings: estSavings,
          estimatedTransferMinutes: 45,
          storageMatch: d.storageTemp === r.storageTemp,
          expiryDate: d.expiryDate,
          daysToExpiry: d.daysToExpiry,
          reason: d.daysToExpiry !== null && d.daysToExpiry <= 3
            ? `Near-expiry at ${d.branchName} (${d.daysToExpiry}d left), shortage at ${r.branchName}`
            : `Excess stock at ${d.branchName}, predicted shortage at ${r.branchName}`,
        });
      }
    }
  }

  const transfers = (await db.query(
    `SELECT t."Id" AS id, t."FromBranchId" AS "fromBranchId", fb."Name" AS "fromBranchName",
       t."ToBranchId" AS "toBranchId", tb."Name" AS "toBranchName",
       t."IngredientId" AS "ingredientId", ing."Name" AS "ingredientName", ing."Unit" AS unit,
       t."Quantity"::float8 AS quantity, t."EstimatedTransportCost"::float8 AS "estimatedTransportCost",
       t."EstimatedSavings"::float8 AS "estimatedSavings",
       t."EstimatedTransferMinutes"::int AS "estimatedTransferMinutes",
       t."FoodSafetyVerified" AS "foodSafetyVerified", t."Reason" AS reason,
       t."Status" AS status, t."Notes" AS notes,
       t."CreatedAtUtc" AS "createdAtUtc", t."ApprovedAtUtc" AS "approvedAtUtc",
       t."DispatchedAtUtc" AS "dispatchedAtUtc", t."ReceivedAtUtc" AS "receivedAtUtc"
     FROM "RestaurantStockTransfers" t
     JOIN "Branches" fb ON fb."Id" = t."FromBranchId"
     JOIN "Branches" tb ON tb."Id" = t."ToBranchId"
     JOIN "RestaurantIngredients" ing ON ing."Id" = t."IngredientId"
     WHERE t."OwnerId" = $1 ORDER BY t."CreatedAtUtc" DESC LIMIT 50`,
    [ownerId],
  )).rows;

  const wastage = (await db.query(
    `SELECT w."Id" AS id, b."Name" AS "branchName", ing."Name" AS "ingredientName",
       p."Name" AS "productName", w."Quantity"::float8 AS quantity, w."Unit" AS unit,
       w."EstimatedCost"::float8 AS "estimatedCost", w."Reason" AS reason,
       w."Notes" AS notes, w."LoggedAtUtc" AS "loggedAtUtc"
     FROM "RestaurantWastageLogs" w
     JOIN "Branches" b ON b."Id" = w."BranchId"
     LEFT JOIN "RestaurantIngredients" ing ON ing."Id" = w."IngredientId"
     LEFT JOIN "RestaurantProducts" p ON p."Id" = w."ProductId"
     WHERE w."OwnerId" = $1 ORDER BY w."LoggedAtUtc" DESC LIMIT 50`,
    [ownerId],
  )).rows;

  return {
    branches,
    ingredients,
    stock: stockWithStatus,
    recommendedTransfers: matches,
    transfers,
    wastage,
    impactSummary: {
      totalWastageLogged30d: round2(wastage.reduce((s, w) => s + w.estimatedCost, 0)),
      avoidedCostRealized: round2(transfers.filter(t => t.status === 'Received').reduce((s, t) => s + t.estimatedSavings, 0)),
      avoidedCostPotential: round2(matches.reduce((s, m) => s + m.estimatedSavings, 0)),
    },
  };
}

// ============================================================
// FEATURE 3: LIVE PROFIT GUARDIAN
// ============================================================
async function readProfitGuardian(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  const costMap = await loadProductCostMap(db, ownerId, settings);
  const products = [...costMap.values()].filter(p => p.isActive);

  const alerts = [];
  for (const p of products) {
    if (!p.hasRecipe) continue;
    if (p.contributionMargin < 0) {
      alerts.push({ severity: 'High', type: 'Negative Margin', title: p.name, detail: `Losing ₹${Math.abs(p.contributionMargin)} per unit (${p.marginPercent}%)` });
    } else if (p.marginPercent < p.minMarginThreshold) {
      alerts.push({ severity: 'Medium', type: 'Low Margin', title: p.name, detail: `Margin ${p.marginPercent}% is below threshold ${p.minMarginThreshold}%` });
    }
  }

  const recentOrders = await db.query(
    `SELECT o."Id" AS id, o."OrderNumber" AS number, b."Name" AS "branchName",
       o."Subtotal"::float8 AS subtotal, COALESCE(o."DiscountAmount", 0)::float8 AS discount,
       COALESCE(o."TransactionCharge", 0)::float8 AS "txCharge",
       COALESCE(o."RefundAmount", 0)::float8 AS refund, o."Total"::float8 AS total,
       o."CreatedAtUtc" AS "createdAtUtc",
       (SELECT json_agg(json_build_object('productId', i."ProductId", 'name', i."ProductName", 'quantity', i."Quantity", 'lineTotal', i."LineTotal"::float8))
         FROM "RestaurantOrderItems" i WHERE i."OrderId" = o."Id") AS items
     FROM "RestaurantOrders" o
     JOIN "Branches" b ON b."Id" = o."BranchId"
     WHERE o."OwnerId" = $1 AND o."Status" <> 'Cancelled'
     ORDER BY o."CreatedAtUtc" DESC LIMIT 40`,
    [ownerId],
  );

  const orderProfits = recentOrders.rows.map(o => {
    let knownCost = 0;
    let missingCount = 0;
    for (const item of o.items || []) {
      const m = costMap.get(item.productId);
      if (m?.hasRecipe) {
        knownCost += (m.ingredientCost + m.packagingCost + m.estimatedVariableCost) * item.quantity;
      } else {
        missingCount += 1;
      }
    }
    const discountPct = o.subtotal > 0 ? round2((o.discount / o.subtotal) * 100) : 0;
    if (discountPct >= 20) {
      alerts.push({ severity: 'Medium', type: 'High Discount', title: o.number, detail: `${discountPct}% discount (₹${o.discount}) applied at ${o.branchName}` });
    }
    const complete = missingCount === 0 && (o.items || []).length > 0;
    const netMargin = complete ? round2(o.subtotal - o.discount - knownCost - o.txCharge - o.refund) : null;
    const netMarginPct = complete && o.subtotal > 0 ? round2((netMargin / o.subtotal) * 100) : null;
    if (complete && netMargin < 0) {
      alerts.push({ severity: 'High', type: 'Negative Margin Order', title: o.number, detail: `Order yielded ₹${netMargin} net contribution at ${o.branchName}` });
    }
    return {
      ...o,
      discountPct,
      knownCost: complete ? round2(knownCost) : null,
      contributionMargin: netMargin,
      marginPercent: netMarginPct,
      missingRecipes: missingCount,
    };
  });

  return {
    settings,
    products,
    orderProfits,
    alerts,
    notice: 'Profit Guardian never automatically changes product prices.',
  };
}

// ============================================================
// FEATURE 4: TASTE CONSISTENCY INTELLIGENCE
// ============================================================
async function readTasteConsistency(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  const costMap = await loadProductCostMap(db, ownerId, settings);
  const products = [...costMap.values()].filter(p => p.isActive);
  const branches = (await db.query(`SELECT "Id" AS id, "Name" AS name FROM "Branches" WHERE "OwnerId" = $1 AND "IsActive" ORDER BY "Name"`, [ownerId])).rows;
  const deviations = (await db.query(
    `SELECT d."Id" AS id, b."Name" AS "branchName", d."BranchId" AS "branchId",
       p."Name" AS "productName", d."ProductId" AS "productId",
       d."RecipeVersion" AS "recipeVersion", d."DeviationType" AS "deviationType",
       d."ExpectedValue" AS "expectedValue", d."ActualValue" AS "actualValue",
       d."Severity" AS severity, d."ChecklistPassed" AS "checklistPassed",
       d."Notes" AS notes, d."LoggedAtUtc" AS "loggedAtUtc"
     FROM "RestaurantRecipeDeviations" d
     JOIN "Branches" b ON b."Id" = d."BranchId"
     JOIN "RestaurantProducts" p ON p."Id" = d."ProductId"
     WHERE d."OwnerId" = $1 ORDER BY d."LoggedAtUtc" DESC LIMIT 60`,
    [ownerId],
  )).rows;

  const branchReport = branches.map(b => {
    const bd = deviations.filter(d => d.branchId === b.id);
    const passed = bd.filter(d => d.checklistPassed).length;
    const score = bd.length ? Math.round((passed / bd.length) * 100) : null;
    return { branchId: b.id, branchName: b.name, totalChecks: bd.length, checklistPassRate: score, highSeverity: bd.filter(d => d.severity === 'High').length };
  });

  return { products, branches, deviations, branchReport };
}

// ============================================================
// FEATURE 5: CUSTOMER TASTE DNA
// ============================================================
async function readCustomers(db, ownerId) {
  const rows = (await db.query(
    `SELECT c."Id" AS id, c."DisplayName" AS "displayName", c."Phone" AS phone, c."Email" AS email,
       c."PreferredBranchId" AS "preferredBranchId", b."Name" AS "preferredBranchName",
       c."DietaryPreference" AS "dietaryPreference", c."OfferPreference" AS "offerPreference",
       c."FavoriteNotes" AS "favoriteNotes", c."PersonalizationOptIn" AS "personalizationOptIn",
       c."ConsentUpdatedAtUtc" AS "consentUpdatedAtUtc",
       (SELECT COUNT(*)::int FROM "RestaurantOrders" o WHERE o."CustomerId" = c."Id" AND o."Status" <> 'Cancelled') AS "orderCount",
       (SELECT COALESCE(SUM(o."Total"), 0)::float8 FROM "RestaurantOrders" o WHERE o."CustomerId" = c."Id" AND o."Status" <> 'Cancelled') AS "totalSpend"
     FROM "RestaurantCustomers" c
     LEFT JOIN "Branches" b ON b."Id" = c."PreferredBranchId"
     WHERE c."OwnerId" = $1 ORDER BY c."UpdatedAtUtc" DESC LIMIT 200`,
    [ownerId],
  )).rows;
  return rows;
}

async function readCustomerDna(db, ownerId, customerId) {
  const c = (await db.query(
    `SELECT "Id" AS id, "DisplayName" AS "displayName", "DietaryPreference" AS "dietaryPreference",
       "OfferPreference" AS "offerPreference", "FavoriteNotes" AS "favoriteNotes",
       "PersonalizationOptIn" AS "personalizationOptIn", "PreferredBranchId" AS "preferredBranchId"
     FROM "RestaurantCustomers" WHERE "Id" = $1 AND "OwnerId" = $2`,
    [customerId, ownerId],
  )).rows[0];
  if (!c) fail(404, 'Customer profile not found.');
  if (!c.personalizationOptIn) {
    return { customer: c, optedOut: true, message: 'Customer has opted out of personalization. Taste DNA profiling is disabled.' };
  }
  const history = (await db.query(
    `SELECT i."ProductId" AS "productId", i."ProductName" AS name, p."Category" AS category,
       SUM(i."Quantity")::int AS "qtyTotal", COUNT(DISTINCT o."Id")::int AS "orderCount"
     FROM "RestaurantOrders" o
     JOIN "RestaurantOrderItems" i ON i."OrderId" = o."Id"
     LEFT JOIN "RestaurantProducts" p ON p."Id" = i."ProductId"
     WHERE o."OwnerId" = $1 AND o."CustomerId" = $2 AND o."Status" <> 'Cancelled'
     GROUP BY i."ProductId", i."ProductName", p."Category"
     ORDER BY "qtyTotal" DESC LIMIT 10`,
    [ownerId, customerId],
  )).rows;
  const favCategories = [...new Set(history.map(h => h.category).filter(Boolean))];
  const recommended = favCategories.length
    ? (await db.query(
      `SELECT "Id" AS id, "Name" AS name, "Category" AS category, "Price"::float8 AS price
       FROM "RestaurantProducts"
       WHERE "OwnerId" = $1 AND "IsActive" AND "Category" = ANY($2::text[])
       LIMIT 5`,
      [ownerId, favCategories],
    )).rows
    : [];
  return {
    customer: c,
    optedOut: false,
    favoriteProducts: history.slice(0, 5),
    favoriteCategories: favCategories,
    recommendations: recommended,
    privacyNote: 'Built strictly from voluntarily provided details and permitted order history. No sensitive characteristics inferred.',
  };
}

// ============================================================
// FEATURE 6: PROMISE ENGINE (ETA & ACCURACY)
// ============================================================
async function readPromiseEngine(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  const branches = (await db.query(`SELECT "Id" AS id, "Name" AS name FROM "Branches" WHERE "OwnerId" = $1 AND "IsActive" ORDER BY "Name"`, [ownerId])).rows;
  const metrics = (await db.query(
    `SELECT b."Id" AS "branchId", b."Name" AS "branchName",
       COUNT(o."Id") FILTER (WHERE o."Status" IN ('Pending','Preparing'))::int AS "activeQueue",
       COUNT(o."Id") FILTER (WHERE o."PromisedPrepMinutes" IS NOT NULL AND o."ActualPrepMinutes" IS NOT NULL)::int AS "measuredOrders",
       COUNT(o."Id") FILTER (WHERE o."PromisedPrepMinutes" IS NOT NULL AND o."ActualPrepMinutes" IS NOT NULL AND o."ActualPrepMinutes" <= o."PromisedPrepMinutes")::int AS "onTimeOrders",
       AVG(o."ActualPrepMinutes") FILTER (WHERE o."ActualPrepMinutes" IS NOT NULL)::float8 AS "avgActualMinutes",
       AVG(o."PromisedPrepMinutes") FILTER (WHERE o."PromisedPrepMinutes" IS NOT NULL)::float8 AS "avgPromisedMinutes"
     FROM "Branches" b
     LEFT JOIN "RestaurantOrders" o ON o."BranchId" = b."Id" AND o."OwnerId" = b."OwnerId"
     WHERE b."OwnerId" = $1
     GROUP BY b."Id", b."Name" ORDER BY b."Name"`,
    [ownerId],
  )).rows.map(m => ({
    ...m,
    accuracyPercent: m.measuredOrders > 0 ? round2((m.onTimeOrders / m.measuredOrders) * 100) : null,
    avgActualMinutes: m.avgActualMinutes !== null ? round2(m.avgActualMinutes) : null,
    avgPromisedMinutes: m.avgPromisedMinutes !== null ? round2(m.avgPromisedMinutes) : null,
  }));
  const products = (await db.query(
    `SELECT "Id" AS id, "Name" AS name, COALESCE("StandardPrepMinutes", 12)::int AS "prepMinutes",
       COALESCE("DishComplexity", 'Medium') AS complexity, COALESCE("KitchenStation", 'Main Kitchen') AS "kitchenStation"
     FROM "RestaurantProducts" WHERE "OwnerId" = $1 AND "IsActive" ORDER BY "Name"`,
    [ownerId],
  )).rows;
  return { settings, branches, metrics, products };
}

// ============================================================
// FEATURE 7: BUSINESS TIME MACHINE SIMULATOR
// ============================================================
async function runSimulation(db, ownerId, body) {
  const settings = await getBrainSettings(db, ownerId);
  const branches = await getBranchSnapshots(db, ownerId, settings);
  const scenarioType = text(body?.scenarioType) || 'discount';
  const branchId = body?.branchId && uuid.test(body.branchId) ? body.branchId : null;
  const scoped = branchId ? branches.filter(b => b.id === branchId) : branches;

  const baseRevenue = round2(scoped.reduce((s, b) => s + b.revenue30, 0));
  const baseOrders = scoped.reduce((s, b) => s + b.orders30, 0);
  const margins = scoped.filter(b => b.marginPercent30 !== null);
  const baseMarginPct = margins.length
    ? round2(margins.reduce((s, b) => s + b.marginPercent30, 0) / margins.length)
    : settings.minMarginPercent;
  const baseCostPct = 100 - baseMarginPct;
  const param = Number(body?.value ?? 10);
  if (!Number.isFinite(param) || param < -90 || param > 500) fail(400, 'Enter a valid simulation parameter.');

  let title;
  let expectedRev;
  let expectedCost;
  let assumptions;
  let risks;

  if (scenarioType === 'discount') {
    const discPct = Math.max(0, Math.min(60, param));
    title = `Offer ${discPct}% discount`;
    const demandLift = discPct * 1.4; // illustrative elasticity
    expectedRev = round2(baseRevenue * (1 + demandLift / 100) * (1 - discPct / 100));
    expectedCost = round2((baseRevenue * (1 + demandLift / 100) * baseCostPct) / 100);
    assumptions = `Assumes 1.4% volume lift per 1% discount from historical ₹${baseRevenue} 30-day revenue baseline.`;
    risks = ['Discount may attract bargain hunters who do not repeat.', 'Higher order volume increases kitchen load and packaging costs.'];
  } else if (scenarioType === 'ingredient_cost') {
    const incPct = param;
    title = `Ingredient costs change ${incPct >= 0 ? '+' : ''}${incPct}%`;
    expectedRev = baseRevenue;
    expectedCost = round2(((baseRevenue * baseCostPct) / 100) * (1 + incPct / 100));
    assumptions = `Holds selling prices and volume constant at ₹${baseRevenue} baseline while scaling variable cost by ${incPct}%.`;
    risks = ['Sustained cost inflation erodes contribution margin unless recipes or vendor rates are renegotiated.'];
  } else if (scenarioType === 'extend_hours') {
    const extraHours = Math.max(0, Math.min(8, param));
    title = `Extend business hours by ${extraHours}h/day`;
    const liftPct = extraHours * 6;
    expectedRev = round2(baseRevenue * (1 + liftPct / 100));
    expectedCost = round2(((expectedRev * baseCostPct) / 100) + extraHours * 3500);
    assumptions = `Assumes 6% sales lift per extra hour and ₹3,500/month extra utility & staff cost per hour.`;
    risks = ['Staff fatigue and low late-night footfall can reduce net contribution.'];
  } else if (scenarioType === 'new_combo') {
    const comboPrice = Math.max(50, param);
    title = `Launch new combo at ₹${comboPrice}`;
    const estUnits = Math.max(10, Math.round((baseOrders || 30) * 0.25));
    expectedRev = round2(baseRevenue + estUnits * comboPrice);
    expectedCost = round2(((baseRevenue * baseCostPct) / 100) + estUnits * comboPrice * 0.62);
    assumptions = `Assumes 25% of orders adopt the combo (${estUnits} units/30d) at estimated 38% combo margin.`;
    risks = ['Combo may cannibalize higher-margin standalone dishes.'];
  } else if (scenarioType === 'delivery_charge') {
    const feeDelta = param;
    title = `Change delivery charge by ₹${feeDelta}`;
    const impactedOrders = Math.round((baseOrders || 30) * 0.35);
    const churnFactor = feeDelta > 0 ? Math.max(0.7, 1 - feeDelta * 0.004) : 1.05;
    expectedRev = round2(baseRevenue * churnFactor + impactedOrders * feeDelta);
    expectedCost = round2((expectedRev * baseCostPct) / 100);
    assumptions = 'Assumes 35% of orders are delivery and mild demand elasticity to fee changes.';
    risks = ['Higher delivery fees can reduce order conversion on repeat customers.'];
  } else {
    title = `Open new branch (${param}% of current scale)`;
    const scale = Math.max(10, Math.min(200, param)) / 100;
    expectedRev = round2(baseRevenue * (1 + scale));
    expectedCost = round2((expectedRev * baseCostPct) / 100 + 85000);
    assumptions = `Assumes new branch matches ${Math.round(scale * 100)}% of baseline sales with ₹85,000/month fixed launch overhead estimate.`;
    risks = ['Ramp-up period may take 3–6 months before break-even.', 'Requires recipe consistency and trained kitchen staff.'];
  }

  const expectedMargin = round2(expectedRev - expectedCost);
  const results = {
    isEstimate: true,
    disclaimer: 'Simulated results are estimates based on historical data and assumptions — NOT guaranteed outcomes.',
    baseline: { revenue30: baseRevenue, orders30: baseOrders, marginPercentUsed: baseMarginPct, usingFallbackMargin: margins.length === 0 },
    expected: { revenue: expectedRev, cost: expectedCost, contributionMargin: expectedMargin },
    bestCase: { revenue: round2(expectedRev * 1.15), cost: round2(expectedCost * 0.96), contributionMargin: round2(expectedRev * 1.15 - expectedCost * 0.96) },
    worstCase: { revenue: round2(expectedRev * 0.85), cost: round2(expectedCost * 1.06), contributionMargin: round2(expectedRev * 0.85 - expectedCost * 1.06) },
    assumptions,
    risks,
  };

  const saved = (await db.query(
    `INSERT INTO "RestaurantSimulations" ("Id", "OwnerId", "BranchId", "ScenarioType", "Title", "InputsJson", "ResultsJson")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::jsonb, $6::jsonb)
     RETURNING "Id" AS id, "ScenarioType" AS "scenarioType", "Title" AS title,
       "InputsJson" AS inputs, "ResultsJson" AS results, "CreatedAtUtc" AS "createdAtUtc"`,
    [ownerId, branchId, scenarioType, title, JSON.stringify({ scenarioType, value: param, branchId }), JSON.stringify(results)],
  )).rows[0];
  await audit(db, ownerId, branchId, 'brain.simulation.created', title);
  return saved;
}

// ============================================================
// FEATURE 8: AUTOMATED SERVICE RECOVERY
// ============================================================
async function readRecovery(db, ownerId) {
  const settings = await getBrainSettings(db, ownerId);
  const recoveries = (await db.query(
    `SELECT r."Id" AS id, b."Name" AS "branchName", o."OrderNumber" AS "orderNumber",
       r."IssueType" AS "issueType", r."Severity" AS severity, r."Description" AS description,
       r."SuggestedAction" AS "suggestedAction", r."ProposedCompensation"::float8 AS "proposedCompensation",
       r."RequiresApproval" AS "requiresApproval", r."Status" AS status,
       r."ResolutionNotes" AS "resolutionNotes", r."CreatedAtUtc" AS "createdAtUtc"
     FROM "RestaurantServiceRecoveries" r
     JOIN "Branches" b ON b."Id" = r."BranchId"
     LEFT JOIN "RestaurantOrders" o ON o."Id" = r."OrderId"
     WHERE r."OwnerId" = $1 ORDER BY r."CreatedAtUtc" DESC LIMIT 60`,
    [ownerId],
  )).rows;
  const feedback = (await db.query(
    `SELECT f."Id" AS id, b."Name" AS "branchName", o."OrderNumber" AS "orderNumber",
       f."Rating" AS rating, f."Category" AS category, f."Comment" AS comment,
       f."CreatedAtUtc" AS "createdAtUtc"
     FROM "RestaurantFeedback" f
     JOIN "Branches" b ON b."Id" = f."BranchId"
     LEFT JOIN "RestaurantOrders" o ON o."Id" = f."OrderId"
     WHERE f."OwnerId" = $1 ORDER BY f."CreatedAtUtc" DESC LIMIT 50`,
    [ownerId],
  )).rows;
  const branches = (await db.query(`SELECT "Id" AS id, "Name" AS name FROM "Branches" WHERE "OwnerId" = $1 ORDER BY "Name"`, [ownerId])).rows;
  return { maxAutoCompensation: settings.maxAutoCompensation, recoveries, feedback, branches };
}

// ============================================================
// FEATURE 9: AI DAILY BUSINESS BRIEFING (Hindi & English)
// ============================================================
export async function generateBriefing(db, ownerId, language) {
  const settings = await getBrainSettings(db, ownerId);
  const lang = ['en', 'hi', 'both'].includes(language) ? language : settings.briefingLanguage || 'both';
  const branches = await getBranchSnapshots(db, ownerId, settings);

  const yRes = await db.query(
    `SELECT COUNT(*) FILTER (WHERE "Status" <> 'Cancelled')::int AS orders,
       COALESCE(SUM("Total") FILTER (WHERE "Status" <> 'Cancelled'), 0)::float8 AS revenue,
       COUNT(*) FILTER (WHERE "Status" = 'Cancelled')::int AS cancelled,
       COUNT(*) FILTER (WHERE "DiscountAmount" > "Subtotal" * 0.2)::int AS highDiscountOrders,
       COALESCE(SUM("RefundAmount"), 0)::float8 AS refunds
     FROM "RestaurantOrders"
     WHERE "OwnerId" = $1 AND ("CreatedAtUtc" AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 1`,
    [ownerId],
  );
  const y = yRes.rows[0];
  const totalWastage = round2(branches.reduce((s, b) => s + b.wastage30, 0));
  const lowStockCount = branches.reduce((s, b) => s + b.lowStockIngredients, 0);
  const expiringCount = branches.reduce((s, b) => s + b.expiringIngredients, 0);
  const topBranch = [...branches].sort((a, b) => b.revenue30 - a.revenue30)[0];
  const recs = (await db.query(
    `SELECT "Title" AS title, "RecommendedAction" AS action FROM "RestaurantBrainRecommendations"
     WHERE "OwnerId" = $1 AND "Status" = 'Pending' ORDER BY "CreatedAtUtc" DESC LIMIT 5`,
    [ownerId],
  )).rows;

  const summary = {
    date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    language: lang,
    channel: settings.briefingChannel,
    dataFreshnessUtc: new Date().toISOString(),
    english: {
      headline: `Yesterday: ${y.orders} orders · ₹${round2(y.revenue)} revenue`,
      points: [
        `Yesterday's performance: ${y.orders} completed/active orders, ₹${round2(y.revenue)} revenue, ${y.cancelled} cancelled.`,
        topBranch ? `Top branch (30d): ${topBranch.name} (₹${topBranch.revenue30} revenue).` : 'No branch data recorded yet.',
        `Inventory warnings: ${lowStockCount} low-stock and ${expiringCount} expiring-soon ingredients.`,
        `Food wastage (30d logged): ₹${totalWastage}.`,
        `Unusual transactions yesterday: ${y.highDiscountOrders} high-discount order(s), ₹${round2(y.refunds)} refunded.`,
        recs.length ? `Top suggestions: ${recs.map(r => r.title).join('; ')}.` : 'No pending suggestions — scan insights after recording orders.',
      ],
    },
    hindi: {
      headline: `Kal ka business: ${y.orders} orders · ₹${round2(y.revenue)} bikri`,
      points: [
        `Kal ka performance: ${y.orders} orders, ₹${round2(y.revenue)} revenue, ${y.cancelled} cancelled.`,
        topBranch ? `Top branch (30 din): ${topBranch.name} (₹${topBranch.revenue30}).` : 'Abhi koi branch data nahi hai.',
        `Inventory warnings: ${lowStockCount} kam stock wale aur ${expiringCount} jald expire hone wale ingredients.`,
        `Food wastage (30 din): ₹${totalWastage}.`,
        `Unusual transactions (kal): ${y.highDiscountOrders} high-discount orders, ₹${round2(y.refunds)} refund.`,
        recs.length ? `Top suggestions: ${recs.map(r => r.title).join('; ')}.` : 'Abhi koi pending suggestion nahi hai.',
      ],
    },
    branches: branches.map(b => ({ name: b.name, revenue30: b.revenue30, marginPercent30: b.marginPercent30, wastage30: b.wastage30, onTimeRate: b.onTimeRate })),
    topSuggestions: recs,
  };

  const saved = (await db.query(
    `INSERT INTO "RestaurantBriefings" ("Id", "OwnerId", "BriefingDate", "Language", "Channel", "SummaryJson", "GeneratedAtUtc")
     VALUES (gen_random_uuid(), $1, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, $2, $3, $4::jsonb, NOW())
     ON CONFLICT ("OwnerId", "BriefingDate", "Language")
     DO UPDATE SET "SummaryJson" = EXCLUDED."SummaryJson", "GeneratedAtUtc" = NOW()
     RETURNING "Id" AS id, to_char("BriefingDate", 'YYYY-MM-DD') AS date, "Language" AS language,
       "Channel" AS channel, "SummaryJson" AS summary, "GeneratedAtUtc" AS "generatedAtUtc"`,
    [ownerId, lang, settings.briefingChannel, JSON.stringify(summary)],
  )).rows[0];
  return saved;
}

// ============================================================
// FEATURE 10: AUTOMATION WORKFLOW ENGINE
// ============================================================
export async function runAutomations(db, ownerId, { scheduled = false } = {}) {
  const settings = await getBrainSettings(db, ownerId);
  if (!settings.aiEnabled) fail(403, 'Enable Restaurant Brain AI before running automations.');
  const rules = (await db.query(
    `SELECT * FROM "RestaurantAutomationRules" WHERE "OwnerId" = $1 AND "IsEnabled" = TRUE`,
    [ownerId],
  )).rows;
  const results = [];
  for (const rule of rules) {
    let triggered = 0;
    let summary;
    let status = rule.RequiresApproval ? 'Awaiting Approval' : 'Executed';
    if (rule.TriggerEvent === 'low_ingredient_stock') {
      const low = await db.query(
        `SELECT s."BranchId" AS "branchId", b."Name" AS branch, ing."Name" AS ing, s."Quantity"::float8 AS qty, s."MinLevel"::float8 AS min
         FROM "RestaurantIngredientStock" s
         JOIN "Branches" b ON b."Id" = s."BranchId"
         JOIN "RestaurantIngredients" ing ON ing."Id" = s."IngredientId"
         WHERE s."OwnerId" = $1 AND s."MinLevel" > 0 AND s."Quantity" < s."MinLevel"`,
        [ownerId],
      );
      triggered = low.rowCount;
      summary = triggered ? `Generated purchase suggestion for ${triggered} low-stock ingredient(s).` : 'All stock above min level.';
    } else if (rule.TriggerEvent === 'excess_branch_stock') {
      const rescue = await readFoodRescue(db, ownerId);
      triggered = rescue.recommendedTransfers.length;
      summary = triggered ? `Recommended ${triggered} cross-branch transfer(s).` : 'No economical cross-branch transfers found.';
    } else if (rule.TriggerEvent === 'service_issue_feedback') {
      const fb = await db.query(
        `SELECT COUNT(*)::int AS cnt FROM "RestaurantFeedback"
         WHERE "OwnerId" = $1 AND "Rating" <= 2 AND "CreatedAtUtc" >= NOW() - INTERVAL '7 days'`,
        [ownerId],
      );
      triggered = fb.rows[0].cnt;
      summary = triggered ? `Created manager review awareness for ${triggered} low-rating feedback item(s).` : 'No low-rating feedback in last 7d.';
    } else if (rule.TriggerEvent === 'low_margin_order') {
      const pg = await readProfitGuardian(db, ownerId);
      triggered = pg.alerts.length;
      summary = triggered ? `Flagged ${triggered} profitability alert(s).` : 'No margin alerts.';
    } else {
      summary = `Rule ready for real-time trigger: ${rule.TriggerEvent}.`;
      status = 'Executed';
    }
    if (scheduled) {
      const seen = await db.query(
        `SELECT 1 FROM "RestaurantAutomationLogs"
         WHERE "OwnerId" = $1 AND "RuleId" = $2 AND "Summary" = $3 AND "ExecutedAtUtc" > NOW() - INTERVAL '24 hours'`,
        [ownerId, rule.Id, summary],
      );
      if (!triggered || seen.rowCount) continue;
    }
    const log = (await db.query(
      `INSERT INTO "RestaurantAutomationLogs" ("Id", "OwnerId", "RuleId", "TriggerEvent", "Status", "Summary", "PayloadJson")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6::jsonb)
       RETURNING "Id" AS id, "Status" AS status, "Summary" AS summary, "ExecutedAtUtc" AS "executedAtUtc"`,
      [ownerId, rule.Id, rule.TriggerEvent, triggered ? status : 'Executed', summary, JSON.stringify({ ruleName: rule.Name, triggered })],
    )).rows[0];
    results.push({ ruleId: rule.Id, ruleName: rule.Name, ...log });
  }
  await audit(db, ownerId, null, 'automation.run', `rules=${rules.length}`);
  return { evaluated: rules.length, results };
}

export async function handleBrainOps({ method, path, body, ownerId, pool, transaction }) {
  if (!path.startsWith('brain/')) return null;
  try {
    // --- Feature 2: Food Rescue ---
    if (path === 'brain/rescue' && method === 'GET') {
      return { status: 200, data: await readFoodRescue(pool, ownerId) };
    }
    if (path === 'brain/rescue/stock' && method === 'PUT') {
      const b = body || {};
      const qty = Number(b.quantity);
      const minLevel = Number(b.minLevel ?? 0);
      const maxCap = Number(b.maxCapacity ?? 100);
      const daily = Number(b.dailyDemand ?? 0);
      if (!uuid.test(b.ingredientId || '') || qty < 0 || minLevel < 0 || maxCap < 0 || daily < 0) {
        fail(400, 'Enter valid ingredient stock values.');
      }
      const data = await transaction(async db => {
        await requireBranch(db, ownerId, b.branchId);
        const ing = await db.query(`SELECT "Name" FROM "RestaurantIngredients" WHERE "Id" = $1 AND "OwnerId" = $2`, [b.ingredientId, ownerId]);
        if (!ing.rowCount) fail(404, 'Ingredient was not found.');
        const expiry = /^\d{4}-\d{2}-\d{2}$/.test(b.expiryDate || '') ? b.expiryDate : null;
        await db.query(
          `INSERT INTO "RestaurantIngredientStock"
             ("Id", "OwnerId", "BranchId", "IngredientId", "Quantity", "MinLevel", "MaxCapacity", "DailyDemand", "ExpiryDate", "StorageTemp", "FoodSafetyNote", "LastMovedAtUtc", "UpdatedAtUtc")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, NOW(), NOW())
           ON CONFLICT ("OwnerId", "BranchId", "IngredientId") DO UPDATE SET
             "Quantity" = EXCLUDED."Quantity", "MinLevel" = EXCLUDED."MinLevel",
             "MaxCapacity" = EXCLUDED."MaxCapacity", "DailyDemand" = EXCLUDED."DailyDemand",
             "ExpiryDate" = EXCLUDED."ExpiryDate", "StorageTemp" = EXCLUDED."StorageTemp",
             "FoodSafetyNote" = EXCLUDED."FoodSafetyNote", "LastMovedAtUtc" = NOW(), "UpdatedAtUtc" = NOW()`,
          [ownerId, b.branchId, b.ingredientId, qty, minLevel, maxCap, daily, expiry,
            text(b.storageTemp) || 'Ambient', text(b.foodSafetyNote).slice(0, 200) || null],
        );
        await audit(db, ownerId, b.branchId, 'rescue.stock.updated', `${ing.rows[0].Name}; qty=${qty}`);
        return readFoodRescue(db, ownerId);
      });
      return { status: 200, data };
    }
    if (path === 'brain/rescue/wastage' && method === 'POST') {
      const b = body || {};
      const qty = Number(b.quantity);
      const cost = Number(b.estimatedCost ?? 0);
      if (!(qty > 0) || cost < 0 || !text(b.reason)) fail(400, 'Enter valid wastage quantity, cost and reason.');
      const data = await transaction(async db => {
        await requireBranch(db, ownerId, b.branchId);
        await db.query(
          `INSERT INTO "RestaurantWastageLogs" ("Id", "OwnerId", "BranchId", "IngredientId", "ProductId", "Quantity", "Unit", "EstimatedCost", "Reason", "Notes")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [ownerId, b.branchId, uuid.test(b.ingredientId || '') ? b.ingredientId : null,
            uuid.test(b.productId || '') ? b.productId : null, qty, text(b.unit) || 'unit',
            round2(cost), text(b.reason), text(b.notes).slice(0, 400) || null],
        );
        await audit(db, ownerId, b.branchId, 'rescue.wastage.logged', `${b.reason}; cost=${round2(cost)}`);
        return readFoodRescue(db, ownerId);
      });
      return { status: 200, data };
    }
    if (path === 'brain/rescue/transfers' && method === 'POST') {
      const b = body || {};
      const qty = Number(b.quantity);
      if (!uuid.test(b.fromBranchId || '') || !uuid.test(b.toBranchId || '') || b.fromBranchId === b.toBranchId || !uuid.test(b.ingredientId || '') || !(qty > 0)) {
        fail(400, 'Enter distinct source/destination branches, ingredient, and quantity.');
      }
      const data = await transaction(async db => {
        await requireBranch(db, ownerId, b.fromBranchId);
        await requireBranch(db, ownerId, b.toBranchId);
        await db.query(
          `INSERT INTO "RestaurantStockTransfers"
             ("Id", "OwnerId", "FromBranchId", "ToBranchId", "IngredientId", "Quantity",
              "EstimatedTransportCost", "EstimatedSavings", "EstimatedTransferMinutes",
              "FoodSafetyVerified", "Reason", "Status", "Notes")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Suggested', $11)`,
          [ownerId, b.fromBranchId, b.toBranchId, b.ingredientId, qty,
            round2(b.estimatedTransportCost ?? 0), round2(b.estimatedSavings ?? 0),
            Number.isInteger(b.estimatedTransferMinutes) ? b.estimatedTransferMinutes : 45,
            Boolean(b.foodSafetyVerified), text(b.reason) || 'Owner-requested transfer',
            text(b.notes).slice(0, 400) || null],
        );
        await audit(db, ownerId, b.fromBranchId, 'rescue.transfer.suggested', `qty=${qty}`);
        return readFoodRescue(db, ownerId);
      });
      return { status: 200, data };
    }
    const transferMatch = /^brain\/rescue\/transfers\/([^/]+)$/.exec(path);
    if (transferMatch && method === 'PATCH') {
      const id = transferMatch[1];
      if (!uuid.test(id)) fail(404, 'Transfer not found.');
      const nextStatus = body?.status;
      const data = await transaction(async db => {
        const t = (await db.query(`SELECT * FROM "RestaurantStockTransfers" WHERE "Id" = $1 AND "OwnerId" = $2 FOR UPDATE`, [id, ownerId])).rows[0];
        if (!t) fail(404, 'Transfer not found.');
        if (!TRANSFER_NEXT[t.Status]?.includes(nextStatus)) fail(409, `Cannot move transfer from ${t.Status} to ${nextStatus}.`);
        const safety = typeof body?.foodSafetyVerified === 'boolean' ? body.foodSafetyVerified : t.FoodSafetyVerified;
        if (nextStatus === 'Dispatched') {
          if (body?.foodSafetyVerified !== true) fail(400, 'Confirm the food safety check before dispatch.');
          const dec = await db.query(
            `UPDATE "RestaurantIngredientStock" SET "Quantity" = "Quantity" - $4, "LastMovedAtUtc" = NOW(), "UpdatedAtUtc" = NOW()
             WHERE "OwnerId" = $1 AND "BranchId" = $2 AND "IngredientId" = $3 AND "Quantity" >= $4`,
            [ownerId, t.FromBranchId, t.IngredientId, t.Quantity],
          );
          if (!dec.rowCount) fail(409, 'Source branch has insufficient ingredient stock to dispatch.');
        }
        if (nextStatus === 'Received') {
          await db.query(
            `INSERT INTO "RestaurantIngredientStock" ("Id", "OwnerId", "BranchId", "IngredientId", "Quantity", "LastMovedAtUtc", "UpdatedAtUtc")
             VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW(), NOW())
             ON CONFLICT ("OwnerId", "BranchId", "IngredientId")
             DO UPDATE SET "Quantity" = "RestaurantIngredientStock"."Quantity" + EXCLUDED."Quantity", "LastMovedAtUtc" = NOW(), "UpdatedAtUtc" = NOW()`,
            [ownerId, t.ToBranchId, t.IngredientId, t.Quantity],
          );
        }
        await db.query(
          `UPDATE "RestaurantStockTransfers"
           SET "Status" = $1::varchar, "FoodSafetyVerified" = $2,
             "ApprovedAtUtc" = CASE WHEN $1::varchar = 'Approved' THEN NOW() ELSE "ApprovedAtUtc" END,
             "DispatchedAtUtc" = CASE WHEN $1::varchar = 'Dispatched' THEN NOW() ELSE "DispatchedAtUtc" END,
             "ReceivedAtUtc" = CASE WHEN $1::varchar = 'Received' THEN NOW() ELSE "ReceivedAtUtc" END
           WHERE "Id" = $3`,
          [nextStatus, safety, id],
        );
        await audit(db, ownerId, t.FromBranchId, `rescue.transfer.${nextStatus.toLowerCase()}`, `transfer=${id}`);
        return readFoodRescue(db, ownerId);
      });
      return { status: 200, data };
    }

    // --- Feature 3: Live Profit Guardian ---
    if (path === 'brain/profit' && method === 'GET') {
      return { status: 200, data: await readProfitGuardian(pool, ownerId) };
    }
    const profitProdMatch = /^brain\/profit\/product\/([^/]+)$/.exec(path);
    if (profitProdMatch && method === 'PUT') {
      const id = profitProdMatch[1];
      if (!uuid.test(id)) fail(404, 'Product not found.');
      const varCost = Number(body?.variableCostPerUnit ?? 0);
      const minMargin = body?.minMarginPercent === null || body?.minMarginPercent === '' ? null : Number(body?.minMarginPercent);
      if (varCost < 0 || (minMargin !== null && (minMargin < 0 || minMargin > 99))) fail(400, 'Invalid margin settings.');
      const data = await transaction(async db => {
        const p = await db.query(`SELECT "Name" FROM "RestaurantProducts" WHERE "Id" = $1 AND "OwnerId" = $2`, [id, ownerId]);
        if (!p.rowCount) fail(404, 'Product not found.');
        await db.query(
          `INSERT INTO "RestaurantProductCosts" ("ProductId", "OwnerId", "PackagingCost", "VariableCostPerUnit", "MinMarginPercent")
           VALUES ($1, $2, 0, $3, $4)
           ON CONFLICT ("ProductId") DO UPDATE SET "VariableCostPerUnit" = EXCLUDED."VariableCostPerUnit", "MinMarginPercent" = EXCLUDED."MinMarginPercent"`,
          [id, ownerId, round2(varCost), minMargin],
        );
        await audit(db, ownerId, null, 'profit.threshold.updated', `${p.rows[0].Name}; minMargin=${minMargin}`);
        return readProfitGuardian(db, ownerId);
      });
      return { status: 200, data };
    }
    if (path === 'brain/profit/check-order' && method === 'POST') {
      const settings = await getBrainSettings(pool, ownerId);
      const costMap = await loadProductCostMap(pool, ownerId, settings);
      const items = Array.isArray(body?.items) ? body.items : [];
      const discount = Math.max(0, Number(body?.discountAmount ?? 0));
      let subtotal = 0;
      let knownCost = 0;
      let missingRecipes = 0;
      for (const item of items) {
        const p = costMap.get(item.productId);
        if (!p) continue;
        const qty = Math.max(1, Number(item.quantity) || 1);
        subtotal += p.price * qty;
        if (p.hasRecipe) knownCost += (p.ingredientCost + p.packagingCost + p.estimatedVariableCost) * qty;
        else missingRecipes += 1;
      }
      const txFee = round2(((subtotal - discount) * settings.defaultTransactionFeePercent) / 100);
      const margin = missingRecipes === 0 && subtotal > 0 ? round2(subtotal - discount - knownCost - txFee) : null;
      const marginPct = margin !== null && subtotal > 0 ? round2((margin / subtotal) * 100) : null;
      const beforeMargin = missingRecipes === 0 && subtotal > 0 ? round2(subtotal - knownCost - round2((subtotal * settings.defaultTransactionFeePercent) / 100)) : null;
      return {
        status: 200,
        data: {
          subtotal: round2(subtotal),
          discount: round2(discount),
          estimatedTxFee: txFee,
          marginBeforeDiscount: beforeMargin,
          marginAfterDiscount: margin,
          marginPercentAfterDiscount: marginPct,
          belowThreshold: marginPct !== null && marginPct < settings.minMarginPercent,
          negativeMargin: margin !== null && margin < 0,
          missingRecipes,
        },
      };
    }

    // --- Feature 4: Taste Consistency ---
    if (path === 'brain/taste' && method === 'GET') {
      return { status: 200, data: await readTasteConsistency(pool, ownerId) };
    }
    const tasteMatch = /^brain\/taste\/recipe\/([^/]+)$/.exec(path);
    if (tasteMatch && method === 'PUT') {
      const id = tasteMatch[1];
      if (!uuid.test(id)) fail(404, 'Product not found.');
      const b = body || {};
      const prep = Number.isInteger(b.prepMinutes) ? b.prepMinutes : 12;
      if (prep < 1 || prep > 240) fail(400, 'Prep minutes must be between 1 and 240.');
      const complexity = ['Low', 'Medium', 'High'].includes(b.complexity) ? b.complexity : 'Medium';
      const data = await transaction(async db => {
        const updated = await db.query(
          `UPDATE "RestaurantProducts" SET "PortionSize" = $1, "PrepInstructions" = $2,
             "QualityChecklist" = $3, "StandardPrepMinutes" = $4, "DishComplexity" = $5,
             "KitchenStation" = $6, "RecipeVersion" = COALESCE("RecipeVersion", 1) + 1, "UpdatedAtUtc" = NOW()
           WHERE "Id" = $7 AND "OwnerId" = $8 RETURNING "Name", "RecipeVersion"`,
          [text(b.portionSize).slice(0, 60) || null, text(b.prepInstructions) || null,
            text(b.qualityChecklist) || null, prep, complexity,
            text(b.kitchenStation).slice(0, 40) || 'Main Kitchen', id, ownerId],
        );
        if (!updated.rowCount) fail(404, 'Product not found.');
        await audit(db, ownerId, null, 'taste.recipe.versioned', `${updated.rows[0].Name}; v${updated.rows[0].RecipeVersion}`);
        return readTasteConsistency(db, ownerId);
      });
      return { status: 200, data };
    }
    if (path === 'brain/taste/deviations' && method === 'POST') {
      const b = body || {};
      if (!uuid.test(b.productId || '') || !text(b.deviationType)) fail(400, 'Select product and deviation type.');
      const data = await transaction(async db => {
        await requireBranch(db, ownerId, b.branchId);
        const prod = (await db.query(`SELECT "Name", COALESCE("RecipeVersion", 1) AS v FROM "RestaurantProducts" WHERE "Id" = $1 AND "OwnerId" = $2`, [b.productId, ownerId])).rows[0];
        if (!prod) fail(404, 'Product not found.');
        await db.query(
          `INSERT INTO "RestaurantRecipeDeviations"
             ("Id", "OwnerId", "BranchId", "ProductId", "RecipeVersion", "DeviationType", "ExpectedValue", "ActualValue", "Severity", "ChecklistPassed", "Notes")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [ownerId, b.branchId, b.productId, prod.v, text(b.deviationType),
            text(b.expectedValue).slice(0, 120) || null, text(b.actualValue).slice(0, 120) || null,
            ['Low', 'Medium', 'High'].includes(b.severity) ? b.severity : 'Medium',
            Boolean(b.checklistPassed), text(b.notes).slice(0, 400) || null],
        );
        await audit(db, ownerId, b.branchId, 'taste.deviation.logged', `${prod.Name}; ${b.deviationType}`);
        return readTasteConsistency(db, ownerId);
      });
      return { status: 200, data };
    }

    // --- Feature 5: Customer Taste DNA ---
    if (path === 'brain/customers' && method === 'GET') {
      return { status: 200, data: await readCustomers(pool, ownerId) };
    }
    if (path === 'brain/customers' && method === 'POST') {
      const b = body || {};
      const name = text(b.displayName);
      if (!name || name.length > 120) fail(400, 'Enter customer display name.');
      const branchId = b.preferredBranchId && uuid.test(b.preferredBranchId) ? b.preferredBranchId : null;
      const data = await transaction(async db => {
        if (branchId) await requireBranch(db, ownerId, branchId);
        await db.query(
          `INSERT INTO "RestaurantCustomers"
             ("Id", "OwnerId", "DisplayName", "Phone", "Email", "PreferredBranchId",
              "DietaryPreference", "OfferPreference", "FavoriteNotes", "PersonalizationOptIn", "ConsentUpdatedAtUtc", "UpdatedAtUtc")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
          [ownerId, name, text(b.phone).slice(0, 24) || null, text(b.email).slice(0, 256) || null, branchId,
            text(b.dietaryPreference).slice(0, 80) || null, text(b.offerPreference).slice(0, 80) || null,
            text(b.favoriteNotes).slice(0, 240) || null, Boolean(b.personalizationOptIn)],
        );
        await audit(db, ownerId, branchId, 'customer.created', `optIn=${Boolean(b.personalizationOptIn)}`);
        return readCustomers(db, ownerId);
      });
      return { status: 200, data };
    }
    const custDnaMatch = /^brain\/customers\/([^/]+)\/dna$/.exec(path);
    if (custDnaMatch && method === 'GET') {
      if (!uuid.test(custDnaMatch[1])) fail(404, 'Customer not found.');
      return { status: 200, data: await readCustomerDna(pool, ownerId, custDnaMatch[1]) };
    }
    const custMatch = /^brain\/customers\/([^/]+)$/.exec(path);
    if (custMatch && method === 'PUT') {
      const id = custMatch[1];
      if (!uuid.test(id)) fail(404, 'Customer not found.');
      const b = body || {};
      const data = await transaction(async db => {
        const res = await db.query(
          `UPDATE "RestaurantCustomers" SET
             "DisplayName" = COALESCE($1, "DisplayName"),
             "DietaryPreference" = $2, "OfferPreference" = $3, "FavoriteNotes" = $4,
             "PersonalizationOptIn" = $5, "ConsentUpdatedAtUtc" = NOW(), "UpdatedAtUtc" = NOW()
           WHERE "Id" = $6 AND "OwnerId" = $7`,
          [text(b.displayName) || null, text(b.dietaryPreference).slice(0, 80) || null,
            text(b.offerPreference).slice(0, 80) || null, text(b.favoriteNotes).slice(0, 240) || null,
            Boolean(b.personalizationOptIn), id, ownerId],
        );
        if (!res.rowCount) fail(404, 'Customer not found.');
        await audit(db, ownerId, null, 'customer.preferences.updated', `id=${id}; optIn=${Boolean(b.personalizationOptIn)}`);
        return readCustomers(db, ownerId);
      });
      return { status: 200, data };
    }
    if (custMatch && method === 'DELETE') {
      const id = custMatch[1];
      if (!uuid.test(id)) fail(404, 'Customer not found.');
      const data = await transaction(async db => {
        const del = await db.query(`DELETE FROM "RestaurantCustomers" WHERE "Id" = $1 AND "OwnerId" = $2`, [id, ownerId]);
        if (!del.rowCount) fail(404, 'Customer not found.');
        await audit(db, ownerId, null, 'customer.deleted', `id=${id}`);
        return readCustomers(db, ownerId);
      });
      return { status: 200, data };
    }

    // --- Feature 6: Promise Engine ---
    if (path === 'brain/promise' && method === 'GET') {
      return { status: 200, data: await readPromiseEngine(pool, ownerId) };
    }
    if (path === 'brain/promise/estimate' && method === 'POST') {
      const settings = await getBrainSettings(pool, ownerId);
      const branchId = body?.branchId;
      let activeQueue = 0;
      if (uuid.test(branchId || '')) {
        const q = await pool.query(
          `SELECT COUNT(*)::int AS active FROM "RestaurantOrders"
           WHERE "OwnerId" = $1 AND "BranchId" = $2 AND "Status" IN ('Pending', 'Preparing')`,
          [ownerId, branchId],
        );
        activeQueue = q.rows[0]?.active ?? 0;
      }
      const items = Array.isArray(body?.items) ? body.items : [];
      const costMap = await loadProductCostMap(pool, ownerId, settings);
      let maxPrep = 8;
      let qtyTotal = 0;
      for (const item of items) {
        const p = costMap.get(item.productId);
        const mult = p?.complexity === 'High' ? 1.35 : p?.complexity === 'Low' ? 0.85 : 1;
        maxPrep = Math.max(maxPrep, Math.round((p?.prepMinutes || 12) * mult));
        qtyTotal += Math.max(1, Number(item.quantity) || 1);
      }
      const throughput = Math.min(Math.max(1, settings.kitchenStationCapacity), Math.max(1, settings.activeKitchenStaff));
      const queueMinutes = Math.ceil((activeQueue * 5) / throughput);
      const loadMinutes = Math.max(0, Math.round((qtyTotal - 2) * 1.5));
      const etaMinutes = Math.max(5, Math.min(180, maxPrep + queueMinutes + loadMinutes));
      return {
        status: 200,
        data: { etaMinutes, activeQueue, basePrepMinutes: maxPrep, queuePenaltyMinutes: queueMinutes, loadPenaltyMinutes: loadMinutes, staffCount: settings.activeKitchenStaff, stationCapacity: settings.kitchenStationCapacity },
      };
    }

    // --- Feature 7: Business Time Machine ---
    if (path === 'brain/simulations' && method === 'GET') {
      const res = await pool.query(
        `SELECT "Id" AS id, "ScenarioType" AS "scenarioType", "Title" AS title,
           "InputsJson" AS inputs, "ResultsJson" AS results, "CreatedAtUtc" AS "createdAtUtc"
         FROM "RestaurantSimulations" WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC LIMIT 25`,
        [ownerId],
      );
      return { status: 200, data: res.rows };
    }
    if (path === 'brain/simulations' && method === 'POST') {
      return { status: 200, data: await transaction(db => runSimulation(db, ownerId, body)) };
    }

    // --- Feature 8: Automated Service Recovery ---
    if (path === 'brain/recovery' && method === 'GET') {
      return { status: 200, data: await readRecovery(pool, ownerId) };
    }
    if (path === 'brain/recovery/feedback' && method === 'POST') {
      const b = body || {};
      const rating = Number(b.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Rating must be between 1 and 5.');
      const data = await transaction(async db => {
        await requireBranch(db, ownerId, b.branchId);
        const settings = await getBrainSettings(db, ownerId);
        const orderId = uuid.test(b.orderId || '') ? b.orderId : null;
        await db.query(
          `INSERT INTO "RestaurantFeedback" ("Id", "OwnerId", "BranchId", "OrderId", "CustomerId", "Rating", "Category", "Comment")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)`,
          [ownerId, b.branchId, orderId, uuid.test(b.customerId || '') ? b.customerId : null,
            rating, text(b.category) || 'Overall', text(b.comment).slice(0, 500) || null],
        );
        if (rating <= 2) {
          const suggestedComp = rating === 1 ? 150 : 75;
          const requiresApproval = suggestedComp > settings.maxAutoCompensation;
          await db.query(
            `INSERT INTO "RestaurantServiceRecoveries"
               ("Id", "OwnerId", "BranchId", "OrderId", "IssueType", "Severity", "Description", "SuggestedAction", "ProposedCompensation", "RequiresApproval", "Status")
             VALUES (gen_random_uuid(), $1, $2, $3, 'Low-rating', $4, $5, 'Manager call + apology message + optional goodwill coupon.', $6, $7, $8)`,
            [ownerId, b.branchId, orderId, rating === 1 ? 'High' : 'Medium',
              `${rating}/5 rating (${text(b.category) || 'Overall'}): ${text(b.comment) || 'No comment'}`,
              suggestedComp, requiresApproval, requiresApproval ? 'Pending Approval' : 'Open'],
          );
        }
        await audit(db, ownerId, b.branchId, 'recovery.feedback.logged', `rating=${rating}`);
        return readRecovery(db, ownerId);
      });
      return { status: 200, data };
    }
    if (path === 'brain/recovery/scan' && method === 'POST') {
      const data = await transaction(async db => {
        const delayed = await db.query(
          `SELECT o."Id", o."BranchId", o."OrderNumber", o."ActualPrepMinutes", o."PromisedPrepMinutes"
           FROM "RestaurantOrders" o
           WHERE o."OwnerId" = $1 AND o."PromisedPrepMinutes" IS NOT NULL AND o."ActualPrepMinutes" > o."PromisedPrepMinutes" * 1.25
             AND NOT EXISTS (SELECT 1 FROM "RestaurantServiceRecoveries" r WHERE r."OrderId" = o."Id" AND r."IssueType" = 'Delayed-order')`,
          [ownerId],
        );
        for (const row of delayed.rows) {
          await db.query(
            `INSERT INTO "RestaurantServiceRecoveries"
               ("Id", "OwnerId", "BranchId", "OrderId", "IssueType", "Severity", "Description", "SuggestedAction", "ProposedCompensation", "RequiresApproval", "Status")
             VALUES (gen_random_uuid(), $1, $2, $3, 'Delayed-order', 'Medium', $4, 'Send apology update and review kitchen load.', 0, FALSE, 'Open')`,
            [ownerId, row.BranchId, row.Id, `Order ${row.OrderNumber} took ${row.ActualPrepMinutes}m vs promised ${row.PromisedPrepMinutes}m.`],
          );
        }
        return readRecovery(db, ownerId);
      });
      return { status: 200, data };
    }
    const recMatch = /^brain\/recovery\/([^/]+)$/.exec(path);
    if (recMatch && method === 'PATCH') {
      const id = recMatch[1];
      if (!uuid.test(id)) fail(404, 'Recovery item not found.');
      const nextStatus = body?.status;
      if (!['Open', 'Pending Approval', 'Approved', 'Resolved', 'Dismissed'].includes(nextStatus)) fail(400, 'Invalid status.');
      const data = await transaction(async db => {
        const res = await db.query(
          `UPDATE "RestaurantServiceRecoveries" SET "Status" = $1::varchar, "ResolutionNotes" = COALESCE($2, "ResolutionNotes"),
             "ResolvedAtUtc" = CASE WHEN $1::varchar IN ('Resolved', 'Dismissed') THEN NOW() ELSE "ResolvedAtUtc" END
           WHERE "Id" = $3 AND "OwnerId" = $4`,
          [nextStatus, text(body?.resolutionNotes).slice(0, 400) || null, id, ownerId],
        );
        if (!res.rowCount) fail(404, 'Recovery item not found.');
        await audit(db, ownerId, null, 'recovery.updated', `id=${id}; status=${nextStatus}`);
        return readRecovery(db, ownerId);
      });
      return { status: 200, data };
    }

    // --- Feature 9: AI Daily Business Briefing ---
    if (path === 'brain/briefing' && method === 'GET') {
      const list = (await pool.query(
        `SELECT "Id" AS id, to_char("BriefingDate", 'YYYY-MM-DD') AS date, "Language" AS language,
           "Channel" AS channel, "SummaryJson" AS summary, "GeneratedAtUtc" AS "generatedAtUtc"
         FROM "RestaurantBriefings" WHERE "OwnerId" = $1 ORDER BY "BriefingDate" DESC, "GeneratedAtUtc" DESC LIMIT 14`,
        [ownerId],
      )).rows;
      return { status: 200, data: list };
    }
    if (path === 'brain/briefing/generate' && method === 'POST') {
      return { status: 200, data: await transaction(db => generateBriefing(db, ownerId, body?.language)) };
    }

    // --- Feature 10: Automation Workflow Engine ---
    if (path === 'brain/automations' && method === 'GET') {
      const rules = (await pool.query(
        `SELECT "Id" AS id, "Name" AS name, "TriggerEvent" AS "triggerEvent",
           "ConditionJson" AS condition, "ActionType" AS "actionType",
           "ActionConfigJson" AS "actionConfig", "RequiredRole" AS "requiredRole",
           "RequiresApproval" AS "requiresApproval", "IsEnabled" AS "isEnabled",
           "CreatedAtUtc" AS "createdAtUtc"
         FROM "RestaurantAutomationRules" WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC`,
        [ownerId],
      )).rows;
      const logs = (await pool.query(
        `SELECT l."Id" AS id, r."Name" AS "ruleName", l."TriggerEvent" AS "triggerEvent",
           l."Status" AS status, l."Summary" AS summary, l."ErrorMessage" AS "errorMessage",
           l."RollbackNote" AS "rollbackNote", l."ExecutedAtUtc" AS "executedAtUtc"
         FROM "RestaurantAutomationLogs" l
         LEFT JOIN "RestaurantAutomationRules" r ON r."Id" = l."RuleId"
         WHERE l."OwnerId" = $1 ORDER BY l."ExecutedAtUtc" DESC LIMIT 50`,
        [ownerId],
      )).rows;
      return { status: 200, data: { rules, logs, triggers: VALID_TRIGGERS, actions: VALID_ACTIONS } };
    }
    if (path === 'brain/automations' && method === 'POST') {
      const b = body || {};
      const name = text(b.name);
      if (!name || !VALID_TRIGGERS.includes(b.triggerEvent) || !VALID_ACTIONS.includes(b.actionType)) {
        fail(400, 'Enter a rule name, trigger event, and action type.');
      }
      const data = await transaction(async db => {
        await db.query(
          `INSERT INTO "RestaurantAutomationRules"
             ("Id", "OwnerId", "Name", "TriggerEvent", "ConditionJson", "ActionType", "ActionConfigJson", "RequiredRole", "RequiresApproval", "IsEnabled")
           VALUES (gen_random_uuid(), $1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, TRUE)`,
          [ownerId, name.slice(0, 120), b.triggerEvent, JSON.stringify(b.condition || {}),
            b.actionType, JSON.stringify(b.actionConfig || {}),
            text(b.requiredRole) || 'Owner', b.requiresApproval !== false],
        );
        await audit(db, ownerId, null, 'automation.rule.created', name);
        return (await db.query(`SELECT "Id" AS id, "Name" AS name, "TriggerEvent" AS "triggerEvent", "ActionType" AS "actionType", "RequiresApproval" AS "requiresApproval", "IsEnabled" AS "isEnabled" FROM "RestaurantAutomationRules" WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC`, [ownerId])).rows;
      });
      return { status: 200, data };
    }
    const autoMatch = /^brain\/automations\/([^/]+)$/.exec(path);
    if (autoMatch && method === 'PATCH') {
      const id = autoMatch[1];
      if (!uuid.test(id)) fail(404, 'Rule not found.');
      const data = await transaction(async db => {
        const res = await db.query(
          `UPDATE "RestaurantAutomationRules" SET "IsEnabled" = $1, "RequiresApproval" = COALESCE($2, "RequiresApproval"), "UpdatedAtUtc" = NOW()
           WHERE "Id" = $3 AND "OwnerId" = $4`,
          [Boolean(body?.isEnabled), typeof body?.requiresApproval === 'boolean' ? body.requiresApproval : null, id, ownerId],
        );
        if (!res.rowCount) fail(404, 'Rule not found.');
        return { updated: true };
      });
      return { status: 200, data };
    }
    if (path === 'brain/automations/run' && method === 'POST') {
      return { status: 200, data: await transaction(db => runAutomations(db, ownerId)) };
    }
    const decisionMatch = /^brain\/automations\/logs\/([^/]+)$/.exec(path);
    if (decisionMatch && method === 'PATCH') {
      const id = decisionMatch[1];
      if (!uuid.test(id)) fail(404, 'Execution log not found.');
      if (!['Approved', 'Rejected'].includes(body?.status)) fail(400, 'Choose Approved or Rejected.');
      await transaction(async db => {
        const res = await db.query(
          `UPDATE "RestaurantAutomationLogs" SET "Status" = $1
           WHERE "Id" = $2 AND "OwnerId" = $3 AND "Status" = 'Awaiting Approval'`,
          [body.status, id, ownerId],
        );
        if (!res.rowCount) fail(409, 'This item is not waiting for approval.');
        await audit(db, ownerId, null, 'automation.log.decision', `log=${id}; status=${body.status}`);
      });
      return { status: 200, data: { status: body.status } };
    }

    const rollbackMatch = /^brain\/automations\/logs\/([^/]+)\/rollback$/.exec(path);
    if (rollbackMatch && method === 'POST') {
      const id = rollbackMatch[1];
      if (!uuid.test(id)) fail(404, 'Execution log not found.');
      const data = await transaction(async db => {
        const res = await db.query(
          `UPDATE "RestaurantAutomationLogs" SET "Status" = 'Rolled Back', "RollbackNote" = $1
           WHERE "Id" = $2 AND "OwnerId" = $3`,
          [text(body?.note).slice(0, 300) || 'Rolled back by owner', id, ownerId],
        );
        if (!res.rowCount) fail(404, 'Execution log not found.');
        await audit(db, ownerId, null, 'automation.log.rollback', `log=${id}`);
        return { rolledBack: true };
      });
      return { status: 200, data };
    }

    return null;
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
