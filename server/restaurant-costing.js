// Ingredients and recipes. Mirrors RestaurantCostingController.cs.
import { ApiError, audit, fail, text, uuid } from './restaurant-operations.js';

const UNITS = ['kg', 'g', 'litre', 'ml', 'piece'];
const amount = (value, min, max) => typeof value === 'number' && value >= min && value <= max;

async function readCosting(db, ownerId) {
  const ingredients = await db.query(
    `SELECT "Id" AS id, "Name" AS name, "Unit" AS unit, "CostPerUnit"::float8 AS "costPerUnit"
     FROM "RestaurantIngredients" WHERE "OwnerId" = $1 ORDER BY "Name"`,
    [ownerId],
  );
  const products = await db.query(
    `SELECT p."Id" AS "productId", p."Name" AS name, p."Price"::float8 AS price,
       COALESCE(c."PackagingCost", 0)::float8 AS "packagingCost",
       COALESCE((SELECT json_agg(json_build_object('ingredientId', r."IngredientId", 'quantity', r."Quantity"))
         FROM "RestaurantRecipeItems" r WHERE r."ProductId" = p."Id"), '[]') AS items
     FROM "RestaurantProducts" p
     LEFT JOIN "RestaurantProductCosts" c ON c."ProductId" = p."Id"
     WHERE p."OwnerId" = $1 AND p."IsActive" ORDER BY p."Name"`,
    [ownerId],
  );
  return { ingredients: ingredients.rows, products: products.rows };
}

async function saveIngredient(db, ownerId, id, body) {
  const name = text(body?.name);
  if (!name || name.length > 120 || !amount(body?.costPerUnit, 0, 1000000)) fail(400, 'Enter an ingredient name and cost.');
  const duplicate = await db.query(
    `SELECT 1 FROM "RestaurantIngredients"
     WHERE "OwnerId" = $1 AND lower("Name") = lower($2) AND ($3::uuid IS NULL OR "Id" <> $3::uuid)`,
    [ownerId, name, id],
  );
  if (duplicate.rowCount) fail(409, 'An ingredient with this name already exists.');

  if (!id) {
    if (!UNITS.includes(body.unit)) fail(400, 'Unit is not supported.');
    await db.query(
      `INSERT INTO "RestaurantIngredients" ("Id", "OwnerId", "Name", "Unit", "CostPerUnit", "UpdatedAtUtc")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW())`,
      [ownerId, name, body.unit, body.costPerUnit],
    );
    await audit(db, ownerId, null, 'ingredient.created', `${name}; cost=${body.costPerUnit}/${body.unit}`);
    return;
  }
  // The unit is fixed once created, because recipe quantities are written in it.
  const before = (await db.query(
    `SELECT "Name" AS name, "CostPerUnit"::float8 AS cost FROM "RestaurantIngredients"
     WHERE "Id" = $1 AND "OwnerId" = $2 FOR UPDATE`,
    [id, ownerId],
  )).rows[0];
  if (!before) fail(404, 'Ingredient was not found.');
  await db.query(
    `UPDATE "RestaurantIngredients" SET "Name" = $1, "CostPerUnit" = $2, "UpdatedAtUtc" = NOW() WHERE "Id" = $3`,
    [name, body.costPerUnit, id],
  );
  await audit(db, ownerId, null, 'ingredient.updated', `${before.name}; cost=${before.cost} -> ${name}; cost=${body.costPerUnit}`);
}

async function saveRecipe(db, ownerId, productId, body) {
  const items = Array.isArray(body?.items) ? body.items : null;
  if (!items || items.length > 50 || !amount(body?.packagingCost, 0, 1000000) ||
      items.some(item => !uuid.test(item?.ingredientId) || !amount(item?.quantity, 0.0001, 1000000)) ||
      new Set(items.map(item => item.ingredientId.toLowerCase())).size !== items.length) {
    fail(400, 'Recipe is not valid.');
  }
  const product = (await db.query(
    `SELECT "Name" AS name FROM "RestaurantProducts" WHERE "Id" = $1 AND "OwnerId" = $2 FOR UPDATE`,
    [productId, ownerId],
  )).rows[0];
  if (!product) fail(404, 'Product was not found.');
  const owned = await db.query(
    `SELECT 1 FROM "RestaurantIngredients" WHERE "OwnerId" = $1 AND "Id" = ANY($2::uuid[])`,
    [ownerId, items.map(item => item.ingredientId)],
  );
  if (owned.rowCount !== items.length) fail(400, 'Recipe is not valid.');

  await db.query(`DELETE FROM "RestaurantRecipeItems" WHERE "ProductId" = $1 AND "OwnerId" = $2`, [productId, ownerId]);
  for (const item of items) {
    await db.query(
      `INSERT INTO "RestaurantRecipeItems" ("Id", "OwnerId", "ProductId", "IngredientId", "Quantity")
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [ownerId, productId, item.ingredientId, item.quantity],
    );
  }
  await db.query(
    `INSERT INTO "RestaurantProductCosts" ("ProductId", "OwnerId", "PackagingCost") VALUES ($1, $2, $3)
     ON CONFLICT ("ProductId") DO UPDATE SET "PackagingCost" = EXCLUDED."PackagingCost"`,
    [productId, ownerId, body.packagingCost],
  );
  await audit(db, ownerId, null, 'recipe.saved', `${product.name}; ingredients=${items.length}; packaging=${body.packagingCost}`);
}

// Returns null when the path is not a costing route.
export async function handleCosting({ method, path, body, ownerId, pool, transaction }) {
  const match = /^(costing|ingredients|recipes)(?:\/([^/]+))?$/.exec(path);
  if (!match) return null;
  const [, resource, id = null] = match;

  try {
    if (id && !uuid.test(id)) fail(404, 'Not found.');
    if (resource === 'ingredients' && ((!id && method === 'POST') || (id && method === 'PUT'))) {
      await transaction(db => saveIngredient(db, ownerId, id, body));
    } else if (resource === 'recipes' && id && method === 'PUT') {
      await transaction(db => saveRecipe(db, ownerId, id, body));
    } else if (!(resource === 'costing' && !id && method === 'GET')) {
      fail(404, 'API endpoint was not found.');
    }
    return { status: 200, data: await readCosting(pool, ownerId) };
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
