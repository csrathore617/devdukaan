using System.ComponentModel.DataAnnotations;
using DevDukaan.Api.Data;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Controllers;

[Route("api/restaurant/branches/{branchId:guid}")]
public class RestaurantOperationsController : RestaurantTenantController
{
    private static readonly string[] OrderTypes = ["Dine In", "Takeaway", "Home Delivery", "Online Order"];
    private static readonly string[] PaymentMethods = ["Cash", "UPI", "Card", "Bank transfer", "Due"];
    private static readonly string[] OrderStatuses = ["Pending", "Preparing", "Ready", "Served", "Cancelled"];

    public RestaurantOperationsController(AppDbContext db) : base(db) { }

    [HttpGet("products")]
    public async Task<IActionResult> ListProducts(Guid branchId)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var products = await Db.RestaurantProducts
            .AsNoTracking()
            .Where(product => product.OwnerId == OwnerId)
            .OrderBy(product => product.Name)
            .ToListAsync();
        var inventory = await Db.RestaurantInventoryItems
            .AsNoTracking()
            .Where(item => item.OwnerId == OwnerId && item.BranchId == branchId)
            .ToDictionaryAsync(item => item.ProductId);

        return Ok(products.Select(product =>
        {
            inventory.TryGetValue(product.Id, out var item);
            return ToProductResponse(product, item);
        }));
    }

    [HttpPost("products")]
    public async Task<IActionResult> CreateProduct(Guid branchId, [FromBody] CreateRestaurantProductRequest request)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var product = new RestaurantProduct
        {
            OwnerId = OwnerId,
            Name = request.Name.Trim(),
            Category = string.IsNullOrWhiteSpace(request.Category) ? "Other" : request.Category.Trim(),
            Price = request.Price,
            IsVegetarian = request.Vegetarian,
            CreatedAtUtc = DateTime.UtcNow,
            UpdatedAtUtc = DateTime.UtcNow
        };
        var inventory = new RestaurantInventoryItem
        {
            OwnerId = OwnerId,
            BranchId = branchId,
            ProductId = product.Id,
            Quantity = request.Stock,
            IsAvailable = true,
            UpdatedAtUtc = DateTime.UtcNow
        };

        await using var transaction = await Db.Database.BeginTransactionAsync();
        Db.RestaurantProducts.Add(product);
        Db.RestaurantInventoryItems.Add(inventory);
        Audit("product.created", $"{product.Name}; branch={branchId}", branchId);
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(ToProductResponse(product, inventory));
    }

    [HttpPut("products/{productId:guid}")]
    public async Task<IActionResult> UpdateProduct(
        Guid branchId,
        Guid productId,
        [FromBody] UpdateRestaurantProductRequest request)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var product = await Db.RestaurantProducts
            .FirstOrDefaultAsync(item => item.Id == productId && item.OwnerId == OwnerId);
        if (product is null)
        {
            return NotFound(new { message = "Product was not found." });
        }

        var before = $"{product.Name}; price={product.Price}";
        product.Name = request.Name.Trim();
        product.Category = string.IsNullOrWhiteSpace(request.Category) ? "Other" : request.Category.Trim();
        product.Price = request.Price;
        product.IsVegetarian = request.Vegetarian;
        product.UpdatedAtUtc = DateTime.UtcNow;
        Audit("product.updated", $"{before} -> {product.Name}; price={product.Price}", branchId);
        await Db.SaveChangesAsync();

        var inventory = await Db.RestaurantInventoryItems
            .AsNoTracking()
            .FirstOrDefaultAsync(item =>
                item.OwnerId == OwnerId && item.BranchId == branchId && item.ProductId == productId);
        return Ok(ToProductResponse(product, inventory));
    }

    [HttpPut("products/{productId:guid}/inventory")]
    public async Task<IActionResult> UpdateInventory(
        Guid branchId,
        Guid productId,
        [FromBody] UpdateRestaurantInventoryRequest request)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var product = await Db.RestaurantProducts
            .FirstOrDefaultAsync(item => item.Id == productId && item.OwnerId == OwnerId);
        if (product is null)
        {
            return NotFound(new { message = "Product was not found." });
        }

        await using var transaction = await Db.Database.BeginTransactionAsync();
        var inventory = await Db.RestaurantInventoryItems.FirstOrDefaultAsync(item =>
            item.OwnerId == OwnerId && item.BranchId == branchId && item.ProductId == productId);
        if (inventory is null)
        {
            inventory = new RestaurantInventoryItem
            {
                OwnerId = OwnerId,
                BranchId = branchId,
                ProductId = productId
            };
            Db.RestaurantInventoryItems.Add(inventory);
        }

        var previousQuantity = inventory.Quantity;
        inventory.Quantity = request.Quantity;
        inventory.UpdatedAtUtc = DateTime.UtcNow;
        Audit("inventory.adjusted", $"{product.Name}; {previousQuantity} -> {request.Quantity}", branchId);
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(ToProductResponse(product, inventory));
    }

    [HttpPut("products/{productId:guid}/availability")]
    public async Task<IActionResult> UpdateAvailability(
        Guid branchId,
        Guid productId,
        [FromBody] UpdateRestaurantAvailabilityRequest request)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var product = await Db.RestaurantProducts
            .FirstOrDefaultAsync(item => item.Id == productId && item.OwnerId == OwnerId);
        if (product is null)
        {
            return NotFound(new { message = "Product was not found." });
        }

        await using var transaction = await Db.Database.BeginTransactionAsync();
        var inventory = await Db.RestaurantInventoryItems.FirstOrDefaultAsync(item =>
            item.OwnerId == OwnerId && item.BranchId == branchId && item.ProductId == productId);
        if (inventory is null)
        {
            inventory = new RestaurantInventoryItem
            {
                OwnerId = OwnerId,
                BranchId = branchId,
                ProductId = productId,
                Quantity = 0
            };
            Db.RestaurantInventoryItems.Add(inventory);
        }

        inventory.IsAvailable = request.Available;
        inventory.UpdatedAtUtc = DateTime.UtcNow;
        Audit("product.availability", $"{product.Name}; available={request.Available}", branchId);
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(ToProductResponse(product, inventory));
    }

    [HttpGet("orders")]
    public async Task<IActionResult> ListOrders(Guid branchId)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }

        var orders = await Db.RestaurantOrders
            .AsNoTracking()
            .Include(order => order.Items)
            .Where(order => order.OwnerId == OwnerId && order.BranchId == branchId)
            .OrderByDescending(order => order.CreatedAtUtc)
            .Take(200)
            .ToListAsync();
        return Ok(orders.Select(ToOrderResponse));
    }

    [HttpPost("orders")]
    public async Task<IActionResult> CreateOrder(Guid branchId, [FromBody] CreateRestaurantOrderRequest request)
    {
        if (!await OwnsActiveBranch(branchId))
        {
            return NotFound(new { message = "Branch was not found." });
        }
        if (!OrderTypes.Contains(request.OrderType, StringComparer.Ordinal))
        {
            return BadRequest(new { message = "Order type is not supported." });
        }
        if (!PaymentMethods.Contains(request.PaymentMethod, StringComparer.Ordinal))
        {
            return BadRequest(new { message = "Payment method is not supported." });
        }
        if (request.Items.Select(item => item.ProductId).Distinct().Count() != request.Items.Count)
        {
            return BadRequest(new { message = "Each product may appear only once in an order." });
        }

        var productIds = request.Items.Select(item => item.ProductId).ToArray();
        var products = await Db.RestaurantProducts
            .Where(product => product.OwnerId == OwnerId && productIds.Contains(product.Id))
            .ToDictionaryAsync(product => product.Id);
        if (products.Count != productIds.Length || products.Values.Any(product => !product.IsActive))
        {
            return Conflict(new { message = "One or more products are unavailable." });
        }

        var taxRate = await Db.RestaurantSettings
            .Where(settings => settings.OwnerId == OwnerId)
            .Select(settings => (decimal?)settings.TaxRate)
            .FirstOrDefaultAsync() ?? 5;
        var createdAt = DateTime.UtcNow;
        var orderId = Guid.NewGuid();
        var order = new RestaurantOrder
        {
            Id = orderId,
            OwnerId = OwnerId,
            BranchId = branchId,
            OrderNumber = $"DD-{createdAt:yyyyMMdd}-{orderId.ToString("N")[..8].ToUpperInvariant()}",
            OrderType = request.OrderType,
            TableNumber = request.OrderType == "Dine In" ? request.TableNumber?.Trim() : null,
            PaymentMethod = request.PaymentMethod,
            Status = "Pending",
            TaxRate = taxRate,
            CreatedAtUtc = createdAt
        };

        foreach (var requestedItem in request.Items)
        {
            var product = products[requestedItem.ProductId];
            var lineTotal = Math.Round(product.Price * requestedItem.Quantity, 2, MidpointRounding.AwayFromZero);
            order.Items.Add(new RestaurantOrderItem
            {
                OrderId = orderId,
                ProductId = product.Id,
                ProductName = product.Name,
                UnitPrice = product.Price,
                Quantity = requestedItem.Quantity,
                LineTotal = lineTotal
            });
            order.Subtotal += lineTotal;
        }

        order.TaxAmount = Math.Round(order.Subtotal * order.TaxRate / 100, 2, MidpointRounding.AwayFromZero);
        order.Total = order.Subtotal + order.TaxAmount;

        await using var transaction = await Db.Database.BeginTransactionAsync();
        foreach (var requestedItem in request.Items)
        {
            var updated = await Db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                UPDATE "RestaurantInventoryItems"
                SET "Quantity" = "Quantity" - {requestedItem.Quantity}, "UpdatedAtUtc" = {createdAt}
                WHERE "OwnerId" = {OwnerId}
                    AND "BranchId" = {branchId}
                    AND "ProductId" = {requestedItem.ProductId}
                    AND "Quantity" >= {requestedItem.Quantity}
                    AND "IsAvailable" = {true}
                    AND EXISTS (
                        SELECT 1
                        FROM "RestaurantProducts" p
                        WHERE p."Id" = {requestedItem.ProductId}
                            AND p."OwnerId" = {OwnerId}
                            AND p."IsActive" = {true}
                    )
                """);
            if (updated != 1)
            {
                await transaction.RollbackAsync();
                return Conflict(new { message = "Stock changed or is unavailable. Refresh inventory and try again." });
            }
        }

        Db.RestaurantOrders.Add(order);
        Audit("order.created", $"{order.OrderNumber}; total={order.Total}", branchId);
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(ToOrderResponse(order));
    }

    [HttpPatch("orders/{orderId:guid}/status")]
    public async Task<IActionResult> UpdateOrderStatus(
        Guid branchId,
        Guid orderId,
        [FromBody] UpdateRestaurantOrderStatusRequest request)
    {
        if (!OrderStatuses.Contains(request.Status, StringComparer.Ordinal))
        {
            return BadRequest(new { message = "Order status is not supported." });
        }

        var order = await Db.RestaurantOrders
            .Include(item => item.Items)
            .FirstOrDefaultAsync(item =>
                item.Id == orderId && item.OwnerId == OwnerId && item.BranchId == branchId);
        if (order is null)
        {
            return NotFound(new { message = "Order was not found." });
        }
        if (!CanTransition(order.Status, request.Status))
        {
            return Conflict(new { message = $"Order cannot move from {order.Status} to {request.Status}." });
        }

        await using var transaction = await Db.Database.BeginTransactionAsync();
        var changed = await Db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            UPDATE "RestaurantOrders"
            SET "Status" = {request.Status}
            WHERE "Id" = {orderId}
                AND "OwnerId" = {OwnerId}
                AND "BranchId" = {branchId}
                AND "Status" = {order.Status}
            """);
        if (changed != 1)
        {
            await transaction.RollbackAsync();
            return Conflict(new { message = "Order status changed. Refresh and try again." });
        }

        if (request.Status == "Cancelled")
        {
            foreach (var item in order.Items)
            {
                var restored = await Db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    UPDATE "RestaurantInventoryItems"
                    SET "Quantity" = "Quantity" + {item.Quantity}, "UpdatedAtUtc" = {DateTime.UtcNow}
                    WHERE "OwnerId" = {OwnerId}
                        AND "BranchId" = {branchId}
                        AND "ProductId" = {item.ProductId}
                    """);
                if (restored != 1)
                {
                    await transaction.RollbackAsync();
                    return Conflict(new { message = "Inventory could not be restored; contact the administrator." });
                }
            }
        }

        order.Status = request.Status;
        Audit("order.status", $"{order.OrderNumber}; {request.Status}", branchId);
        await Db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(ToOrderResponse(order));
    }

    private async Task<bool> OwnsActiveBranch(Guid branchId) =>
        await Db.Branches.AnyAsync(branch => branch.Id == branchId && branch.OwnerId == OwnerId && branch.IsActive);

    private static bool CanTransition(string current, string next) =>
        current switch
        {
            "Pending" => next is "Preparing" or "Cancelled",
            "Preparing" => next is "Ready" or "Cancelled",
            "Ready" => next is "Served" or "Cancelled",
            _ => false
        };

    private static RestaurantProductResponse ToProductResponse(
        RestaurantProduct product,
        RestaurantInventoryItem? inventory) =>
        new(
            product.Id,
            product.Name,
            product.Category,
            product.Price,
            inventory?.Quantity ?? 0,
            product.IsVegetarian,
            product.IsActive && inventory?.IsAvailable == true,
            inventory?.BranchId);

    private static RestaurantOrderResponse ToOrderResponse(RestaurantOrder order) =>
        new(
            order.Id,
            order.OrderNumber,
            order.CreatedAtUtc.ToString("yyyy-MM-dd"),
            order.CreatedAtUtc,
            order.OrderType,
            order.TableNumber,
            order.PaymentMethod,
            order.Status,
            order.Subtotal,
            order.TaxRate,
            order.TaxAmount,
            order.Total,
            order.Items.Select(item => new RestaurantOrderItemResponse(
                item.ProductId,
                item.ProductName,
                item.UnitPrice,
                item.Quantity,
                item.LineTotal)).ToList());
}

public class CreateRestaurantProductRequest
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string Name { get; set; } = string.Empty;

    [StringLength(60)]
    public string Category { get; set; } = string.Empty;

    [Range(typeof(decimal), "0.01", "99999999")]
    public decimal Price { get; set; }

    public bool Vegetarian { get; set; }

    [Range(0, 1000000)]
    public int Stock { get; set; }
}

public class UpdateRestaurantInventoryRequest
{
    [Range(0, 1000000)]
    public int Quantity { get; set; }
}

public class UpdateRestaurantProductRequest
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string Name { get; set; } = string.Empty;

    [StringLength(60)]
    public string Category { get; set; } = string.Empty;

    [Range(typeof(decimal), "0.01", "99999999")]
    public decimal Price { get; set; }

    public bool Vegetarian { get; set; }
}

public class UpdateRestaurantAvailabilityRequest
{
    public bool Available { get; set; }
}

public class CreateRestaurantOrderRequest
{
    [Required, StringLength(30)]
    public string OrderType { get; set; } = string.Empty;

    [StringLength(40)]
    public string? TableNumber { get; set; }

    [Required, StringLength(30)]
    public string PaymentMethod { get; set; } = string.Empty;

    [Required, MinLength(1), MaxLength(50)]
    public List<CreateRestaurantOrderItemRequest> Items { get; set; } = [];
}

public class CreateRestaurantOrderItemRequest
{
    [Required]
    public Guid ProductId { get; set; }

    [Range(1, 1000)]
    public int Quantity { get; set; }
}

public class UpdateRestaurantOrderStatusRequest
{
    [Required, StringLength(20)]
    public string Status { get; set; } = string.Empty;
}

public record RestaurantProductResponse(
    Guid Id,
    string Name,
    string Category,
    decimal Price,
    int Stock,
    bool Veg,
    bool Available,
    Guid? BranchId);

public record RestaurantOrderResponse(
    Guid Id,
    string Number,
    string Date,
    DateTime CreatedAt,
    string OrderType,
    string? Table,
    string PaymentMethod,
    string Status,
    decimal Subtotal,
    decimal TaxRate,
    decimal Tax,
    decimal Total,
    List<RestaurantOrderItemResponse> Items);

public record RestaurantOrderItemResponse(
    Guid ProductId,
    string Name,
    decimal Price,
    int Quantity,
    decimal LineTotal);
