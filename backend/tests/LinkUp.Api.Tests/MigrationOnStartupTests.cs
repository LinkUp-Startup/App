using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Data.Seed;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
public sealed class MigrationOnStartupTests
{
    [Fact]
    public async Task Startup_applies_a_new_migration_to_an_existing_database()
    {
        // A database deployed before the latest migration existed
        using var factory = new AuthApiFactory();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(factory.TestConnectionString).Options;
        string latest;
        await using (var outdated = new AppDbContext(options))
        {
            var migrations = outdated.Database.GetMigrations().ToList();
            latest = migrations[^1];
            await outdated.GetService<IMigrator>().MigrateAsync(migrations[^2]);
        }

        // Starting the API (the deploy) brings it up to date
        _ = factory.Services;

        var (applied, pending) = await factory.WithDbAsync(async db =>
            ((await db.Database.GetAppliedMigrationsAsync()).ToList(),
                (await db.Database.GetPendingMigrationsAsync()).ToList()));
        Assert.Contains(latest, applied);
        Assert.Empty(pending);
        Assert.Contains(factory.Logs.Messages, m => m.StartsWith("Applying 1 migration(s)") && m.Contains(latest));
    }

    [Fact]
    public void Restarting_without_new_migrations_leaves_the_schema_alone()
    {
        using var factory = new AuthApiFactory();
        _ = factory.Services;

        // A redeploy: a second API instance against the same, already migrated database
        using var redeploy = factory.WithWebHostBuilder(_ => { });
        _ = redeploy.Services;

        Assert.Contains(factory.Logs.Messages, m => m == "Database schema is up to date.");
    }

    [Fact]
    public async Task A_database_that_already_has_manolita_gets_its_thursday_night()
    {
        // Seeded before the Thursday-night slot existed: slot missing, rolled back to before that migration.
        using var factory = new AuthApiFactory();
        await SeedThenRollBackAsync(factory, "_AddManolitaThursdayNight", db => db.Set<VenueOpeningHours>()
            .Where(h => h.VenueId == 67 && h.Day == DayOfWeek.Friday && h.Opens == new TimeOnly(0, 0))
            .ExecuteDeleteAsync());

        _ = factory.Services; // the deploy

        var slots = await factory.WithDbAsync(db => db.Set<VenueOpeningHours>()
            .CountAsync(h => h.VenueId == 67 && h.Day == DayOfWeek.Friday && h.Opens == new TimeOnly(0, 0)
                             && h.Closes == new TimeOnly(5, 0)));
        Assert.Equal(1, slots);
    }

    [Fact]
    public async Task Venue_promotion_migration_preserves_existing_venues_as_unpromoted()
    {
        using var factory = new AuthApiFactory();
        await SeedThenRollBackAsync(factory, "_AddVenuePromotion");

        var venues = await factory.WithDbAsync(db => db.Venues.AsNoTracking().OrderBy(v => v.Id).ToListAsync());
        Assert.Equal(VenueSeedData.Load().OrderBy(v => v.Id).Select(v => (v.Id, v.Name)),
            venues.Select(v => (v.Id, v.Name)));
        Assert.All(venues, venue => Assert.False(venue.IsPromoted));
    }

    [Fact]
    public async Task A_database_that_already_has_the_venues_gets_their_new_details()
    {
        // Seeded before #303: the venues exist, the detail columns don't, and every venue was still active.
        using var factory = new AuthApiFactory();
        await SeedThenRollBackAsync(factory, "_AddVenueDetails",
            db => db.Venues.ExecuteUpdateAsync(s => s.SetProperty(v => v.IsActive, true)));

        _ = factory.Services; // the deploy

        var venues = await factory.WithDbAsync(db => db.Venues.AsNoTracking().OrderBy(v => v.Id).ToListAsync());
        var expected = VenueSeedData.Load().OrderBy(v => v.Id).ToList();
        Assert.Equal(
            expected.Select(Details),
            venues.Select(Details));
        // The dataset really has details, so the comparison above isn't only nulls.
        Assert.Contains(venues, v => v.Setting is not null);
        Assert.Contains(venues, v => !v.IsActive);
    }

    private static (int, VenueSetting?, bool?, bool?, bool?, bool?, bool) Details(Venue v) =>
        (v.Id, v.Setting, v.VegetarianOptions, v.VeganOptions, v.GlutenFreeOptions, v.WheelchairAccessible, v.IsActive);

    // Seeds the venues on the latest schema, optionally changes them, then rolls the schema back to just before
    // `migration`, as if the venues had been seeded by an older deploy. Seeding on the old schema itself isn't
    // possible: the seeder writes today's columns.
    private static async Task SeedThenRollBackAsync(
        AuthApiFactory factory, string migration, Func<AppDbContext, Task>? change = null)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(factory.TestConnectionString).Options;
        await using var db = new AppDbContext(options);
        var migrations = db.Database.GetMigrations().ToList();
        var target = migrations[migrations.FindIndex(m => m.EndsWith(migration)) - 1];
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        await VenueSeeder.SeedAsync(db, CancellationToken.None);
        if (change is not null) await change(db);
        await migrator.MigrateAsync(target);
    }

    [Fact]
    public async Task Plans_saved_before_per_account_ids_keep_their_id()
    {
        // Saved with the old schema, where the app's plan id was the row id.
        using var factory = new AuthApiFactory();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(factory.TestConnectionString).Options;
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();
        await using (var outdated = new AppDbContext(options))
        {
            var migrations = outdated.Database.GetMigrations().ToList();
            var target = migrations[migrations.FindIndex(m => m.EndsWith("_PerAccountSavedPlanIds")) - 1];
            await outdated.GetService<IMigrator>().MigrateAsync(target);
            await outdated.Database.ExecuteSqlAsync($"""
                INSERT INTO users ("Id", "Email", "PasswordHash", "DisplayName") VALUES ({userId}, 'ann@example.com', 'hash', 'Ann');
                INSERT INTO "Plans" ("Id", "UserId", "Title", "Summary", "TotalDistanceKm") VALUES ({planId}, {userId}, 'Old', '', 0);
                """);
        }

        _ = factory.Services; // the deploy

        var sourceId = await factory.WithDbAsync(db =>
            db.Plans.Where(p => p.Id == planId).Select(p => p.SourcePlanId).SingleAsync());
        Assert.Equal(planId, sourceId);
    }
}
