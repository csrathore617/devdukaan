using System.Security.Claims;
using DevDukaan.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using DevDukaan.Api.Models;

namespace DevDukaan.Api.Controllers;

// Base class for tenant data. The owner id always comes from the token, never from the request,
// and disabled or expired accounts are rejected on every call.
[ApiController]
[Authorize(Roles = "RestaurantUser")]
public abstract class RestaurantTenantController : ControllerBase, IAsyncActionFilter
{
    protected readonly AppDbContext Db;
    protected Guid OwnerId { get; private set; }

    protected RestaurantTenantController(AppDbContext db) => Db = db;

    [NonAction]
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var now = DateTime.UtcNow;
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ||
            !await Db.RestaurantUsers.AnyAsync(u => u.Id == id && u.IsActive && u.ExpiresAtUtc > now))
        {
            context.Result = Unauthorized(new { message = "Your restaurant account is inactive or expired." });
            return;
        }

        OwnerId = id;
        await next();
    }

    // Added to the same SaveChanges as the change it records.
    protected void Audit(string action, string details, Guid? branchId = null) =>
        Db.AuditEntries.Add(new AuditEntry { OwnerId = OwnerId, BranchId = branchId, Action = action, Details = details });
}
