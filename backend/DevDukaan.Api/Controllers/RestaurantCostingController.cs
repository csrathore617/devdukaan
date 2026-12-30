using System.ComponentModel.DataAnnotations;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[Route("api/restaurant")]
public class RestaurantCostingController : RestaurantTenantController
{
    private static readonly string[] Units = ["kg", "g", "litre", "ml", "piece"];

    public RestaurantCostingController(AppDbContext db) : base(db) { }

    public record IngredientRequest(
        [Required, StringLength(120)] string Name,
        string? Unit,
        [Range(0, 1000000)] decimal CostPerUnit);

    public record RecipeLine(Guid IngredientId, [Range(0.0001, 1000000)] decimal Quantity);

    public record RecipeRequest(
        [Range(0, 1000000)] decimal PackagingCost,
        [Required, MaxLength(50)] List<RecipeLine> Items);

    [HttpGet("costing")]
    public async Task<IActionResult> Get()
    {
        var ingredients = await Db.RestaurantIngredients.AsNoTracking()
            .Where(x => x.OwnerId == OwnerId).OrderBy(x => x.Name).ToListAsync();
        var products = await Db.RestaurantProducts.AsNoTracking()
            .Where(x => x.OwnerId == OwnerId && x.IsActive).OrderBy(x => x.Name).ToListAsync();
        var recipes = await Db.RestaurantRecipeItems.AsNoTracking().Where(x => x.OwnerId == OwnerId).ToListAsync();
        var packaging = await Db.RestaurantProductCosts.AsNoTracking()
            .Where(x => x.OwnerId == OwnerId).ToDictionaryAsync(x => x.ProductId, x => x.PackagingCost);

        return Ok(new
        {
            ingredients = ingredients.Select(x => new { x.Id, x.Name, x.Unit, x.CostPerUnit }),
            products = products.Select(product => new
            {
                productId = product.Id,
                product.Name,
                product.Price,
                packagingCost = packaging.GetValueOrDefault(product.Id),
                items = recipes.Where(x => x.ProductId == product.Id).Select(x => new { x.IngredientId, x.Quantity })
            })
        });
    }

    [HttpPost("ingredients")]
    public async Task<IActionResult> CreateIngredient([FromBody] IngredientRequest request)
    {
        var name = request.Name.Trim();
        if (name.Length == 0 || !Units.Contains(request.Unit))
        {
            return BadRequest(new { message = "Enter an ingredient name and unit." });
        }

        if (await NameTaken(name, null))
        {
            return Conflict(new { message = "An ingredient with this name already exists." });
        }

        Db.RestaurantIngredients.Add(new RestaurantIngredient
        {
            OwnerId = OwnerId, Name = name, Unit = request.Unit!, CostPerUnit = request.CostPerUnit
        });
        Audit("ingredient.created", $"{name}; cost={request.CostPerUnit}/{request.Unit}");
        await Db.SaveChangesAsync();
        return await Get();
    }

    // The unit is fixed once created, because recipe quantities are written in it.
    [HttpPut("ingredients/{id:guid}")]
    public async Task<IActionResult> UpdateIngredient(Guid id, [FromBody] IngredientRequest request)
    {
        var ingredient = await Db.RestaurantIngredients.FirstOrDefaultAsync(x => x.Id == id && x.OwnerId == OwnerId);
        if (ingredient is null)
        {
            return NotFound(new { message = "Ingredient was not found." });
        }

        var name = request.Name.Trim();
        if (name.Length == 0 || await NameTaken(name, id))
        {
            return Conflict(new { message = "Enter a name that is not already used." });
        }

        Audit("ingredient.updated", $"{ingredient.Name}; cost={ingredient.CostPerUnit} -> {name}; cost={request.CostPerUnit}");
        ingredient.Name = name;
        ingredient.CostPerUnit = request.CostPerUnit;
        ingredient.UpdatedAtUtc = DateTime.UtcNow;
        await Db.SaveChangesAsync();
        return await Get();
    }

    [HttpPut("recipes/{productId:guid}")]
    public async Task<IActionResult> SaveRecipe(Guid productId, [FromBody] RecipeRequest request)
    {
        var product = await Db.RestaurantProducts.FirstOrDefaultAsync(x => x.Id == productId && x.OwnerId == OwnerId);
        if (product is null)
        {
            return NotFound(new { message = "Product was not found." });
        }

        var ids = request.Items.Select(x => x.IngredientId).ToList();
        var owned = await Db.RestaurantIngredients.CountAsync(x => x.OwnerId == OwnerId && ids.Contains(x.Id));
        if (ids.Distinct().Count() != ids.Count || owned != ids.Count)
        {
            return BadRequest(new { message = "Recipe is not valid." });
        }

        await using var transaction = await Db.Database.BeginTransactionAsync();
        await Db.RestaurantRecipeItems.Where(x => x.ProductId == productId && x.OwnerId == OwnerId).ExecuteDeleteAsync();
        Db.RestaurantRecipeItems.AddRange(request.Items.Select(x => new RestaurantRecipeItem
        {
            OwnerId = OwnerId, ProductId = productId, IngredientId = x.IngredientId, Quantity = x.Quantity
        }));
        var cost = await Db.RestaurantProductCosts.FirstOrDefaultAsync(x => x.ProductId == productId);
        if (cost is null)
        {
            cost = new RestaurantProductCost { ProductId = productId, OwnerId = OwnerId };
            Db.RestaurantProductCosts.Add(cost);
        }

        cost.PackagingCost = request.PackagingCost;
        Audit("recipe.saved", $"{product.Name}; ingredients={ids.Count}; packaging={request.PackagingCost}");
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();
        return await Get();
    }

    private Task<bool> NameTaken(string name, Guid? exceptId) =>
        Db.RestaurantIngredients.AnyAsync(x =>
            x.OwnerId == OwnerId && x.Name.ToLower() == name.ToLower() && x.Id != exceptId);
}
