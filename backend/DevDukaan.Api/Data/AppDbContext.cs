using DevDukaan.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    public DbSet<AdminUser> AdminUsers => Set<AdminUser>();
    public DbSet<RestaurantUser> RestaurantUsers => Set<RestaurantUser>();
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();
    public DbSet<RestaurantSettings> RestaurantSettings => Set<RestaurantSettings>();
    public DbSet<RestaurantIngredient> RestaurantIngredients => Set<RestaurantIngredient>();
    public DbSet<RestaurantRecipeItem> RestaurantRecipeItems => Set<RestaurantRecipeItem>();
    public DbSet<RestaurantProductCost> RestaurantProductCosts => Set<RestaurantProductCost>();
    public DbSet<RestaurantProduct> RestaurantProducts => Set<RestaurantProduct>();
    public DbSet<RestaurantInventoryItem> RestaurantInventoryItems => Set<RestaurantInventoryItem>();
    public DbSet<RestaurantOrder> RestaurantOrders => Set<RestaurantOrder>();
    public DbSet<RestaurantOrderItem> RestaurantOrderItems => Set<RestaurantOrderItem>();
    public DbSet<CareerPilotUser> CareerPilotUsers => Set<CareerPilotUser>();
    public DbSet<CareerPilotProfile> CareerPilotProfiles => Set<CareerPilotProfile>();
    public DbSet<CareerPilotLinkedInConnection> CareerPilotLinkedInConnections => Set<CareerPilotLinkedInConnection>();
    public DbSet<CareerPilotJob> CareerPilotJobs => Set<CareerPilotJob>();
    public DbSet<ServiceItem> Services => Set<ServiceItem>();
    public DbSet<ProjectItem> Projects => Set<ProjectItem>();
    public DbSet<Inquiry> Inquiries => Set<Inquiry>();

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Properties<DateTime>().HaveConversion<UtcDateTimeConverter>();
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ServiceItem>().HasIndex(x => x.Slug).IsUnique();
        modelBuilder.Entity<ProjectItem>().HasIndex(x => x.Slug).IsUnique();
        modelBuilder.Entity<AdminUser>().HasIndex(x => x.UserName).IsUnique();
        modelBuilder.Entity<AdminUser>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<RestaurantUser>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<CareerPilotUser>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<CareerPilotProfile>().HasKey(x => x.UserId);
        modelBuilder.Entity<CareerPilotLinkedInConnection>().HasKey(x => x.UserId);
        modelBuilder.Entity<CareerPilotLinkedInConnection>().HasIndex(x => x.LinkedInSubject).IsUnique();
        modelBuilder.Entity<CareerPilotJob>().HasIndex(x => new { x.UserId, x.Source, x.SourceId }).IsUnique();
        modelBuilder.Entity<CareerPilotJob>().HasIndex(x => x.UserId);
        modelBuilder.Entity<Inquiry>().HasIndex(x => x.ReferenceId).IsUnique();

        modelBuilder.Entity<CareerPilotUser>().Property(x => x.Email).HasMaxLength(256);
        modelBuilder.Entity<CareerPilotUser>().Property(x => x.DisplayName).HasMaxLength(120);
        modelBuilder.Entity<CareerPilotUser>().Property(x => x.PasswordHash).HasMaxLength(100);
        modelBuilder.Entity<RestaurantUser>().Property(x => x.Email).HasMaxLength(256);
        modelBuilder.Entity<RestaurantUser>().Property(x => x.FullName).HasMaxLength(120);
        modelBuilder.Entity<RestaurantUser>().Property(x => x.PasswordHash).HasMaxLength(100);
        modelBuilder.Entity<CareerPilotLinkedInConnection>().Property(x => x.LinkedInSubject).HasMaxLength(256);
        modelBuilder.Entity<CareerPilotLinkedInConnection>().Property(x => x.Name).HasMaxLength(200);
        modelBuilder.Entity<CareerPilotLinkedInConnection>().Property(x => x.Email).HasMaxLength(256);
        modelBuilder.Entity<CareerPilotLinkedInConnection>()
            .HasOne<CareerPilotUser>()
            .WithOne()
            .HasForeignKey<CareerPilotLinkedInConnection>(x => x.UserId)
            .OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<ServiceItem>().Property(x => x.Name).HasMaxLength(200);
        modelBuilder.Entity<ServiceItem>().Property(x => x.Slug).HasMaxLength(200);
        modelBuilder.Entity<ProjectItem>().Property(x => x.Name).HasMaxLength(200);
        modelBuilder.Entity<ProjectItem>().Property(x => x.Slug).HasMaxLength(200);
        modelBuilder.Entity<Inquiry>().Property(x => x.ReferenceId).HasMaxLength(50);

        modelBuilder.Entity<RestaurantSettings>().HasKey(x => x.OwnerId);
        modelBuilder.Entity<RestaurantSettings>().Property(x => x.TaxRate).HasPrecision(5, 2);
        modelBuilder.Entity<Branch>().HasIndex(x => new { x.OwnerId, x.Name }).IsUnique();
        modelBuilder.Entity<AuditEntry>().HasIndex(x => new { x.OwnerId, x.CreatedAtUtc });
        modelBuilder.Entity<RestaurantProduct>().HasIndex(x => x.OwnerId);
        modelBuilder.Entity<RestaurantProduct>().Property(x => x.Name).HasMaxLength(120);
        modelBuilder.Entity<RestaurantProduct>().Property(x => x.Category).HasMaxLength(60);
        modelBuilder.Entity<RestaurantProduct>().Property(x => x.Price).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantInventoryItem>()
            .HasIndex(x => new { x.OwnerId, x.BranchId, x.ProductId })
            .IsUnique();
        modelBuilder.Entity<RestaurantInventoryItem>()
            .HasOne<Branch>()
            .WithMany()
            .HasForeignKey(x => x.BranchId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<RestaurantInventoryItem>()
            .HasOne<RestaurantProduct>()
            .WithMany()
            .HasForeignKey(x => x.ProductId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<RestaurantOrder>().HasIndex(x => new { x.OwnerId, x.BranchId, x.CreatedAtUtc });
        modelBuilder.Entity<RestaurantOrder>()
            .HasIndex(x => new { x.OwnerId, x.BranchId, x.OrderNumber })
            .IsUnique();
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.OrderNumber).HasMaxLength(40);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.OrderType).HasMaxLength(30);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.TableNumber).HasMaxLength(40);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.PaymentMethod).HasMaxLength(30);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.Status).HasMaxLength(20);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.Subtotal).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.TaxRate).HasPrecision(5, 2);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.TaxAmount).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantOrder>().Property(x => x.Total).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantOrder>()
            .HasOne<Branch>()
            .WithMany()
            .HasForeignKey(x => x.BranchId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<RestaurantOrder>()
            .HasMany(x => x.Items)
            .WithOne()
            .HasForeignKey(x => x.OrderId)
            .OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<RestaurantOrderItem>().Property(x => x.ProductName).HasMaxLength(120);
        modelBuilder.Entity<RestaurantOrderItem>().Property(x => x.UnitPrice).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantOrderItem>().Property(x => x.LineTotal).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantOrderItem>()
            .HasOne<RestaurantProduct>()
            .WithMany()
            .HasForeignKey(x => x.ProductId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<RestaurantIngredient>().HasIndex(x => new { x.OwnerId, x.Name }).IsUnique();
        modelBuilder.Entity<RestaurantIngredient>().Property(x => x.Name).HasMaxLength(120);
        modelBuilder.Entity<RestaurantIngredient>().Property(x => x.Unit).HasMaxLength(10);
        modelBuilder.Entity<RestaurantIngredient>().Property(x => x.CostPerUnit).HasPrecision(12, 4);
        modelBuilder.Entity<RestaurantRecipeItem>().HasIndex(x => new { x.ProductId, x.IngredientId }).IsUnique();
        modelBuilder.Entity<RestaurantRecipeItem>().Property(x => x.Quantity).HasPrecision(12, 4);
        modelBuilder.Entity<RestaurantRecipeItem>()
            .HasOne<RestaurantProduct>().WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<RestaurantRecipeItem>()
            .HasOne<RestaurantIngredient>().WithMany().HasForeignKey(x => x.IngredientId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<RestaurantProductCost>().HasKey(x => x.ProductId);
        modelBuilder.Entity<RestaurantProductCost>().Property(x => x.PackagingCost).HasPrecision(12, 2);
        modelBuilder.Entity<RestaurantProductCost>()
            .HasOne<RestaurantProduct>().WithOne().HasForeignKey<RestaurantProductCost>(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);

        base.OnModelCreating(modelBuilder);
    }
}
