using System.Security.Claims;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using DevDukaan.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[ApiController]
[Route("api/careerpilot/linkedin")]
public sealed class CareerPilotLinkedInController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly CareerPilotLinkedInService _linkedIn;
    private readonly ILogger<CareerPilotLinkedInController> _logger;

    public CareerPilotLinkedInController(
        AppDbContext db,
        CareerPilotLinkedInService linkedIn,
        ILogger<CareerPilotLinkedInController> logger)
    {
        _db = db;
        _linkedIn = linkedIn;
        _logger = logger;
    }

    [Authorize(Roles = "CareerPilotUser")]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpGet("connect")]
    public IActionResult Connect()
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        try
        {
            return Ok(new { authorizationUrl = _linkedIn.CreateAuthorizationUrl(userId, HttpContext) });
        }
        catch (LinkedInIntegrationException exception)
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { message = exception.Message });
        }
    }

    [AllowAnonymous]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpGet("callback")]
    public async Task<IActionResult> Callback(
        [FromQuery] string? code,
        [FromQuery] string? error,
        CancellationToken cancellationToken)
    {
        if (!_linkedIn.TryValidateState(Request, out var userId))
        {
            _linkedIn.ClearStateCookie(Response);
            return BadRequest(new { message = "LinkedIn sign-in expired or could not be verified. Please try again." });
        }

        _linkedIn.ClearStateCookie(Response);

        if (!string.IsNullOrWhiteSpace(error))
        {
            return RedirectToWorkspace("cancelled");
        }

        if (string.IsNullOrWhiteSpace(code) || code.Length > 4096)
        {
            return RedirectToWorkspace("error");
        }

        var user = await _db.CareerPilotUsers
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.Id == userId && candidate.IsActive, cancellationToken);
        if (user is null)
        {
            return RedirectToWorkspace("error");
        }

        LinkedInMemberProfile member;
        try
        {
            member = await _linkedIn.GetAuthorizedMemberProfileAsync(code, cancellationToken);
        }
        catch (LinkedInIntegrationException exception)
        {
            _logger.LogWarning(exception, "LinkedIn profile connection failed for CareerPilot user {UserId}", userId);
            return RedirectToWorkspace("error");
        }

        var alreadyLinked = await _db.CareerPilotLinkedInConnections
            .AnyAsync(connection =>
                connection.LinkedInSubject == member.Subject && connection.UserId != userId,
                cancellationToken);
        if (alreadyLinked)
        {
            return RedirectToWorkspace("already-linked");
        }

        var connection = await _db.CareerPilotLinkedInConnections
            .FirstOrDefaultAsync(candidate => candidate.UserId == userId, cancellationToken);
        if (connection is null)
        {
            connection = new CareerPilotLinkedInConnection { UserId = userId };
            _db.CareerPilotLinkedInConnections.Add(connection);
        }

        connection.LinkedInSubject = member.Subject;
        connection.Name = member.Name;
        connection.Email = member.Email;
        connection.ConnectedAtUtc = DateTime.UtcNow;

        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (
            exception.InnerException is SqliteException { SqliteErrorCode: 19 })
        {
            _logger.LogWarning(exception, "LinkedIn account is already linked to another CareerPilot user");
            return RedirectToWorkspace("already-linked");
        }

        return RedirectToWorkspace("connected");
    }

    [Authorize(Roles = "CareerPilotUser")]
    [HttpGet]
    public async Task<IActionResult> GetConnection(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        var connection = await _db.CareerPilotLinkedInConnections
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.UserId == userId, cancellationToken);

        return Ok(new LinkedInConnectionResponse(
            _linkedIn.IsConfigured,
            connection is not null,
            connection?.Name ?? string.Empty,
            connection?.Email ?? string.Empty,
            connection?.ConnectedAtUtc));
    }

    [Authorize(Roles = "CareerPilotUser")]
    [HttpDelete]
    public async Task<IActionResult> Disconnect(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        var connection = await _db.CareerPilotLinkedInConnections
            .FirstOrDefaultAsync(candidate => candidate.UserId == userId, cancellationToken);
        if (connection is null)
        {
            return NoContent();
        }

        _db.CareerPilotLinkedInConnections.Remove(connection);
        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private bool TryGetCurrentUserId(out Guid userId)
    {
        return Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out userId);
    }

    private IActionResult RedirectToWorkspace(string result)
    {
        try
        {
            return Redirect(_linkedIn.BuildWorkspaceRedirect(result));
        }
        catch (LinkedInIntegrationException exception)
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { message = exception.Message });
        }
    }
}

public sealed record LinkedInConnectionResponse(
    bool Configured,
    bool Connected,
    string Name,
    string Email,
    DateTime? ConnectedAtUtc);
