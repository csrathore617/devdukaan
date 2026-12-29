namespace DevDukaan.Api.Models;

public class RestaurantInventoryItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public Guid BranchId { get; set; }
    public Guid ProductId { get; set; }
    public int Quantity { get; set; }
    public bool IsAvailable { get; set; } = true;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
