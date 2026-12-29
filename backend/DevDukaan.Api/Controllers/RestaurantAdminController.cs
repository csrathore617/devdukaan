using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[ApiController]
[Authorize(Roles = "Administrator")]
[Route("api/restaurant/admin/users")]
public class RestaurantAdminController : ControllerBase
{
    private readonly AppDbContext _db;

    public RestaurantAdminController(AppDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> GetUsers()
    {
        var now = DateTime.UtcNow;
        var users = await _db.RestaurantUsers
            .AsNoTracking()
            .OrderByDescending(user => user.CreatedAtUtc)
            .Take(500)
            .Select(user => new RestaurantUserResponse(
                user.Id,
                user.FullName,
                user.Email,
                user.IsActive,
                user.CreatedAtUtc,
                user.ExpiresAtUtc,
                user.ExpiresAtUtc <= now))
            .ToListAsync();

        return Ok(users);
    }

    [HttpPatch("{id:guid}")]
    public async Task<IActionResult> UpdateUser(Guid id, [FromBody] UpdateRestaurantUserRequest request)
    {
        var user = await _db.RestaurantUsers.FirstOrDefaultAsync(candidate => candidate.Id == id);
        if (user is null)
        {
            return NotFound(new { message = "Restaurant user was not found." });
        }

        var administratorId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "unknown";
        user.ExpiresAtUtc = request.ExpiresAtUtc.UtcDateTime;
        user.IsActive = request.IsActive;
        await _db.SaveChangesAsync();

        return Ok(new
        {
            message = "Restaurant account updated.",
            user = new RestaurantUserResponse(
                user.Id,
                user.FullName,
                user.Email,
                user.IsActive,
                user.CreatedAtUtc,
                user.ExpiresAtUtc,
                user.ExpiresAtUtc <= DateTime.UtcNow),
            updatedBy = administratorId
        });
    }
}

public class UpdateRestaurantUserRequest
{
    [Required]
    public DateTimeOffset ExpiresAtUtc { get; set; }

    public bool IsActive { get; set; }
}
