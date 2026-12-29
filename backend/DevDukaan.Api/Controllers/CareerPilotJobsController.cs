using System.Security.Claims;
using System.Text.Json;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using DevDukaan.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[ApiController]
[Authorize(Roles = "CareerPilotUser")]
[Route("api/careerpilot/jobs")]
public sealed class CareerPilotJobsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly CareerPilotJobDiscoveryService _discovery;

    public CareerPilotJobsController(AppDbContext db, CareerPilotJobDiscoveryService discovery)
    {
        _db = db;
        _discovery = discovery;
    }

    [HttpGet("status")]
    public IActionResult GetStatus() =>
        Ok(new JobDiscoveryStatus(_discovery.AdzunaConfigured, _discovery.HunterConfigured));

    [HttpGet]
    public async Task<IActionResult> GetSavedJobs(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId)) return Unauthorized();
        var jobs = await _db.CareerPilotJobs.AsNoTracking()
            .Where(job => job.UserId == userId)
            .OrderByDescending(job => job.SavedAtUtc)
            .Take(100)
            .ToArrayAsync(cancellationToken);
        return Ok(jobs.Select(ToResponse));
    }

    [HttpPost("search")]
    [EnableRateLimiting("CareerPilotJobSearch")]
    public async Task<IActionResult> Search(
        [FromBody] JobSearchRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId)) return Unauthorized();
        if (request.Location?.Length > 120 || request.Location?.Contains('\0') == true)
        {
            return BadRequest(new { message = "Location must be no longer than 120 characters." });
        }

        var profile = await _db.CareerPilotProfiles.AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.UserId == userId, cancellationToken);
        if (profile is null) return BadRequest(new { message = "Upload a resume and complete your profile before searching." });

        IReadOnlyList<DiscoveredCareerPilotJob> discovered;
        try
        {
            discovered = await _discovery.SearchAsync(profile, request.Location, cancellationToken);
        }
        catch (JobProviderException exception)
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { message = exception.Message });
        }

        foreach (var item in discovered)
        {
            var job = await _db.CareerPilotJobs.FirstOrDefaultAsync(
                candidate => candidate.UserId == userId &&
                    candidate.Source == item.Source &&
                    candidate.SourceId == item.SourceId,
                cancellationToken);
            if (job is null)
            {
                job = new CareerPilotJob
                {
                    UserId = userId,
                    Source = item.Source,
                    SourceId = item.SourceId
                };
                _db.CareerPilotJobs.Add(job);
            }

            job.Company = item.Company;
            job.Title = item.Title;
            job.Description = item.Description;
            job.Location = item.Location;
            job.Url = item.Url;
            job.EmploymentType = item.EmploymentType;
            job.RequiredExperience = item.RequiredExperience;
            job.DiscoveredAtUtc = item.DiscoveredAtUtc;
            job.MatchPercentage = item.MatchPercentage;
        }

        await _db.SaveChangesAsync(cancellationToken);
        var sourceIds = discovered.Select(item => item.SourceId).ToArray();
        var savedJobs = await _db.CareerPilotJobs.AsNoTracking()
            .Where(job => job.UserId == userId && job.Source == "Adzuna" && sourceIds.Contains(job.SourceId))
            .ToArrayAsync(cancellationToken);
        return Ok(new JobSearchResponse(savedJobs.Select(ToResponse).ToArray()));
    }

    [HttpPost("{jobId:guid}/contacts")]
    [EnableRateLimiting("CareerPilotJobSearch")]
    public async Task<IActionResult> FindCompanyEmails(
        Guid jobId,
        [FromBody] FindCompanyEmailsRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId)) return Unauthorized();

        var job = await _db.CareerPilotJobs.FirstOrDefaultAsync(
            candidate => candidate.Id == jobId && candidate.UserId == userId,
            cancellationToken);
        if (job is null) return NotFound(new { message = "Saved job not found." });

        IReadOnlyList<JobContactEmail> emails;
        try
        {
            emails = await _discovery.FindGenericCompanyEmailsAsync(request.Domain, cancellationToken);
        }
        catch (JobProviderException exception)
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { message = exception.Message });
        }

        job.CompanyDomain = request.Domain.Trim().ToLowerInvariant();
        job.ContactEmailsJson = JsonSerializer.Serialize(emails);
        await _db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(job));
    }

    private bool TryGetCurrentUserId(out Guid userId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out userId);

    private static CareerPilotJobResponse ToResponse(CareerPilotJob job) =>
        new(
            job.Id,
            job.SourceId,
            job.Source,
            job.Company,
            job.Title,
            job.Description,
            job.Location,
            job.Url,
            job.EmploymentType,
            job.RequiredExperience,
            job.DiscoveredAtUtc,
            job.MatchPercentage,
            job.CompanyDomain,
            JsonSerializer.Deserialize<JobContactEmail[]>(job.ContactEmailsJson) ?? []);
}

public sealed class JobSearchRequest
{
    public string Location { get; set; } = string.Empty;
}

public sealed class FindCompanyEmailsRequest
{
    [System.ComponentModel.DataAnnotations.Required]
    public string Domain { get; set; } = string.Empty;
}

public sealed record JobDiscoveryStatus(bool AdzunaConfigured, bool HunterConfigured);
public sealed record JobSearchResponse(IReadOnlyCollection<CareerPilotJobResponse> Jobs);
public sealed record CareerPilotJobResponse(
    Guid Id,
    string SourceId,
    string Source,
    string Company,
    string Title,
    string Description,
    string Location,
    string Url,
    string EmploymentType,
    string RequiredExperience,
    DateTime? DiscoveredAtUtc,
    double MatchPercentage,
    string CompanyDomain,
    IReadOnlyCollection<JobContactEmail> ContactEmails);
