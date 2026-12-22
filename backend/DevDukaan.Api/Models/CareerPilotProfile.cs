namespace DevDukaan.Api.Models;

public class CareerPilotProfile
{
    public Guid UserId { get; set; }
    public string CandidateName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Mobile { get; set; } = string.Empty;
    public string CurrentCompany { get; set; } = string.Empty;
    public string PreviousCompaniesJson { get; set; } = "[]";
    public double? TotalYearsExperience { get; set; }
    public string TechnicalSkillsJson { get; set; } = "[]";
    public string ProgrammingLanguagesJson { get; set; } = "[]";
    public string FrameworksJson { get; set; } = "[]";
    public string DatabasesJson { get; set; } = "[]";
    public string EducationJson { get; set; } = "[]";
    public string CertificationsJson { get; set; } = "[]";
    public string CurrentDesignation { get; set; } = string.Empty;
    public string PreviousDesignationsJson { get; set; } = "[]";
    public string SearchKeywordsJson { get; set; } = "[]";
    public string ResumeOriginalFileName { get; set; } = string.Empty;
    public string ResumeStoredFileName { get; set; } = string.Empty;
    public string ResumeContentType { get; set; } = string.Empty;
    public DateTime? ResumeUploadedAtUtc { get; set; }
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
