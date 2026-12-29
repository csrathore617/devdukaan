using System.ComponentModel.DataAnnotations;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace DevDukaan.Api.Controllers;

[ApiController]
[Route("api/restaurant/auth")]
public class RestaurantAuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IConfiguration _configuration;

    public RestaurantAuthController(AppDbContext db, IConfiguration configuration)
    {
        _db = db;
        _configuration = configuration;
    }

    [AllowAnonymous]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterRestaurantUserRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var fullName = request.FullName.Trim();
        if (fullName.Length == 0)
        {
            return BadRequest(new { message = "Name is required." });
        }

        if (Encoding.UTF8.GetByteCount(request.Password) > 72)
        {
            return BadRequest(new { message = "Password must be no longer than 72 UTF-8 bytes." });
        }

        if (await _db.RestaurantUsers.AnyAsync(user => user.Email == email))
        {
            return Conflict(new { message = "An account with this email already exists." });
        }

        var trialDays = _configuration.GetValue<int?>("Restaurant:TrialDays") ?? 14;
        if (trialDays is < 1 or > 365)
        {
            throw new InvalidOperationException("Restaurant:TrialDays must be between 1 and 365.");
        }

        var user = new RestaurantUser
        {
            Email = email,
            FullName = fullName,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            ExpiresAtUtc = DateTime.UtcNow.AddDays(trialDays)
        };
        _db.RestaurantUsers.Add(user);

        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException exception) when (
            exception.InnerException is Microsoft.Data.Sqlite.SqliteException { SqliteErrorCode: 19 })
        {
            return Conflict(new { message = "An account with this email already exists." });
        }

        return Ok(CreateSession(user));
    }

    [AllowAnonymous]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginRestaurantUserRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await _db.RestaurantUsers.FirstOrDefaultAsync(candidate => candidate.Email == email);

        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            return Unauthorized(new { message = "Invalid email or password." });
        }

        if (!user.IsActive)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "This account is disabled. Contact the administrator." });
        }

        if (user.ExpiresAtUtc <= DateTime.UtcNow)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                message = "Your access has expired. Contact the administrator to renew your account.",
                expiresAtUtc = user.ExpiresAtUtc
            });
        }

        return Ok(CreateSession(user));
    }

    [Authorize(Roles = "RestaurantUser")]
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsedUserId))
        {
            return Unauthorized();
        }

        var user = await _db.RestaurantUsers
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate =>
                candidate.Id == parsedUserId &&
                candidate.IsActive &&
                candidate.ExpiresAtUtc > DateTime.UtcNow);

        return user is null
            ? Unauthorized(new { message = "Your restaurant account is inactive or expired." })
            : Ok(ToResponse(user));
    }

    private RestaurantSessionResponse CreateSession(RestaurantUser user)
    {
        var expiresAt = DateTime.UtcNow.AddHours(8);
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email),
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.FullName),
            new Claim(ClaimTypes.Role, "RestaurantUser")
        };
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_configuration["JwtSettings:Key"]!));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: _configuration["JwtSettings:Issuer"] ?? "DevDukaan.Api",
            audience: _configuration["JwtSettings:Audience"] ?? "DevDukaan.Web",
            claims: claims,
            expires: expiresAt,
            signingCredentials: credentials);
        var serializedToken = new JwtSecurityTokenHandler().WriteToken(token);

        return new RestaurantSessionResponse(serializedToken, expiresAt, ToResponse(user));
    }

    private static RestaurantUserResponse ToResponse(RestaurantUser user) =>
        new(
            user.Id,
            user.FullName,
            user.Email,
            user.IsActive,
            user.CreatedAtUtc,
            user.ExpiresAtUtc,
            user.ExpiresAtUtc <= DateTime.UtcNow);
}

public class RegisterRestaurantUserRequest
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string FullName { get; set; } = string.Empty;

    [Required, EmailAddress, StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(12), MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public class LoginRestaurantUserRequest
{
    [Required, EmailAddress, StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(1), MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public record RestaurantUserResponse(
    Guid Id,
    string FullName,
    string Email,
    bool IsActive,
    DateTime CreatedAtUtc,
    DateTime ExpiresAtUtc,
    bool IsExpired);

public record RestaurantSessionResponse(string Token, DateTime TokenExpiresAtUtc, RestaurantUserResponse User);
