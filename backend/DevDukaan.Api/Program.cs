
using System.Text;
using System.Threading.RateLimiting;
using DevDukaan.Api.Data;
using DevDukaan.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.Http.Features;

namespace DevDukaan.Api;

public class Program
{
    public static void Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        builder.Services.AddControllers();
        builder.Services.Configure<FormOptions>(options =>
        {
            options.MultipartBodyLengthLimit = CareerPilotResumeService.MaxResumeBytes + 64 * 1024;
            options.ValueLengthLimit = 64 * 1024;
        });
        builder.Services.AddEndpointsApiExplorer();
        builder.Services.AddOpenApi();
        builder.Services.AddSingleton<CareerPilotResumeService>();
        var allowedOrigins = builder.Configuration.GetSection("Frontend:AllowedOrigins").Get<string[]>() ?? [];
        builder.Services.AddCors(options =>
        {
            options.AddPolicy("FrontendLocal", policy =>
            {
                policy
                    .WithOrigins(allowedOrigins)
                    .AllowAnyHeader()
                    .AllowAnyMethod()
                    .AllowCredentials();
            });
        });
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("CareerPilotAuth", context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 10,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }));
            options.AddPolicy("CareerPilotResume", context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 5,
                        Window = TimeSpan.FromMinutes(10),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }));
        });

        var connectionString = builder.Configuration.GetConnectionString("DefaultConnection") ?? "Data Source=devdukaan.db";
        builder.Services.AddDbContext<AppDbContext>(options =>
            options.UseSqlite(connectionString));

        var jwtKey = builder.Configuration["JwtSettings:Key"];
        if (string.IsNullOrWhiteSpace(jwtKey) ||
            Encoding.UTF8.GetByteCount(jwtKey) < 32 ||
            jwtKey.Contains("ChangeThis", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Configure JwtSettings:Key with a private value of at least 32 bytes.");
        }

        builder.Services.AddAuthentication(options =>
        {
            options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
            options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
        })
        .AddJwtBearer(options =>
        {
            options.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidateAudience = true,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                ValidIssuer = builder.Configuration["JwtSettings:Issuer"] ?? "DevDukaan.Api",
                ValidAudience = builder.Configuration["JwtSettings:Audience"] ?? "DevDukaan.Web",
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
                ClockSkew = TimeSpan.FromMinutes(1)
            };
            options.Events = new JwtBearerEvents
            {
                OnMessageReceived = context =>
                {
                    var sessionCookie = context.Request.Headers.Cookie
                        .ToString()
                        .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                        .Select(cookie => cookie.Split('=', 2))
                        .FirstOrDefault(parts =>
                            parts.Length == 2 &&
                            string.Equals(parts[0], "CareerPilot.Session", StringComparison.Ordinal));
                    if (sessionCookie is { Length: 2 } && !string.IsNullOrWhiteSpace(sessionCookie[1]))
                    {
                        context.Token = sessionCookie[1];
                    }

                    return Task.CompletedTask;
                }
            };
        });

        builder.Services.AddAuthorization();

        var app = builder.Build();

        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Database.EnsureCreated();
            db.Database.ExecuteSqlRaw(
                """
                CREATE TABLE IF NOT EXISTS "CareerPilotUsers" (
                    "Id" TEXT NOT NULL CONSTRAINT "PK_CareerPilotUsers" PRIMARY KEY,
                    "Email" TEXT NOT NULL,
                    "DisplayName" TEXT NOT NULL,
                    "PasswordHash" TEXT NOT NULL,
                    "IsActive" INTEGER NOT NULL,
                    "CreatedAtUtc" TEXT NOT NULL,
                    "UpdatedAtUtc" TEXT NOT NULL
                );
                """);
            db.Database.ExecuteSqlRaw(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS "IX_CareerPilotUsers_Email"
                    ON "CareerPilotUsers" ("Email");
                """);
            db.Database.ExecuteSqlRaw(
                """
                CREATE TABLE IF NOT EXISTS "CareerPilotProfiles" (
                    "UserId" TEXT NOT NULL CONSTRAINT "PK_CareerPilotProfiles" PRIMARY KEY,
                    "CandidateName" TEXT NOT NULL,
                    "Email" TEXT NOT NULL,
                    "Mobile" TEXT NOT NULL,
                    "CurrentCompany" TEXT NOT NULL,
                    "PreviousCompaniesJson" TEXT NOT NULL,
                    "TotalYearsExperience" REAL NULL,
                    "TechnicalSkillsJson" TEXT NOT NULL,
                    "ProgrammingLanguagesJson" TEXT NOT NULL,
                    "FrameworksJson" TEXT NOT NULL,
                    "DatabasesJson" TEXT NOT NULL,
                    "EducationJson" TEXT NOT NULL,
                    "CertificationsJson" TEXT NOT NULL,
                    "CurrentDesignation" TEXT NOT NULL,
                    "PreviousDesignationsJson" TEXT NOT NULL,
                    "SearchKeywordsJson" TEXT NOT NULL,
                    "ResumeOriginalFileName" TEXT NOT NULL,
                    "ResumeStoredFileName" TEXT NOT NULL,
                    "ResumeContentType" TEXT NOT NULL,
                    "ResumeUploadedAtUtc" TEXT NULL,
                    "UpdatedAtUtc" TEXT NOT NULL
                );
                """);
            SeedData.Initialize(db);
        }

        if (app.Environment.IsDevelopment())
        {
            app.MapOpenApi();
        }

        app.UseHttpsRedirection();
        app.UseCors("FrontendLocal");
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapControllers();

        app.Run();
    }
}
