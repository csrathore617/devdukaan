namespace DevDukaan.Api.Models;

public class RestaurantSettings
{
    public Guid OwnerId { get; set; }
    public bool AiEnabled { get; set; }
    public decimal TaxRate { get; set; } = 5;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
