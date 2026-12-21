using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

public sealed class VenueServiceTests
{
    [Fact]
    public async Task Catalogue_handles_empty_database_and_keeps_venues_without_opening_hours()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite("Data Source=:memory:").Options;
        await using var db = new AppDbContext(options);
        await db.Database.OpenConnectionAsync();
        await db.Database.EnsureCreatedAsync();
        var service = new VenueService(db);

        Assert.Empty(await service.GetAllAsync(CancellationToken.None));

        db.Venues.Add(new Venue { Id = 1, Name = "Closed", Address = "Lleida", IsActive = false });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var venue = Assert.Single(await service.GetAllAsync(CancellationToken.None));
        Assert.Equal(1, venue.Id);
        Assert.False(venue.IsActive);
        Assert.Empty(venue.OpeningHours);
        Assert.Empty(db.ChangeTracker.Entries());
    }
}
