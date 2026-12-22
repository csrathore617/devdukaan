using DevDukaan.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace DevDukaan.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    public DbSet<AdminUser> AdminUsers => Set<AdminUser>();
    public DbSet<CareerPilotUser> CareerPilotUsers => Set<CareerPilotUser>();
    public DbSet<CareerPilotProfile> CareerPilotProfiles => Set<CareerPilotProfile>();
    public DbSet<ServiceItem> Services => Set<ServiceItem>();
    public DbSet<ProjectItem> Projects => Set<ProjectItem>();
    public DbSet<Inquiry> Inquiries => Set<Inquiry>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ServiceItem>().HasIndex(x => x.Slug).IsUnique();
        modelBuilder.Entity<ProjectItem>().HasIndex(x => x.Slug).IsUnique();
        modelBuilder.Entity<AdminUser>().HasIndex(x => x.UserName).IsUnique();
        modelBuilder.Entity<AdminUser>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<CareerPilotUser>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<CareerPilotProfile>().HasKey(x => x.UserId);
        modelBuilder.Entity<Inquiry>().HasIndex(x => x.ReferenceId).IsUnique();

        modelBuilder.Entity<CareerPilotUser>().Property(x => x.Email).HasMaxLength(256);
        modelBuilder.Entity<CareerPilotUser>().Property(x => x.DisplayName).HasMaxLength(120);
        modelBuilder.Entity<CareerPilotUser>().Property(x => x.PasswordHash).HasMaxLength(100);
        modelBuilder.Entity<ServiceItem>().Property(x => x.Name).HasMaxLength(200);
        modelBuilder.Entity<ServiceItem>().Property(x => x.Slug).HasMaxLength(200);
        modelBuilder.Entity<ProjectItem>().Property(x => x.Name).HasMaxLength(200);
        modelBuilder.Entity<ProjectItem>().Property(x => x.Slug).HasMaxLength(200);
        modelBuilder.Entity<Inquiry>().Property(x => x.ReferenceId).HasMaxLength(50);

        base.OnModelCreating(modelBuilder);
    }
}
