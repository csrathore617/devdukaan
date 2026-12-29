using System.ComponentModel.DataAnnotations;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[Route("api/restaurant/branches")]
public class RestaurantBranchesController : RestaurantTenantController
{
    public RestaurantBranchesController(AppDbContext db) : base(db) { }

    [HttpGet]
    public async Task<IActionResult> List() =>
        Ok(await Db.Branches.AsNoTracking().Where(b => b.OwnerId == OwnerId).OrderBy(b => b.Name).ToListAsync());

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] BranchRequest request)
    {
        var name = request.Name.Trim();
        if (name.Length == 0) return BadRequest(new { message = "Branch name is required." });
        if (await Db.Branches.AnyAsync(b => b.OwnerId == OwnerId && b.Name == name))
            return Conflict(new { message = "A branch with this name already exists." });

        var branch = new Branch { OwnerId = OwnerId, Name = name, Address = request.Address.Trim(), IsActive = request.IsActive };
        Db.Branches.Add(branch);
        Audit("branch.created", name, branch.Id);
        await Db.SaveChangesAsync();
        return Ok(branch);
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, [FromBody] BranchRequest request)
    {
        var branch = await Db.Branches.FirstOrDefaultAsync(b => b.Id == id && b.OwnerId == OwnerId);
        if (branch is null) return NotFound(new { message = "Branch was not found." });

        var name = request.Name.Trim();
        if (name.Length == 0) return BadRequest(new { message = "Branch name is required." });
        if (await Db.Branches.AnyAsync(b => b.OwnerId == OwnerId && b.Id != id && b.Name == name))
            return Conflict(new { message = "A branch with this name already exists." });

        var before = $"{branch.Name} (active={branch.IsActive})";
        branch.Name = name;
        branch.Address = request.Address.Trim();
        branch.IsActive = request.IsActive;
        Audit("branch.updated", $"{before} -> {name} (active={branch.IsActive})", branch.Id);
        await Db.SaveChangesAsync();
        return Ok(branch);
    }
}

public class BranchRequest
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string Name { get; set; } = string.Empty;

    [StringLength(300)]
    public string Address { get; set; } = string.Empty;

    public bool IsActive { get; set; } = true;
}
