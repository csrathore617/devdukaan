using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text.Json;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using DevDukaan.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;

namespace DevDukaan.Api.Controllers;

[ApiController]
[Authorize(Roles = "CareerPilotUser")]
[Route("api/careerpilot")]
public class CareerPilotProfileController : ControllerBase
{
    private const int MaxListItems = 50;
    private readonly AppDbContext _db;
    private readonly CareerPilotResumeService _resumeService;
    private readonly ILogger<CareerPilotProfileController> _logger;

    public CareerPilotProfileController(
        AppDbContext db,
        CareerPilotResumeService resumeService,
        ILogger<CareerPilotProfileController> logger)
    {
        _db = db;
        _resumeService = resumeService;
        _logger = logger;
    }

    [HttpGet("profile")]
    public async Task<IActionResult> GetProfile()
    {
        var user = await GetCurrentUserAsync();
        if (user is null) return Unauthorized();

        var profile = await GetOrCreateProfileAsync(user);
        return Ok(ToResponse(profile));
    }

    [HttpPut("profile")]
    public async Task<IActionResult> UpdateProfile([FromBody] UpdateCareerPilotProfileRequest request)
    {
        if (!TryValidateList(request.PreviousCompanies, nameof(request.PreviousCompanies), out var error) ||
            !TryValidateList(request.TechnicalSkills, nameof(request.TechnicalSkills), out error) ||
            !TryValidateList(request.ProgrammingLanguages, nameof(request.ProgrammingLanguages), out error) ||
            !TryValidateList(request.Frameworks, nameof(request.Frameworks), out error) ||
            !TryValidateList(request.Databases, nameof(request.Databases), out error) ||
            !TryValidateList(request.Education, nameof(request.Education), out error) ||
            !TryValidateList(request.Certifications, nameof(request.Certifications), out error) ||
            !TryValidateList(request.PreviousDesignations, nameof(request.PreviousDesignations), out error) ||
            !TryValidateList(request.SearchKeywords, nameof(request.SearchKeywords), out error))
        {
            return BadRequest(new { message = error });
        }

        if (request.TotalYearsExperience is < 0 or > 80)
        {
            return BadRequest(new { message = "Experience must be between 0 and 80 years." });
        }

        var user = await GetCurrentUserAsync();
        if (user is null) return Unauthorized();

        var profile = await GetOrCreateProfileAsync(user);
        profile.CandidateName = request.CandidateName.Trim();
        profile.Email = request.Email.Trim();
        profile.Mobile = request.Mobile.Trim();
        profile.CurrentCompany = request.CurrentCompany.Trim();
        profile.PreviousCompaniesJson = SerializeList(request.PreviousCompanies);
        profile.TotalYearsExperience = request.TotalYearsExperience;
        profile.TechnicalSkillsJson = SerializeList(request.TechnicalSkills);
        profile.ProgrammingLanguagesJson = SerializeList(request.ProgrammingLanguages);
        profile.FrameworksJson = SerializeList(request.Frameworks);
        profile.DatabasesJson = SerializeList(request.Databases);
        profile.EducationJson = SerializeList(request.Education);
        profile.CertificationsJson = SerializeList(request.Certifications);
        profile.CurrentDesignation = request.CurrentDesignation.Trim();
        profile.PreviousDesignationsJson = SerializeList(request.PreviousDesignations);
        profile.SearchKeywordsJson = SerializeList(request.SearchKeywords);
        profile.UpdatedAtUtc = DateTime.UtcNow;

        await _db.SaveChangesAsync();
        return Ok(ToResponse(profile));
    }

