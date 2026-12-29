
using System.Text;
using System.Threading.RateLimiting;
using System.Data;
using DevDukaan.Api.Data;
using DevDukaan.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.Http.Features;
using Npgsql;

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
        builder.Services.AddScoped<CareerPilotLinkedInService>();
        builder.Services.AddScoped<CareerPilotJobDiscoveryService>();
        var dataProtection = builder.Services.AddDataProtection().SetApplicationName("DevDukaan.CareerPilot");
        var dataProtectionKeysPath = builder.Configuration["CareerPilot:DataProtectionKeysPath"];
        if (!string.IsNullOrWhiteSpace(dataProtectionKeysPath))
        {
            var keyDirectory = new DirectoryInfo(Path.GetFullPath(dataProtectionKeysPath));
            keyDirectory.Create();
            dataProtection.PersistKeysToFileSystem(keyDirectory);
        }
        builder.Services.AddHttpClient("LinkedIn", client => client.Timeout = TimeSpan.FromSeconds(15));
        builder.Services.AddHttpClient("JobProviders", client => client.Timeout = TimeSpan.FromSeconds(20));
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
            options.AddPolicy("CareerPilotJobSearch", context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 5,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }));
        });

        var databaseUrl = builder.Configuration["DATABASE_URL"];
        var connectionString = !string.IsNullOrWhiteSpace(databaseUrl)
            ? ParsePostgresDatabaseUrl(databaseUrl)
            : builder.Configuration.GetConnectionString("DefaultConnection") ?? "Data Source=devdukaan.db";
        builder.Services.AddDbContext<AppDbContext>(options =>
        {
            // A PostgreSQL (Supabase) connection string starts with "Host=".
            if (connectionString.StartsWith("Host=", StringComparison.OrdinalIgnoreCase))
            {
                options.UseNpgsql(connectionString);
            }
            else
            {
                options.UseSqlite(connectionString);
            }
        });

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
            if (db.Database.IsNpgsql())
            {
                PostgresSetup.Ensure(db);
            }
            else
            {
                db.Database.EnsureCreated();
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE TABLE IF NOT EXISTS "RestaurantUsers" (
                        "Id" TEXT NOT NULL CONSTRAINT "PK_RestaurantUsers" PRIMARY KEY,
                        "Email" TEXT NOT NULL,
                        "FullName" TEXT NOT NULL,
                        "PasswordHash" TEXT NOT NULL,
                        "IsActive" INTEGER NOT NULL,
                        "CreatedAtUtc" TEXT NOT NULL,
                        "ExpiresAtUtc" TEXT NOT NULL
                    );
                    """);
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS "IX_RestaurantUsers_Email"
                        ON "RestaurantUsers" ("Email");
                    """);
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
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE TABLE IF NOT EXISTS "CareerPilotLinkedInConnections" (
                        "UserId" TEXT NOT NULL CONSTRAINT "PK_CareerPilotLinkedInConnections" PRIMARY KEY,
                        "LinkedInSubject" TEXT NOT NULL,
                        "Name" TEXT NOT NULL,
                        "Email" TEXT NOT NULL,
                        "ConnectedAtUtc" TEXT NOT NULL,
                        CONSTRAINT "FK_CareerPilotLinkedInConnections_CareerPilotUsers_UserId"
                            FOREIGN KEY ("UserId") REFERENCES "CareerPilotUsers" ("Id") ON DELETE CASCADE
                    );
                    """);
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS "IX_CareerPilotLinkedInConnections_LinkedInSubject"
                        ON "CareerPilotLinkedInConnections" ("LinkedInSubject");
                    """);
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE TABLE IF NOT EXISTS "CareerPilotJobs" (
                        "Id" TEXT NOT NULL CONSTRAINT "PK_CareerPilotJobs" PRIMARY KEY,
                        "UserId" TEXT NOT NULL,
                        "SourceId" TEXT NOT NULL,
                        "Source" TEXT NOT NULL,
                        "Company" TEXT NOT NULL,
                        "Title" TEXT NOT NULL,
                        "Description" TEXT NOT NULL,
                        "Location" TEXT NOT NULL,
                        "Url" TEXT NOT NULL,
                        "EmploymentType" TEXT NOT NULL,
                        "RequiredExperience" TEXT NOT NULL,
                        "DiscoveredAtUtc" TEXT NULL,
                        "MatchPercentage" REAL NOT NULL,
                        "CompanyDomain" TEXT NOT NULL,
                        "ContactEmailsJson" TEXT NOT NULL,
                        "SavedAtUtc" TEXT NOT NULL,
                        CONSTRAINT "FK_CareerPilotJobs_CareerPilotUsers_UserId"
                            FOREIGN KEY ("UserId") REFERENCES "CareerPilotUsers" ("Id") ON DELETE CASCADE
                    );
                    """);
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE UNIQUE INDEX IF NOT EXISTS "IX_CareerPilotJobs_UserId_Source_SourceId"
                        ON "CareerPilotJobs" ("UserId", "Source", "SourceId");
                    """);
                db.Database.ExecuteSqlRaw(
                    """
                    CREATE INDEX IF NOT EXISTS "IX_CareerPilotJobs_UserId"
                        ON "CareerPilotJobs" ("UserId");
                    """);
                var databaseConnection = db.Database.GetDbConnection();
                var closeConnection = databaseConnection.State != ConnectionState.Open;
                if (closeConnection)
                {
                    databaseConnection.Open();
                }

                var hasRequiredExperienceColumn = false;
                using (var command = databaseConnection.CreateCommand())
                {
                    command.CommandText = """PRAGMA table_info("CareerPilotJobs");""";
                    using var reader = command.ExecuteReader();
                    while (reader.Read())
                    {
                        if (string.Equals(reader.GetString(1), "RequiredExperience", StringComparison.Ordinal))
                        {
                            hasRequiredExperienceColumn = true;
                            break;
                        }
                    }
                }

                if (!hasRequiredExperienceColumn)
                {
                    db.Database.ExecuteSqlRaw(
                        """ALTER TABLE "CareerPilotJobs" ADD COLUMN "RequiredExperience" TEXT NOT NULL DEFAULT '';""");
                }

                if (closeConnection)
                {
                    databaseConnection.Close();
                }
                RestaurantSchema.Ensure(db);
            }

            SeedData.Initialize(db, builder.Configuration);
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

    private static string ParsePostgresDatabaseUrl(string databaseUrl)
    {
        if (!Uri.TryCreate(databaseUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != "postgres" && uri.Scheme != "postgresql"))
        {
            throw new InvalidOperationException("DATABASE_URL must be a PostgreSQL connection URI.");
        }

        var credentialSeparator = uri.UserInfo.IndexOf(':');
        if (credentialSeparator < 1)
        {
            throw new InvalidOperationException("DATABASE_URL must include a PostgreSQL username and password.");
        }

        return new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')),
            Username = Uri.UnescapeDataString(uri.UserInfo.Substring(0, credentialSeparator)),
            Password = Uri.UnescapeDataString(uri.UserInfo.Substring(credentialSeparator + 1)),
            SslMode = SslMode.Require
        }.ConnectionString;
    }
}
