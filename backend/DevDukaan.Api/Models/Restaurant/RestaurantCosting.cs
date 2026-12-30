namespace DevDukaan.Api.Models;

public class RestaurantIngredient
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Unit { get; set; } = string.Empty;
    public decimal CostPerUnit { get; set; }
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public class RestaurantRecipeItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public Guid ProductId { get; set; }
    public Guid IngredientId { get; set; }
    public decimal Quantity { get; set; }
}

public class RestaurantProductCost
{
    public Guid ProductId { get; set; }
    public Guid OwnerId { get; set; }
    public decimal PackagingCost { get; set; }
}