    [HttpPost("resume")]
    [EnableRateLimiting("CareerPilotResume")]
    [RequestSizeLimit(CareerPilotResumeService.MaxResumeBytes + 64 * 1024)]
    public async Task<IActionResult> UploadResume(
        [FromForm] IFormFile? resume,
        CancellationToken cancellationToken)
    {
        if (resume is null)
        {
            return BadRequest(new { message = "Choose a resume file to upload." });
        }

        var user = await GetCurrentUserAsync();
        if (user is null) return Unauthorized();

        ParsedResume parsed;
        try
        {
            parsed = await _resumeService.ParseAsync(resume, cancellationToken);
        }
        catch (ResumeValidationException exception)
        {
            return BadRequest(new { message = exception.Message });
        }

        var profile = await GetOrCreateProfileAsync(user);
        var previousStoredFileName = profile.ResumeStoredFileName;
        var storedFileName = await _resumeService.SaveAsync(user.Id, parsed.Bytes, parsed.Extension, cancellationToken);

        if (!string.IsNullOrWhiteSpace(parsed.Fields.CandidateName))
        {
            profile.CandidateName = parsed.Fields.CandidateName;
        }
        else if (string.IsNullOrWhiteSpace(profile.CandidateName))
        {
            profile.CandidateName = user.DisplayName;
        }

        if (!string.IsNullOrWhiteSpace(parsed.Fields.Email))
        {
            profile.Email = parsed.Fields.Email;
        }

        if (!string.IsNullOrWhiteSpace(parsed.Fields.Mobile))
        {
            profile.Mobile = parsed.Fields.Mobile;
        }

        profile.TotalYearsExperience = parsed.Fields.TotalYearsExperience;
        profile.CurrentDesignation = parsed.Fields.CurrentDesignation;
        profile.CurrentCompany = parsed.Fields.CurrentCompany;
        profile.PreviousCompaniesJson = SerializeList(parsed.Fields.PreviousCompanies);
        profile.TechnicalSkillsJson = SerializeList(parsed.Fields.TechnicalSkills);
        profile.ProgrammingLanguagesJson = SerializeList(parsed.Fields.ProgrammingLanguages);
        profile.FrameworksJson = SerializeList(parsed.Fields.Frameworks);
        profile.DatabasesJson = SerializeList(parsed.Fields.Databases);
        profile.EducationJson = SerializeList(parsed.Fields.Education);
        profile.CertificationsJson = SerializeList(parsed.Fields.Certifications);
        profile.PreviousDesignationsJson = SerializeList(parsed.Fields.PreviousDesignations);
        profile.SearchKeywordsJson = SerializeList(parsed.Fields.SearchKeywords);
        profile.ResumeOriginalFileName = Path.GetFileName(resume.FileName);
        profile.ResumeStoredFileName = storedFileName;
        profile.ResumeContentType = ContentTypeFor(parsed.Extension);
        profile.ResumeUploadedAtUtc = DateTime.UtcNow;
        profile.UpdatedAtUtc = DateTime.UtcNow;

        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            _resumeService.Delete(user.Id, storedFileName);
            throw;
        }

        if (!string.IsNullOrWhiteSpace(previousStoredFileName))
        {
            try
            {
                _resumeService.Delete(user.Id, previousStoredFileName);
            }
            catch (IOException exception)
            {
                _logger.LogWarning(exception, "Could not remove the replaced resume for user {UserId}", user.Id);
            }
        }

