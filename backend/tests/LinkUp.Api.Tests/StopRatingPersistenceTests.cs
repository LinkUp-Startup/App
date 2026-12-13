using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
public sealed class StopRatingPersistenceTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private sealed record Setup(Guid UserId, int VenueId, Guid PlanId);

    private async Task<Setup> NewSetupAsync()
    {
        return await factory.WithDbAsync(async db =>
        {
            var user = new User { Email = $"{Guid.NewGuid():N}@example.com", PasswordHash = "hash", DisplayName = "Ann" };
            db.Users.Add(user);
            await db.SaveChangesAsync();
            return new Setup(user.Id, await db.Venues.OrderBy(v => v.Id).Select(v => v.Id).FirstAsync(), Guid.NewGuid());
        });
    }

    private Task<int> RateAsync(Setup setup, int position, bool liked = true, int? venueId = null, Guid? userId = null) =>
        factory.WithDbAsync(db =>
        {
            db.StopRatings.Add(new StopRating
            {
                UserId = userId ?? setup.UserId, SourcePlanId = setup.PlanId, Position = position,
                VenueId = venueId ?? setup.VenueId, Liked = liked,
            });
            return db.SaveChangesAsync();
        });

    private Task<List<StopRating>> RatingsAsync(Setup setup) => factory.WithDbAsync(db =>
        db.StopRatings.AsNoTracking().Where(r => r.SourcePlanId == setup.PlanId).OrderBy(r => r.Position).ToListAsync());

    // Asserts the database itself rejected the change, not some earlier error
    private static async Task AssertRejectedAsync(string sqlState, Func<Task> action)
    {
        var error = await Assert.ThrowsAnyAsync<Exception>(action);
        var postgres = Assert.IsType<PostgresException>(error as PostgresException ?? error.InnerException);
        Assert.Equal(sqlState, postgres.SqlState);
    }

    [Fact]
    public async Task A_rating_is_stored_with_the_times_filled_in()
    {
        var setup = await NewSetupAsync();
        await RateAsync(setup, position: 0, liked: true);
        await RateAsync(setup, position: 1, liked: false);

        var ratings = await RatingsAsync(setup);

        Assert.Equal([true, false], ratings.Select(r => r.Liked));
        Assert.All(ratings, r => Assert.NotEqual(default, r.CreatedAt));
        Assert.All(ratings, r => Assert.Equal(r.CreatedAt, r.UpdatedAt));
    }

    [Fact]
    public async Task A_stop_cannot_be_rated_twice_by_the_same_user()
    {
        var setup = await NewSetupAsync();
        await RateAsync(setup, position: 0);

        await AssertRejectedAsync(PostgresErrorCodes.UniqueViolation, () => RateAsync(setup, position: 0, liked: false));
    }

    [Fact]
    public async Task A_rating_can_be_changed()
    {
        var setup = await NewSetupAsync();
        await RateAsync(setup, position: 0, liked: true);

        await factory.WithDbAsync(async db =>
        {
            var rating = await db.StopRatings.SingleAsync(r => r.SourcePlanId == setup.PlanId);
            rating.Liked = false;
            rating.UpdatedAt = rating.CreatedAt.AddMinutes(5);
            return await db.SaveChangesAsync();
        });

        var rating = Assert.Single(await RatingsAsync(setup));
        Assert.False(rating.Liked);
        Assert.Equal(rating.CreatedAt.AddMinutes(5), rating.UpdatedAt);
    }

    [Fact]
    public async Task A_rating_cannot_be_changed_before_it_was_given()
    {
        var setup = await NewSetupAsync();
        await RateAsync(setup, position: 0);

        await AssertRejectedAsync(PostgresErrorCodes.CheckViolation, () => factory.WithDbAsync(async db =>
        {
            var rating = await db.StopRatings.SingleAsync(r => r.SourcePlanId == setup.PlanId);
            rating.UpdatedAt = rating.CreatedAt.AddMinutes(-1);
            return await db.SaveChangesAsync();
        }));
    }

    [Fact]
    public async Task A_stop_position_cannot_be_negative()
    {
        var setup = await NewSetupAsync();

        await AssertRejectedAsync(PostgresErrorCodes.CheckViolation, () => RateAsync(setup, position: -1));
    }

    [Fact]
    public async Task A_rating_must_reference_an_existing_user_and_venue()
    {
        var setup = await NewSetupAsync();

        await AssertRejectedAsync(PostgresErrorCodes.ForeignKeyViolation, () => RateAsync(setup, 0, userId: Guid.NewGuid()));
        await AssertRejectedAsync(PostgresErrorCodes.ForeignKeyViolation, () => RateAsync(setup, 0, venueId: -1));
    }

    [Fact]
    public async Task Another_user_can_rate_the_same_plan_and_the_same_user_another_plan()
    {
        var setup = await NewSetupAsync();
        var other = await NewSetupAsync();
        await RateAsync(setup, position: 0);

        await RateAsync(setup, position: 0, userId: other.UserId);
        await factory.WithDbAsync(db =>
        {
            db.StopRatings.Add(new StopRating
            {
                UserId = setup.UserId, SourcePlanId = Guid.NewGuid(), Position = 0, VenueId = setup.VenueId, Liked = true,
            });
            return db.SaveChangesAsync();
        });

        Assert.Equal(2, (await RatingsAsync(setup)).Count);
    }

    [Fact]
    public async Task Deleting_an_account_deletes_its_ratings_only()
    {
        var setup = await NewSetupAsync();
        var other = await NewSetupAsync();
        await RateAsync(setup, position: 0);
        await RateAsync(setup, position: 0, userId: other.UserId);

        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == setup.UserId).ExecuteDeleteAsync());

        var left = Assert.Single(await RatingsAsync(setup));
        Assert.Equal(other.UserId, left.UserId);
    }
}
