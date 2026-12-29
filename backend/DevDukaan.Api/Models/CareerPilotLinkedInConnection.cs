namespace DevDukaan.Api.Models;

public class CareerPilotLinkedInConnection
{
    public Guid UserId { get; set; }
    public string LinkedInSubject { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public DateTime ConnectedAtUtc { get; set; } = DateTime.UtcNow;
}
