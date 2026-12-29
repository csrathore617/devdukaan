using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[Route("api/restaurant")]
public class RestaurantSettingsController : RestaurantTenantController
{
    public RestaurantSettingsController(AppDbContext db) : base(db) { }

    // AI features are off until the owner turns them on.
    [HttpGet("settings")]
    public async Task<IActionResult> Get()
    {
        var settings = await Db.RestaurantSettings.AsNoTracking().FirstOrDefaultAsync(s => s.OwnerId == OwnerId);
        return Ok(new { aiEnabled = settings?.AiEnabled ?? false, taxRate = settings?.TaxRate ?? 5 });
    }

    [HttpPut("settings")]
    public async Task<IActionResult> Update([FromBody] UpdateRestaurantSettingsRequest request)
    {
        var settings = await Db.RestaurantSettings.FirstOrDefaultAsync(s => s.OwnerId == OwnerId);
        if (settings is null)
        {
            settings = new RestaurantSettings { OwnerId = OwnerId };
            Db.RestaurantSettings.Add(settings);
        }

        settings.AiEnabled = request.AiEnabled;
        if (request.TaxRate is not null)
        {
            settings.TaxRate = request.TaxRate.Value;
        }
        settings.UpdatedAtUtc = DateTime.UtcNow;
        Audit("settings.ai", $"aiEnabled={request.AiEnabled}; taxRate={settings.TaxRate}");
        await Db.SaveChangesAsync();
        return Ok(new { aiEnabled = settings.AiEnabled, taxRate = settings.TaxRate });
    }

    [HttpGet("audit")]
    public async Task<IActionResult> AuditHistory() =>
        Ok(await Db.AuditEntries.AsNoTracking()
            .Where(a => a.OwnerId == OwnerId)
            .OrderByDescending(a => a.CreatedAtUtc)
            .Take(200)
            .ToListAsync());
}

public class UpdateRestaurantSettingsRequest
{
    public bool AiEnabled { get; set; }

    [System.ComponentModel.DataAnnotations.Range(typeof(decimal), "0", "100")]
    public decimal? TaxRate { get; set; }
}
