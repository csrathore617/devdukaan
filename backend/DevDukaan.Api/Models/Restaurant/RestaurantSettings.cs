namespace DevDukaan.Api.Models;

public class RestaurantSettings
{
    public Guid OwnerId { get; set; }
    public bool AiEnabled { get; set; }
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
