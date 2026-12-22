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
[Route("api/careerpilot/auth")]
public class CareerPilotAuthController : ControllerBase
{
    private const string SessionCookieName = "CareerPilot.Session";
    private readonly AppDbContext _db;
    private readonly IConfiguration _configuration;

    public CareerPilotAuthController(AppDbContext db, IConfiguration configuration)
    {
        _db = db;
        _configuration = configuration;
    }

    [AllowAnonymous]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterCareerPilotRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var displayName = request.DisplayName.Trim();
        if (displayName.Length == 0)
        {
            return BadRequest(new { message = "Name is required." });
        }

        if (Encoding.UTF8.GetByteCount(request.Password) > 72)
        {
            return BadRequest(new { message = "Password must be no longer than 72 UTF-8 bytes." });
        }

        if (await _db.CareerPilotUsers.AnyAsync(user => user.Email == email))
        {
            return Conflict(new { message = "An account with this email already exists." });
        }

        var user = new CareerPilotUser
        {
            Email = email,
            DisplayName = displayName,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password)
        };
        _db.CareerPilotUsers.Add(user);

        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException exception) when (exception.InnerException is Microsoft.Data.Sqlite.SqliteException { SqliteErrorCode: 19 })
        {
            return Conflict(new { message = "An account with this email already exists." });
        }

        return CreateSession(user);
    }

    [AllowAnonymous]
    [EnableRateLimiting("CareerPilotAuth")]
    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginCareerPilotRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await _db.CareerPilotUsers.FirstOrDefaultAsync(
            candidate => candidate.Email == email && candidate.IsActive);

        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            return Unauthorized(new { message = "Invalid email or password." });
        }

        return CreateSession(user);
    }

    [Authorize(Roles = "CareerPilotUser")]
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsedUserId))
        {
            return Unauthorized();
        }

        var user = await _db.CareerPilotUsers
            .AsNoTracking()
            .Where(candidate => candidate.Id == parsedUserId && candidate.IsActive)
            .Select(candidate => new CareerPilotUserResponse(
                candidate.Id,
                candidate.Email,
                candidate.DisplayName,
                candidate.CreatedAtUtc))
            .FirstOrDefaultAsync();

        return user is null ? Unauthorized() : Ok(user);
    }

    [AllowAnonymous]
    [HttpPost("logout")]
    public IActionResult Logout()
    {
        Response.Cookies.Delete(SessionCookieName, new CookieOptions
        {
            Path = "/api/careerpilot",
            Secure = true,
            HttpOnly = true,
            SameSite = SameSiteMode.Strict
        });
        return NoContent();
    }

    private IActionResult CreateSession(CareerPilotUser user)
    {
        var expiresAt = DateTime.UtcNow.AddHours(1);
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email),
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.DisplayName),
            new Claim(ClaimTypes.Role, "CareerPilotUser")
        };
        var signingKey = new SymmetricSecurityKey(
            Encoding.UTF8.GetBytes(_configuration["JwtSettings:Key"]!));
        var signingCredentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: _configuration["JwtSettings:Issuer"] ?? "DevDukaan.Api",
            audience: _configuration["JwtSettings:Audience"] ?? "DevDukaan.Web",
            claims: claims,
            expires: expiresAt,
            signingCredentials: signingCredentials);
        var serializedToken = new JwtSecurityTokenHandler().WriteToken(token);

        Response.Cookies.Append(SessionCookieName, serializedToken, new CookieOptions
        {
            Path = "/api/careerpilot",
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Strict,
            Expires = expiresAt
        });

        return Ok(new CareerPilotUserResponse(user.Id, user.Email, user.DisplayName, user.CreatedAtUtc));
    }
}

public class RegisterCareerPilotRequest
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string DisplayName { get; set; } = string.Empty;

    [Required, EmailAddress, StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(12), MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public class LoginCareerPilotRequest
{
    [Required, EmailAddress, StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(1), MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public record CareerPilotUserResponse(Guid Id, string Email, string DisplayName, DateTime CreatedAtUtc);
