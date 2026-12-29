using DevDukaan.Api.Models;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;
using System.Text;

namespace DevDukaan.Api.Data;

public static class SeedData
{
    public static void Initialize(AppDbContext context, IConfiguration configuration)
    {
        context.Database.EnsureCreated();

        var adminUserName = configuration["InitialAdmin:UserName"]?.Trim();
        var adminEmail = configuration["InitialAdmin:Email"]?.Trim().ToLowerInvariant();
        var adminPassword = configuration["InitialAdmin:Password"];
        var adminSettingsCount = new[] { adminUserName, adminEmail, adminPassword }
            .Count(value => !string.IsNullOrWhiteSpace(value));
        if (adminSettingsCount is > 0 and < 3)
        {
            throw new InvalidOperationException(
                "Configure InitialAdmin:UserName, InitialAdmin:Email, and InitialAdmin:Password together.");
        }

        var oldDefaultAdmin = context.AdminUsers.FirstOrDefault(user =>
            user.UserName == "admin" && user.Email == "admin@devdukaan.in");
        if (oldDefaultAdmin is not null &&
            BCrypt.Net.BCrypt.Verify("admin123", oldDefaultAdmin.PasswordHash))
        {
            context.AdminUsers.Remove(oldDefaultAdmin);
        }

        if (!string.IsNullOrWhiteSpace(adminUserName) &&
            !string.IsNullOrWhiteSpace(adminEmail) &&
            !string.IsNullOrWhiteSpace(adminPassword) &&
            !context.AdminUsers.Any())
        {
            if (adminUserName.Length > 64 ||
                adminPassword.Length < 12 ||
                Encoding.UTF8.GetByteCount(adminPassword) > 72 ||
                !new EmailAddressAttribute().IsValid(adminEmail))
            {
                throw new InvalidOperationException(
                    "InitialAdmin settings require a username of 64 characters or less, a valid email, and a password of 12-72 UTF-8 bytes.");
            }

            context.AdminUsers.Add(new AdminUser
            {
                UserName = adminUserName,
                Email = adminEmail,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword(adminPassword),
                IsActive = true
            });
        }

        if (!context.Services.Any())
        {
            context.Services.AddRange(
                new ServiceItem
                {
                    Name = "Business Websites",
                    Slug = "business-websites",
                    Summary = "Clean, conversion-focused sites for service brands.",
                    Description = "Professional websites designed to convert visitors into real leads.",
                    PriceText = "Custom Quote",
                    Icon = "Globe",
                    DisplayOrder = 1,
                    IsEnabled = true
                },
                new ServiceItem
                {
                    Name = "Web Applications",
                    Slug = "web-applications",
                    Summary = "Dashboards and apps for business operations.",
                    Description = "Operational dashboards and custom workflows designed around your team.",
                    PriceText = "Custom Quote",
                    Icon = "LayoutDashboard",
                    DisplayOrder = 2,
                    IsEnabled = true
                },
                new ServiceItem
                {
                    Name = "API Development",
                    Slug = "api-development",
                    Summary = "REST APIs for business systems and integrations.",
                    Description = "Secure APIs and integrations that connect your products and partners.",
                    PriceText = "Custom Quote",
                    Icon = "Network",
                    DisplayOrder = 3,
                    IsEnabled = true
                }
            );
        }

        if (!context.Projects.Any())
        {
            context.Projects.AddRange(
                new ProjectItem
                {
                    Name = "Atlas Legal Suite",
                    Slug = "atlas-legal-suite",
                    Summary = "A polished legal services website and lead funnel.",
                    Description = "A modern digital presence for a professional services brand.",
                    Industry = "Professional Services",
                    Category = "Business Website",
                    ClientDisplayName = "Concept Client",
                    ThumbnailUrl = "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=80",
                    DemoUrl = "https://devdukaan.in",
                    TechnologyStack = "Brand-first design, lead generation, trusted messaging",
                    IsFeatured = true,
                    IsPublished = true,
                    DisplayOrder = 1
                },
                new ProjectItem
                {
                    Name = "Northwell Diagnostics",
                    Slug = "northwell-diagnostics",
                    Summary = "Healthcare website focused on trust and clarity.",
                    Description = "An informational healthcare website with patient-first messaging and booking flow.",
                    Industry = "Healthcare",
                    Category = "Healthcare Website",
                    ClientDisplayName = "Concept Client",
                    ThumbnailUrl = "https://images.unsplash.com/photo-1576091160550-2173dba999ef?auto=format&fit=crop&w=1200&q=80",
                    DemoUrl = "https://devdukaan.in",
                    TechnologyStack = "Customer trust, clear information, enquiry flow",
                    IsFeatured = true,
                    IsPublished = true,
                    DisplayOrder = 2
                }
            );
        }

        context.SaveChanges();
    }
}