        return Ok(ToResponse(profile));
    }

    [HttpGet("resume")]
    public async Task<IActionResult> DownloadResume()
    {
        var user = await GetCurrentUserAsync();
        if (user is null) return Unauthorized();

        var profile = await _db.CareerPilotProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.UserId == user.Id);
        if (profile is null || string.IsNullOrWhiteSpace(profile.ResumeStoredFileName))
        {
            return NotFound(new { message = "No resume has been uploaded." });
        }

        var stream = _resumeService.OpenRead(user.Id, profile.ResumeStoredFileName);
        return File(stream, profile.ResumeContentType, profile.ResumeOriginalFileName, enableRangeProcessing: false);
    }

    [HttpDelete("resume")]
    public async Task<IActionResult> DeleteResume()
    {
        var user = await GetCurrentUserAsync();
        if (user is null) return Unauthorized();

        var profile = await _db.CareerPilotProfiles
            .FirstOrDefaultAsync(candidate => candidate.UserId == user.Id);
        if (profile is null || string.IsNullOrWhiteSpace(profile.ResumeStoredFileName))
        {
            return NotFound(new { message = "No resume has been uploaded." });
        }

        var storedFileName = profile.ResumeStoredFileName;
        profile.ResumeOriginalFileName = string.Empty;
        profile.ResumeStoredFileName = string.Empty;
        profile.ResumeContentType = string.Empty;
        profile.ResumeUploadedAtUtc = null;
        profile.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync();
        _resumeService.Delete(user.Id, storedFileName);
        return NoContent();
    }

    private async Task<CareerPilotUser?> GetCurrentUserAsync()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsedUserId)) return null;

        return await _db.CareerPilotUsers
            .FirstOrDefaultAsync(user => user.Id == parsedUserId && user.IsActive);
    }

    private async Task<CareerPilotProfile> GetOrCreateProfileAsync(CareerPilotUser user)
    {
        var profile = await _db.CareerPilotProfiles
            .FirstOrDefaultAsync(candidate => candidate.UserId == user.Id);
        if (profile is not null) return profile;

        profile = new CareerPilotProfile
        {
            UserId = user.Id,
            CandidateName = user.DisplayName,
            Email = user.Email
        };
        _db.CareerPilotProfiles.Add(profile);
        await _db.SaveChangesAsync();
        return profile;
    }

    private static CareerPilotProfileResponse ToResponse(CareerPilotProfile profile)
    {
        return new CareerPilotProfileResponse(
            profile.UserId,
            profile.CandidateName,
            profile.Email,
            profile.Mobile,
            profile.CurrentCompany,
            DeserializeList(profile.PreviousCompaniesJson),
            profile.TotalYearsExperience,
            DeserializeList(profile.TechnicalSkillsJson),
            DeserializeList(profile.ProgrammingLanguagesJson),
            DeserializeList(profile.FrameworksJson),
            DeserializeList(profile.DatabasesJson),
            DeserializeList(profile.EducationJson),
            DeserializeList(profile.CertificationsJson),
            profile.CurrentDesignation,
            DeserializeList(profile.PreviousDesignationsJson),
            DeserializeList(profile.SearchKeywordsJson),
            profile.ResumeOriginalFileName,
            profile.ResumeUploadedAtUtc,
            profile.UpdatedAtUtc);
    }

    private static bool TryValidateList(IReadOnlyCollection<string>? values, string name, out string error)
    {
        if (values is { Count: > MaxListItems } ||
            values?.Any(value => value is null || value.Length > 120 || value.Contains('\0')) == true)
        {
            error = $"{name} must contain at most {MaxListItems} items, each no longer than 120 characters.";
            return false;
        }

        error = string.Empty;
        return true;
    }

    private static string SerializeList(IEnumerable<string>? values)
    {
        return JsonSerializer.Serialize(
            (values ?? []).Select(value => value.Trim()).Where(value => value.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase));
    }

    private static string[] DeserializeList(string value)
    {
        return JsonSerializer.Deserialize<string[]>(value) ?? [];
    }

    private static string ContentTypeFor(string extension)
    {
        return extension switch
        {
            ".pdf" => "application/pdf",
            ".doc" => "application/msword",
            ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            _ => "application/octet-stream"
        };
    }
}

public class UpdateCareerPilotProfileRequest
{
    [StringLength(120)]
    public string CandidateName { get; set; } = string.Empty;

    [EmailAddress, StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [StringLength(40)]
    public string Mobile { get; set; } = string.Empty;

    [StringLength(160)]
    public string CurrentCompany { get; set; } = string.Empty;

    [Range(0, 80)]
    public double? TotalYearsExperience { get; set; }

    [StringLength(160)]
    public string CurrentDesignation { get; set; } = string.Empty;

    public string[] PreviousCompanies { get; set; } = [];
    public string[] TechnicalSkills { get; set; } = [];
    public string[] ProgrammingLanguages { get; set; } = [];
    public string[] Frameworks { get; set; } = [];
    public string[] Databases { get; set; } = [];
    public string[] Education { get; set; } = [];
    public string[] Certifications { get; set; } = [];
    public string[] PreviousDesignations { get; set; } = [];
    public string[] SearchKeywords { get; set; } = [];
}

public record CareerPilotProfileResponse(
    Guid UserId,
    string CandidateName,
    string Email,
    string Mobile,
    string CurrentCompany,
    string[] PreviousCompanies,
    double? TotalYearsExperience,
    string[] TechnicalSkills,
    string[] ProgrammingLanguages,
    string[] Frameworks,
    string[] Databases,
    string[] Education,
    string[] Certifications,
    string CurrentDesignation,
    string[] PreviousDesignations,
    string[] SearchKeywords,
    string ResumeOriginalFileName,
    DateTime? ResumeUploadedAtUtc,
    DateTime UpdatedAtUtc);
