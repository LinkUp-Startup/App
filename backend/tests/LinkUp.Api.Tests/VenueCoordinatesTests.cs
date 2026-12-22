using LinkUp.Api.Data;
using LinkUp.Api.Data.Seed;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace LinkUp.Api.Tests;

// The positions of the venues (docs/venue-coordinates.md) and the migration that moves the ones already in a database.
public sealed class VenueCoordinatesTests
{
    private const string Migration = "_MoveVenuesToVerifiedCoordinates";

    [Fact]
    public void Every_venue_is_in_or_next_to_Lleida()
    {
        Assert.All(VenueSeedData.Load(), v =>
        {
            Assert.InRange(v.Latitude, 41.59, 41.64);
            Assert.InRange(v.Longitude, 0.60, 0.67);
        });
    }

    [Theory]
    [InlineData(18, 41.621082, 0.618464)] // Blackberry, was 490 m off
    [InlineData(41, 41.611237, 0.629686)] // D'e & Tapas, was 780 m off
    [InlineData(54, 41.613305, 0.632773)] // Museu de l'Automoció, was 1 km off
    [InlineData(57, 41.607464, 0.627698)] // Sisè, was 1.1 km off
    public void The_corrected_venues_have_their_checked_positions(int id, double latitude, double longitude)
    {
        var venue = VenueSeedData.Load().Single(v => v.Id == id);

        Assert.Equal((latitude, longitude), (venue.Latitude, venue.Longitude));
    }

    [Fact]
    public async Task The_migration_moves_the_venues_of_an_existing_database_and_can_be_reverted()
    {
        using var factory = new AuthApiFactory();
        _ = factory.Services; // migrated and seeded with the new positions
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(factory.TestConnectionString).Options;
        var expected = VenueSeedData.Load().ToDictionary(v => v.Id, v => (v.Latitude, v.Longitude));

        await using var db = new AppDbContext(options);
        var migrations = db.Database.GetMigrations().ToList();
        var index = migrations.FindIndex(m => m.EndsWith(Migration, StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();

        async Task<Dictionary<int, (double, double)>> Positions() =>
            await db.Venues.AsNoTracking().ToDictionaryAsync(v => v.Id, v => ValueTuple.Create(v.Latitude, v.Longitude));

        // Reverted: the thirteen venues are back where they were, the others never moved.
        await migrator.MigrateAsync(migrations[index - 1]);
        var reverted = await Positions();
        Assert.Equal((41.618, 0.627), reverted[52]); // Traganits
        Assert.Equal(13, reverted.Count(v => v.Value != expected[v.Key]));

        // Applied again, on a database with the old positions: everything matches the dataset.
        await migrator.MigrateAsync(migrations[index]);
        var moved = await Positions();
        Assert.All(expected, v => Assert.Equal(v.Value, moved[v.Key]));
    }
}
