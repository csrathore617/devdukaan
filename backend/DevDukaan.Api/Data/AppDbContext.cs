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
        modelBuilder.Entity<Branch>().HasIndex(x => new { x.OwnerId, x.Name }).IsUnique();
        modelBuilder.Entity<AuditEntry>().HasIndex(x => new { x.OwnerId, x.CreatedAtUtc });

        base.OnModelCreating(modelBuilder);
    }
}
