namespace DevDukaan.Api.Models;

public class CareerPilotJob
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string SourceId { get; set; } = string.Empty;
    public string Source { get; set; } = "Adzuna";
    public string Company { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public string EmploymentType { get; set; } = string.Empty;
    public string RequiredExperience { get; set; } = string.Empty;
    public DateTime? DiscoveredAtUtc { get; set; }
    public double MatchPercentage { get; set; }
    public string CompanyDomain { get; set; } = string.Empty;
    public string ContactEmailsJson { get; set; } = "[]";
    public DateTime SavedAtUtc { get; set; } = DateTime.UtcNow;
}
