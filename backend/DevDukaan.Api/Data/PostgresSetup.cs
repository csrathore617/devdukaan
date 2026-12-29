using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;

namespace DevDukaan.Api.Data;

public static class PostgresSetup
{
    public static void Ensure(AppDbContext db)
    {
        // EnsureCreated() does nothing on Supabase because the database already has tables
        // of its own, so check for one of ours and create the tables directly.
        var exists = db.Database
            .SqlQueryRaw<bool>("""SELECT to_regclass('public."RestaurantUsers"') IS NOT NULL AS "Value" """)
            .AsEnumerable()
            .Single();
        if (!exists)
        {
            db.GetService<IRelationalDatabaseCreator>().CreateTables();
        }

        // Supabase serves the public schema over its Data API. Row level security with no
        // policies blocks that route; this API connects as the table owner and is unaffected.
        foreach (var table in db.Model.GetEntityTypes().Select(type => type.GetTableName()).Distinct())
        {
#pragma warning disable EF1002 // table names come from the EF model, not from user input
            db.Database.ExecuteSqlRaw($"ALTER TABLE public.\"{table}\" ENABLE ROW LEVEL SECURITY;");
#pragma warning restore EF1002
        }
    }
}

public static class DbErrors
{
    public static bool IsUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is Microsoft.Data.Sqlite.SqliteException { SqliteErrorCode: 19 }
            or PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };
}

// PostgreSQL accepts only UTC DateTime values.
public class UtcDateTimeConverter : ValueConverter<DateTime, DateTime>
{
    public UtcDateTimeConverter() : base(
        value => value.Kind == DateTimeKind.Local ? value.ToUniversalTime() : DateTime.SpecifyKind(value, DateTimeKind.Utc),
        value => DateTime.SpecifyKind(value, DateTimeKind.Utc))
    {
    }
}
